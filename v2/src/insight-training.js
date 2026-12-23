import {dailyPoints,shift,localDay} from './week-model.js';
import {coachSessions} from './coach-view.js';
import {coachBalance} from './coach-balance.js';
import {planDay} from './documented-training-plan.js';

const n=value=>Math.round(value).toLocaleString('pt-BR');
const count=(v,one,many)=>n(v)+' '+(Math.round(v)===1?one:many);
const days=v=>count(v,'dia','dias');
const sets=v=>count(v,'série','séries');
const nights=v=>count(v,'noite','noites');
const date=d=>d.split('-').reverse().join('/');
const dates=(a,b)=>a===b?date(a):(a.slice(0,4)===b.slice(0,4)?date(a).slice(0,5):date(a))+' a '+date(b);
const ready=(key,data,status)=>status[key]==='ready'&&Array.isArray(data[key]);
const within=(d,start,end)=>planDay(d)&&d>=start&&d<=end;
const sum=(rows,field)=>rows.reduce((s,r)=>s+r[field],0);

// A missing workout is never a day with zero sets. Use the same canonical
// sessions and identity checks as Treinos, even outside the visible interval.
function sessionsFor(data,status,start,end){
  if(!['workouts','exercises','sets'].every(k=>ready(k,data,status)))return null;
  const rows=data.workouts.filter(w=>w?.is_canonical===true&&w.record_status!=='quarantined'&&
    within(String(w.workout_date||'').slice(0,10),start,end));
  const sessions=coachSessions(rows,data,status);
  const ids=new Set(sessions.map(s=>s.summary.workoutId));
  const partial=new Set(rows.filter(w=>!ids.has(w.source_record_id)).map(w=>w.workout_date.slice(0,10)));
  const daily=new Map();
  for(const {summary:s} of sessions){
    if(s.partial||!s.counts.primary||s.coverage.exercisesWithoutSets)partial.add(s.date);
    else daily.set(s.date,(daily.get(s.date)||0)+s.counts.primary);
  }
  for(const d of partial)daily.delete(d);
  return {sessions,partial,daily};
}

// Use the standard one-group assignment and exclusions. Separating the
// unassigned remainder preserves the totals without inventing a muscle.
function volumeInsight(data,status,today,end,work){
  const start=shift(today,-7);
  const base={id:'volume',title:'Séries por grupo',period:dates(start,end)};
  const empty={...base,empty:true,score:0,confidence:'Baixa',sample:'Sem séries para comparar',
    headline:'Ainda não dá para separar o trabalho do aquecimento.',
    action:'Marque o tipo de cada série no próximo treino.',details:[]};
  if(!work)return {...empty,action:'Atualize os treinos para conferir as séries.'};
  const b=coachBalance({sessions:work.sessions,data,status,today,start,end});
  const groups=b.groups.filter(g=>g.weekRecorded&&(g.sets>0||g.possible>0))
    .map(g=>({name:g.name,marked:g.sets??0,unknown:g.possible}));
  if(b.unassignedSets){
    const unknown=b.unknownSets-sum(groups,'unknown');
    groups.push({name:'Sem grupo',marked:b.unassignedSets-unknown,unknown});
  }
  const partial=b.incomplete||[...work.partial].some(day=>day>=start);
  if(!groups.length)return partial?{...empty,action:'Confira as séries que faltam no último treino.'}:empty;
  const total=sum(groups,'marked')+sum(groups,'unknown'),unknown=sum(groups,'unknown');
  const ordered=groups.sort((a,b)=>b.unknown-a.unknown||b.marked-a.marked||a.name.localeCompare(b.name,'pt-BR'));
  const focus=ordered[0];
  const explain=g=>g.name+' · '+(g.marked?sets(g.marked)+' de trabalho':'nenhuma marcada como trabalho')+
    (g.unknown?' e '+g.unknown+' sem tipo':'')+'.';
  let headline;
  if(focus.name==='Sem grupo')headline=sets(focus.marked+focus.unknown)+' sem grupo definido. Isso dificulta ver o equilíbrio do treino.';
  else if(focus.unknown&&focus.marked)headline=focus.name+' · '+sets(focus.marked)+' de trabalho e '+focus.unknown+' sem tipo. O total pode mudar.';
  else if(focus.unknown)headline=focus.name+' · '+sets(focus.unknown)+' sem tipo. Falta separar trabalho de aquecimento.';
  else headline=focus.name+' · '+focus.marked+' de '+sets(total)+' de trabalho na semana.';

  const workoutDays=new Set(work.sessions.filter(s=>s.summary.date>=start&&s.summary.counts.primary).map(s=>s.summary.date)).size;
  const details=[
    (total===unknown?sets(total)+' sem tipo.':
      count(total-unknown,'série marcada','séries marcadas')+' como trabalho'+(unknown?' e '+unknown+' sem tipo':'')+'.'),
    ...ordered.map(explain),
    'Cada série entra em um só grupo. Aquecimentos, ajustes e continuações de uma série ficam de fora.',
    b.inferredSets?'O nome do exercício ajudou a identificar o grupo em '+sets(b.inferredSets)+'.':'',
    partial?'Alguns treinos ficaram incompletos. Esta conta usa apenas as séries ligadas a um exercício.':''
  ].filter(Boolean);
  return {...base,headline,action:b.unassignedSets&&focus.name==='Sem grupo'?'Indique o grupo desses exercícios.':
    unknown?'Separe aquecimento de trabalho ao registrar as séries.':'Mantenha a marcação para comparar os grupos na próxima semana.',
    sample:days(workoutDays)+' · '+sets(total),confidence:partial||unknown*2>=total?'Baixa':unknown||b.inferredSets||b.unassignedSets?'Moderada':'Alta',
    details,score:partial?45:unknown?Math.min(79,59+Math.round(20*unknown/total)):34};
}

