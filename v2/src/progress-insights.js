import {esc,fmtDate,fmtNum,state} from './core.js';
import {polarTotalRows} from './polar-readings.js';
import {diaryReadings,shift,training as sessionSummary} from './week-model.js';
import {nutritionAdvice} from './nutrition-verdict.js';
import {nutritionPlanComparison} from './nutrition-plan-comparison.js';
import {trainingAdvice} from './coach-view.js';
import {conditionsText} from './body-guidance.js';
import {bodyReadout,bodyNotes} from './progress-body.js';
import {currentGoal,phasePicker} from './progress-goal.js';

const n=v=>fmtNum(v,0),short=d=>fmtDate(d).slice(0,5);
const link=(label,attrs)=>`<button type="button" ${attrs}>${esc(label)} ›</button>`;
const meal=link('Ver alimentação','data-route="nutricao"');
const measure=link('Registrar medição','data-entry="body"');
const training=link('Abrir treino','data-open-training-plan');
const logWorkout=link('Registrar treino','data-entry="workout"');
const good=m=>m&&m.count>=5&&!m.partial&&m.value!=null&&m.target>0&&m.delta!=null;
const lastTime=days=>days===0?'hoje':days===1?'ontem':'há '+days+' dias';
const dates=(a,b)=>short(a)+' a '+short(b);
function answer(id,title,line,context,notes,cta){
  return `<details class="pgAnswer" data-answer="${id}" data-disclosure="answer-${id}">
    <summary><span class="pgQuestion">${esc(title)}</span><b>${esc(line)}</b>${context?'<small>'+esc(context)+'</small>':''}</summary>
    <div>${notes.filter(Boolean).map(x=>'<p>'+esc(x)+'</p>').join('')}${cta}</div></details>`;
}
function audit(title,notes){
  return `<div data-reading-note><b>${esc(title)}</b>${notes.filter(Boolean).map(x=>'<p>'+esc(x)+'</p>').join('')}</div>`;
}
// One calendar for the rolling and month-to-date summaries. A closed day
// is eligible only when the main diary accepts it, including source choices.
export function closedPeriods(data,status,today){
  const {metrics,bounds:{end}}=diaryReadings(data,status,'30',today);
  const monthStart=today.slice(0,8)+'01';
  const labels={energy:'Calorias',protein:'Proteína',water:'Água',sleep:'Sono',active:'Gasto ativo',total:'Gasto total'};
  const display=(key,value)=>{
    if(key!=='sleep')return n(value)+' '+(key==='water'?'mL':key==='protein'?'g':'kcal');
    const minutes=Math.round(value*60);
    return Math.floor(minutes/60)+' h '+String(minutes%60).padStart(2,'0');
  };
  // A month may coincide exactly with seven or twenty-eight full days.
  const windows=[[shift(today,-7),'7 dias'],[shift(today,-28),'4 semanas']];
  if(monthStart<=end){
    const match=windows.find(([start])=>start===monthStart);
    if(match)match[1]+=' · mês até ontem';
    else windows.push([monthStart,'Mês até ontem']);
  }
  const coverage=[];
  const polar=polarTotalRows(data.sourceMetrics||[]);
  const panels=windows.map(([start,title],index)=>{
    const span=dates(start,end),activity=status.workouts==='ready'&&Array.isArray(data.workouts)
      ?sessionSummary({data:{workouts:data.workouts},status:{workouts:'ready'}},{start,end}).sessions.length:null;
    const counts=[];
    const facts=Object.entries(labels).map(([key,label])=>{
      const m=metrics[key];
      const used=m.used.filter(day=>day.date>=start&&day.date<=end);
      if(!used.length||m.incomplete||m.status!=='ready')return '';
      counts.push(label+' '+used.length);
      return '<div data-period-metric="'+key+'"><dt>'+label+'</dt><dd>'+display(key,used.reduce((a,p)=>a+p.value,0)/used.length)+'</dd></div>';
    }).filter(Boolean);
    if(counts.length)coverage.push(span+' · '+counts.join(' · '));
    if(activity)facts.push('<div><dt>Treinos</dt><dd>'+n(activity)+'</dd></div>');
    const total=metrics.total;
    const latest=total.status==='ready'&&total.points.filter(p=>p.date>=start&&p.date<=end&&p.value!=null).at(-1);
    const closed=total.status==='ready'&&total.used.filter(p=>p.date>=start&&p.date<=end);
    const reading=p=>short(p.date)+' · '+display('total',p.value);
    // Pair only the last closed Polar day and the reconciled diary for that
    // same date. Never subtract independent period averages.
    const last=index===0&&closed?.length&&closed.at(-1);
    const intake=last&&metrics.energy.status==='ready'&&status.mealEntries==='ready'&&
      metrics.energy.used.find(p=>p.date===last.date&&!p.mealPending&&!p.incomplete);
    const paired=intake&&polar.some(row=>row.metric_date===last.date&&row.source_record_id===last.id&&
      row.source_name===last.source&&Number(row.value)===last.value);
    const net=paired?Math.round(intake.value)-Math.round(last.value):null;
    const balance=net==null?'':'<br>Saldo de '+short(last.date)+' · '+n(intake.value)+' − '+n(last.value)+' = <b>'+
      (net>0?'+':net<0?'−':'')+n(Math.abs(net))+' kcal</b>';
    const note=latest?'<p class="periodLast">Gasto em '+closed.length+' de '+(Math.round((Date.parse(end)-Date.parse(start))/86400000)+1)+' dias'+
      (closed.length?'<br>Último fechado · '+reading(closed.at(-1)):'')+balance+
      (latest.partial?'<br>Parcial · '+reading(latest)+' (fora da média)':'')+'</p>':'';
    return `<div class="pgPeriod"><h3>${title}<small>${span}</small></h3>
      ${facts.length?'<dl>'+facts.join('')+'</dl>':'<p>Sem registros disponíveis.</p>'}${note}</div>`;
  }).join('');
  return `<details class="pgArchive" data-disclosure="closed-periods"><summary>Semana e mês</summary>
    <p>Médias diárias e total de treinos</p>${panels}
    </details>
    ${audit('Dias usados nas médias',['Usamos só dias encerrados com registro válido. Treinos contam sessões. As outras medidas são médias diárias.',...coverage])}`;
}
function foodInfo(data,status,today,week){
  const {energy:e,protein:p}=week;
  const macros=nutritionPlanComparison(data,status,{dashboardPeriod:'7'},today,diaryReadings(data,status,'7',today).metrics);
  const supplemental=macros.metrics.filter(x=>['carbs_g','fat_g'].includes(x.key));
  const notes=[p,e].map(m=>m.value==null?m.label+' sem registro.':
    m.label+' · '+n(m.value)+(m.target>0&&m.delta!=null?' de '+n(m.target):'')+' '+m.unit+' por dia em '+m.count+' de 7 dias.');
  for(const m of supplemental){
    if(m.value==null)continue;
    notes.push(m.label+' · '+n(m.value)+' de '+n(m.target)+' g em '+m.days+' de 7 dias no plano recebido.');
  }
  if(p.origin)notes.push(p.origin+'.');
  if(good(p)&&p.previous!=null)notes.push('Proteína na semana anterior · '+n(p.previous)+' g por dia.');
  const label=p.target>0&&p.value!=null?n(p.value)+' g por dia (meta de '+n(p.target)+' g)':'';
  const shortfall=good(p)&&Math.round(p.delta)<0;
  const missing=!p.count&&!e.count;
  let line=missing?'Registre suas refeições para conferir a semana.':'Complete o diário para comparar com o plano.';
  const other=supplemental.filter(m=>m.value!=null&&m.target>0&&m.days>=5&&!m.partial);
  if(shortfall)line='Faltou proteína, com '+label+'.';
  else if(good(p)){
    const below=other.filter(m=>Math.round(m.delta)<0).sort((a,b)=>a.percent-b.percent)[0];
    line=below?below.label+' abaixo do plano, com '+n(below.value)+' de '+n(below.target)+' g.':
      'Proteína em dia, com '+label+'.';
  }else if(!p.target&&p.count)line='Confira o plano para avaliar a proteína.';
  else if(good(e))line='Você registrou '+n(e.value)+' de '+n(e.target)+' kcal por dia.';
  return {line,notes,shortfall,missing,good:good(p)};
}
function groupInfo(coach){
  const groups=coach?.liveGroups.groups.filter(g=>g.inWindow&&g.displaySets!=null)||[];
  const gaps=(coach?.liveGroups.quietGroups||[]).map(name=>groups.find(g=>g.name===name));
  const low=groups.filter(g=>g.light==='low').sort((a,b)=>a.displaySets/a.min-b.displaySets/b.min);
  const high=groups.find(g=>g.light==='high');
  const focus=gaps[0]||low[0]||high;
  const comparison=coach?.progress.rows.find(r=>r.group===focus?.name&&['up','down','same'].includes(r.direction));
  const line=!coach||coach.liveGroups.incomplete?'Confira as fichas para avaliar a semana.':
    coach.liveGroups.unassignedSets?'Faltam grupos em algumas séries. Confira os exercícios.':
    gaps.length?gaps.slice(0,2).map(g=>g.name.toLocaleLowerCase('pt-BR')).join(' e ')+' sem séries diretas registradas.':
    focus?focus.name+' com '+focus.displaySets+(focus.displaySets===1?' série':' séries')+(focus.light==='high'?', acima do plano.':', abaixo do esperado.'):
    groups.length&&groups.every(g=>g.light==='ok')?'Os grupos registrados ficaram dentro do esperado.':'Registre as séries para ver o equilíbrio.';
  const notes=focus?[
    focus.name+' · último registro '+lastTime(focus.days)+'. Para começar, usamos '+focus.min+' a '+focus.max+' séries por semana.',
    comparison?comparison.name+' · '+(comparison.direction==='same'?'resultado mantido':comparison.label)+' nas últimas quatro semanas.':
      'Ainda não dá para concluir se o desempenho desse grupo mudou.',
    'A medição do corpo inteiro não mostra qual exercício fez diferença. Uma semana sem séries anotadas não prova que você deixou de treinar.'
  ]:['Cada série entra no grupo principal. O resumo inclui séries sem tipo informado.'];
  return {line:line.charAt(0).toUpperCase()+line.slice(1),notes,focus,groups};
}