// Keep the two sides on exactly the same distribution of weekdays and
// sources. Overlap weights give sparse comparisons less influence. This is
// the within-stratum difference, not a causal or population estimate.
function compare(observations){
  const strata=new Map();
  for(const {date,cohort,short,value} of observations){
    const weekday=new Date(date+'T12:00:00Z').getUTCDay();
    const key=JSON.stringify([cohort,weekday]);
    if(!strata.has(key))strata.set(key,{weekday,a:0,b:0,na:0,nb:0,dates:[]});
    const s=strata.get(key);
    if(short){s.a+=value;s.na++;}else{s.b+=value;s.nb++;}
    s.dates.push(date);
  }
  const matched=[...strata.values()].filter(s=>s.na&&s.nb);
  const na=sum(matched,'na'),nb=sum(matched,'nb');
  const weekdays=new Set(matched.map(s=>s.weekday)).size;
  const overlap=matched.reduce((v,s)=>v+Math.min(s.na,s.nb),0);
  const result={na,nb,total:na+nb,weekdays,overlap};
  if(overlap<4||na+nb<12||weekdays<2)return {...result,usable:false};
  let a=0,b=0,weight=0;
  const direction=new Map();
  for(const s of matched){
    const w=s.na*s.nb/(s.na+s.nb);
    a+=w*s.a/s.na;
    b+=w*s.b/s.nb;
    weight+=w;
    direction.set(s.weekday,(direction.get(s.weekday)||0)+w*(s.a/s.na-s.b/s.nb));
  }
  const values=matched.flatMap(s=>s.dates).sort();
  const agreement=[...direction.values()].filter(d=>Math.sign(d)===Math.sign(a-b)).length;
  return {...result,usable:true,a:a/weight,b:b/weight,dates:dates(values[0],values.at(-1)),agreement};
}

function sleepInsight(data,status,today,start,end,work){
  const base={id:'sleep',title:'Sono e dia seguinte',period:dates(start,end)};
  const empty={...base,empty:true,score:0,confidence:'Baixa',sample:'Poucas noites com dados do dia',
    headline:'Ainda faltam dias parecidos para comparar o sono.',
    action:'Continue registrando o sono e a atividade no mesmo relógio.',details:[]};
  const complete=ready('sourceMetrics',data,status);
  if(!complete&&(!ready('sleep',data,status)||status.sourceMetrics))return {...empty,action:'Atualize os dados de sono e atividade.'};
  const read=key=>dailyPoints(key,{data:{[key]:complete?data.sourceMetrics:
    ready(key,data,status)?data[key]:[]},status},today);
  const sleep=read('sleep'),active=read('active');
  const movement=[],training=[];
  let countSleep=0,apple=true;
  for(const [day,night] of sleep){
    if(!within(day,start,end)||night.partial||night.ambiguous||!(night.value>0))continue;
    countSleep++;
    if(!/^Apple Saúde/i.test(night.source))apple=false;
    // The daily sleep export has a calendar date, not a bedtime. Treat it
    // as the presumed waking day; do not shift it forward a second time.
    const short=night.value<7,energy=active.get(day),logged=work?.daily.get(day);
    if(energy?.value>0&&!energy.partial&&!energy.ambiguous)
      movement.push({date:day,short,cohort:[night.cohort,energy.cohort],value:energy.value});
    if(logged)training.push({date:day,short,cohort:[night.cohort],value:logged});
  }
  const energy=compare(movement),trainingDays=compare(training);
  const main=energy.usable?energy:trainingDays;
  const method='Separamos noites abaixo de 7 h das demais. Segunda foi comparada com segunda, e assim por diante, sempre nas mesmas fontes. Dias com mais exemplos dos dois lados pesam mais.';
  const source=apple&&countSleep?'pelo Apple Saúde':'pela fonte';
  const basis='Usamos a data atribuída à noite '+source+' como provável dia de acordar. O resumo diário não informa a hora exata. A rotina e o tipo de treino também podem explicar diferenças.';
  if(!main.usable)return {...empty,sample:countSleep?nights(countSleep):'Sem noites registradas',
    details:[method,basis,'Para comparar, precisamos de 12 dias ou mais e ao menos quatro pares de noites em dois ou mais dias da semana.']};
  const a=Math.round(main.a),b=Math.round(main.b),activeFirst=main===energy;
  const label=activeFirst?'gasto ativo':'número de séries nos dias de treino';
  const amount=activeFirst?n(a)+' contra '+n(b)+' kcal':n(a)+' contra '+sets(b);
  const mixed=main.agreement*2<=main.weekdays;
  const close=Math.abs(main.a-main.b)<main.b*.05;
  const headline=a===b?'O '+label+' ficou parecido após noites mais curtas, com '+(activeFirst?n(a)+' kcal':sets(a))+' nos dois grupos.':
    'Após menos de 7 h de sono, o '+label+' '+(close?'mudou pouco':mixed?'variou conforme o dia':'parece '+(a<b?'menor':'maior'))+', com '+amount+'.';
  const describe=(label,r,unit)=>label+' · '+(unit==='séries'?sets(r.a):n(r.a)+' '+unit)+' em '+days(r.na)+' após menos de 7 h, contra '+(unit==='séries'?sets(r.b):n(r.b)+' '+unit)+' em '+days(r.nb)+' após 7 h ou mais. '+r.dates+'.';
  const details=[
    energy.usable?describe('Gasto ativo médio',energy,'kcal'):'',
    trainingDays.usable?describe('Média por dia de treino',trainingDays,'séries'):
      'Ainda faltam treinos nos mesmos dias da semana para comparar as séries.',
    trainingDays.usable?'Contamos as séries registradas, inclusive aquecimentos, sem as continuações. Dias sem treino registrado não entram na média.':'',
    close&&a!==b?'A diferença entre as médias ficou abaixo de 5%.':'',
    method,basis
  ].filter(Boolean);
  const stable=main.agreement*3>=main.weekdays*2&&main.total>=28&&main.overlap>=10&&main.weekdays>=4;
  return {...base,headline,sample:days(main.total)+' · '+nights(main.na)+' abaixo de 7 h',
    period:main.dates,confidence:stable?'Moderada':'Baixa',details,
    action:'Compare sua disposição nos próximos dois treinos parecidos.',score:close?46:stable?75:50};
}

export function trainingInsights(data={},status={},today=localDay()){
  const start=shift(today,-90),end=shift(today,-1),work=sessionsFor(data,status,start,end);
  return [sleepInsight(data,status,today,start,end,work),volumeInsight(data,status,today,end,work)];
}