export function nextSessionView(next,ready,caution){
  if(!next?.rows?.length)return answer('next','Próximo treino',
    ready?'Registre as cargas para montar a próxima sessão.':'Atualize as fichas para montar a próxima sessão.','',[],logWorkout);
  const rows=next.rows.map(row=>{
    const amount=row.target.replace(/(×\s*)([\d.,]+)$/,(_,prefix,count)=>prefix+count+(count==='1'?' repetição':' repetições'));
    return {text:row.name+' · '+amount,source:'Referência de '+fmtDate(row.date),reason:row.reason};
  });
  return `<details class="pgAnswer" data-answer="next" data-disclosure="answer-next">
    <summary><span class="pgQuestion">Próximo treino</span><b>${esc(rows[0].text)}</b><small>${esc(next.title)} · sugestão</small></summary>
    <div>${rows.map(row=>`<p data-next-movement><strong>${esc(row.text)}</strong><br>${esc(row.source)}${row.reason?' · '+esc(row.reason):''}</p>`).join('')}
    ${caution?'<p>'+esc(caution)+'</p>':''}${training}</div>
  </details>`;
}
export function progressSummary(today,season){
  const {data,domainStatus:status}=state,goal=currentGoal();
  const body=bodyReadout(status.body==='ready'?data.body:[],today,goal);
  const {week}=nutritionAdvice(data,status,today);
  const ok=['workouts','sets','exercises'].every(k=>status[k]==='ready');
  const coach=ok?trainingAdvice(data,status,today):null;
  const food=foodInfo(data,status,today,week);
  const contrast=season&&food.good?season.month[0].toUpperCase()+season.month.slice(1)+' · '+n(season.current)+' g/dia ante '+n(season.history)+' g nas mesmas datas do histórico.':'';
  if(contrast)food.notes.push(season.days+' dias deste mês comparados com as mesmas datas em '+season.years+' anos anteriores.');
  const nights=diaryReadings(data,status,'7',today).metrics.sleep;
  const sparseSleep=nights.status==='ready'&&nights.count===1;
  const {water}=week;
  const {balance:b,volume:v,next}=coach||{},groups=groupInfo(coach);
  const current=body.next&&body.next>=today;
  const measurement=body.next?'Repita a medição '+(current?'em '+short(body.next):'agora')+'.':'Faça a primeira medição.';
  const logs=b?.weekSessions;
  const objective=goal?'Seu objetivo':'Objetivo ainda não definido neste aparelho';
  const weekCount=logs?logs+(logs===1?' treino':' treinos'):'';
  const shortPlan=b?.weeklyGap>0&&b?.weeklyPlan;
  const frequency=shortPlan?logs+' de '+shortPlan+' treinos':weekCount;
  const gap=groups.focus;
  const month=body.before&&body.date&&ok?new Set((data.workouts||[]).filter(w=>w.is_canonical===true&&
    w.record_status!=='quarantined'&&w.workout_date>body.previous&&w.workout_date<=body.date).map(w=>w.source_record_id).filter(Boolean)).size:null;
  const bioNotes=[...bodyNotes(body,goal),
    body.forecast||'Ainda não há uma direção repetida no mesmo aparelho para projetar a próxima medição.',
    month?month+(month===1?' treino registrado':' treinos registrados')+' entre as medições.':'',
    conditionsText,measurement];
  const bodyContext=body.period+(body.before?'':' · repita a medição');
  const observe=body.date&&body.date<week.start?'A semana veio depois da medição. ':'';
  const effect=food.shortfall?'Tente aproximar a proteína da meta e acompanhe o músculo na próxima medição.':
    goal?'Na próxima medição, confira se a gordura e o músculo seguiram na direção do seu objetivo.':'Defina um objetivo para personalizar a comparação das medições.';
  const alert=v?.alert|| (food.shortfall&&frequency?'Planeje uma fonte de proteína nas refeições dos dias de treino.':
    shortPlan?'Planeje outra sessão, pois você fez '+frequency+'.':
    water.count===0&&!water.partial?'Registre água nas refeições para acompanhar o dia.':
    body.next&&!current?'Já é hora de repetir a medição.':
    gap?'Reveja a distribuição das séries antes de aumentar a carga.':
    !ok?'Atualize os treinos antes de avaliar a semana.':measurement);
  const notice=[v?.interpretation,shortPlan?'O plano prevê '+shortPlan+' treinos por semana.':'',
    water.count===0&&!water.partial?'Sem volumes de água anotados nos sete dias.':'',
    observe+'Uma mudança na alimentação não permite prever quantos quilos de músculo ou gordura vão mudar.'];
  const reason=next?.focus;
  const reasonText=reason?reason.name+' · último registro '+lastTime(reason.days)+'.':'';
  const caution=v?.alert?'Mantenha as cargas registradas enquanto o sono estiver caindo.':
    food.shortfall?'Planeje a refeição junto com o treino. A diferença de proteína não muda a carga sugerida.':'';
  const target=goal?link('Editar objetivo','data-edit-phase'):link('Escolher objetivo','data-edit-phase');
  return `<section class="pgSummary" data-progress-summary><div class="ixJump"><h2>Progresso da semana</h2><button type="button" data-report-section="insights">Análises ↓</button></div>
    <small class="pgWeek" data-evolution-week>7 dias encerrados · ${short(week.start)} a ${fmtDate(week.end)}</small>
    ${answer('body','Composição corporal',body.headline,bodyContext,[measurement],measure+target)}
    ${answer('food','Alimentação e metas',food.shortfall?'A proteína ficou abaixo da meta nos dias registrados.':
      food.good?'A proteína atingiu a meta nos dias registrados.':food.missing?'Sem refeições registradas na semana.':'Faltam registros ou uma meta para comparar.', '',[effect],meal)}
    ${answer('attention','O que merece atenção?',alert,sparseSleep?'Sono · só 1 noite com registro. Ainda não há tendência.':'',[],v?.alert||shortPlan?training:food.shortfall?meal:!water.count?link('Registrar água','data-route="hoje"'):measure)}
    ${answer('balance','Séries por grupo muscular',groups.line,coach?dates(coach.liveGroups.weekStart,today)+' · inclui hoje':'',[],groups.groups.length||!coach||coach.liveGroups.incomplete?training:logWorkout)}
    ${nextSessionView(next,ok,caution)}
    <div class="pgObjective"><small>${esc(objective)}</small>${phasePicker()}</div>
  </section>
  <button class="goTrends" type="button" data-route="tendencias" data-trends-window="7">Ver médias e variações em Tendências ›</button>
  ${audit('Medições',bioNotes.filter(x=>x!==measurement))}
  ${audit('Alimentação',food.notes.filter(note=>!note.includes('por dia')))}
  ${audit('Sono e treino',[...notice,...groups.notes,reasonText,next?'Sugestão pelo intervalo entre treinos e pelas séries da semana.':''])}`;
}