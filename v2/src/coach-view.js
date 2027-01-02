import {esc,fmtDate,fmtNum,countLabel} from './core.js';
import {shift} from './week-model.js';
import {validDay} from './history-tools.js';
import {trainingSessionSummary} from './training-session-summary.js';
import {coachBalance,getDisplayGroup} from './coach-balance.js';
import {coachProgress} from './coach-progression.js';
import {nextWorkout} from './coach-next.js';
import {coachVolume} from './coach-volume.js';

const date=d=>fmtDate(d).slice(0,5);
const dates=(a,b)=>date(a)+'–'+date(b);
const age=n=>n===0?'hoje':n===1?'ontem':'há '+n+' dias';
const fmt=n=>fmtNum(n,0,1);
const arrow='<i class="tcChevron" aria-hidden="true"></i>';
const heading=(title,period)=>`<span class="tcHeading"><b>${title}</b><small>${period}</small>${arrow}</span>`;
// Keep the original values in the model. Only labels change in the UI.
const readable=value=>esc(String(value??'').replace(/\breps\b/giu,'repetições').replace(/\brep\b/giu,'repetição')
  .replace(/× (\d+(?:[.,]\d+)?)$/u,(_,n)=>'× '+n+(n==='1'?' repetição':' repetições')));
const labels={up:'Subiu',same:'Manteve',down:'Caiu',mixed:'Misto',reference:'Referência'};

// Preserve the session reader's global conflict checks without scanning every
// historical set for every session. Conflicting rows follow all their parents.
function indexRows(list,parents){
  const byParent=new Map(),byId=new Map();
  for(const row of list||[]){
    if(!row)continue;
    const id=row.source_record_id||row;
    if(!byId.has(id))byId.set(id,{rows:[],keys:new Set()});
    const group=byId.get(id);
    group.rows.push(row);
    for(const key of parents(row))if(key)group.keys.add(key);
  }
  for(const {rows,keys} of byId.values())for(const key of keys){
    if(!byParent.has(key))byParent.set(key,[]);
    byParent.get(key).push(...rows);
  }
  return byParent;
}
export function coachSessions(rows,data,status){
  const parent='workout_source_record_id',linked=new Map();
  const exercises=indexRows(data.exercises,r=>{
    if(r.source_record_id){
      if(!linked.has(r.source_record_id))linked.set(r.source_record_id,new Set());
      linked.get(r.source_record_id).add(r[parent]);
    }
    return [r[parent]];
  });
  const sets=indexRows(data.sets,r=>[r[parent],...(linked.get(r.exercise_source_record_id)||[])]);
  const seen=new Set(),sessions=[];
  for(const w of rows){
    const id=w.source_record_id;
    if(!id||seen.has(id))continue;
    seen.add(id);
    const summary=trainingSessionSummary(w,{workouts:data.workouts,
      exercises:Array.isArray(data.exercises)?exercises.get(id)||[]:null,
      sets:Array.isArray(data.sets)?sets.get(id)||[]:null},status);
    if(summary.sessionAvailable)sessions.push({w,summary});
  }
  return sessions;
}

function observation(p){
  return p?`<span>${fmtDate(p.date)} · ${readable(p.text)}</span>`:'';
}
function movement(row){
  const pair=[row.previous,row.current].filter(Boolean);
  const source=[...new Set(pair.map(p=>[p.machine,p.location].filter(Boolean).join(' · ')).filter(Boolean))];
  const label=labels[row.direction]+(row.direction==='reference'||row.direction==='same'?'':' · '+readable(row.label));
  return `<div class="tcDetail">
    <b>${esc(row.name)}</b><strong${row.direction==='reference'?' class="tcNeutral"':''}>${label}</strong>
    ${pair.map(observation).join('')||'<span>Sem série identificada</span>'}
    ${source.length?`<small>${esc(source.join(' → '))}</small>`:''}
    ${row.reason?`<small>${esc(row.reason)}</small>`:''}
  </div>`;
}
// Keep the complete exercise label and equipment in the expanded breakdown.
function shortName(name){
  return name.replace(/\s*\([^()]*\)/g,'').replace(/\s+\d+\s*[-–—]\s*\d+.*$/u,'')
    .replace(/^(?:cadeira\s+)?(extensora|adutora|abdutora)(?: bilateral)?$/i,(_,n)=>n[0].toUpperCase()+n.slice(1))
    .replace(/^panturrilha(?:s)? (?:na |em )?máquina$/i,'Panturrilha').trim()||name;
}
function plainVerdict(p,available){
  const signal=p.signals[0];
  const change=signal?esc(shortName(signal.name))+' · <strong>'+fmt(signal.previous.reps)+' → '+fmt(signal.current.reps)+'</strong> repetições na mesma carga.':'';
  if(!available)return ['A ficha não carregou.','Tente abrir Treinos novamente.'];
  if(!p.total)return ['Registre seu próximo treino.','Nenhum exercício registrado em quatro semanas.'];
  if(!p.compared)return ['Ainda não dá para comparar.',p.withHistory?'Faltam séries de trabalho em condições equivalentes.':'Não há uma série anterior para comparar.',change];
  const loss=p.rows.find(r=>r.direction==='down');
  const first=p.down>p.up?loss:p.top[0]||loss;
  const example=first?esc(shortName(first.name))+' · <strong>'+readable(first.label)+'</strong>':'';
  if(p.compared===1)return ['Repita os outros exercícios para acompanhar a evolução.','Só dá para avaliar um exercício. '+(example||(p.same?'O resultado se manteve.':'Carga e repetições mudaram em sentidos opostos.'))];
  const verdict=p.up>p.compared/2?'Há sinais de avanço.':
    p.down>p.compared/2?'Há sinais de queda.':
    p.same>p.compared/2?'Você manteve o ritmo.':'Os resultados variam.';
  return [verdict,example||(p.same>p.compared/2?'Você repetiu as cargas e repetições.':'Carga e repetições mudaram em sentidos opostos.')];
}
function progressCard(p,start,end,available){
  const rows=p.total?p.rows:p.fallback;
  const [verdict,reason,example]=plainVerdict(p,available);
  const score=p.compared?`<span class="tcNumbers">${[['up','Subiu','Subiram','↗'],['same','Manteve','Mantiveram','→'],['down','Caiu','Caíram','↘']].map(([k,one,many,icon])=>
    `<span><b>${p[k]}<i aria-hidden="true">${icon}</i></b><small>${p[k]===1?one:many}</small></span>`).join('')}</span>`:'';
  const history=[countLabel(p.total,'exercício registrado','exercícios registrados'),
    p.withHistory?p.withHistory+' com registro anterior':'',
    p.withoutHistory?p.withoutHistory+' sem registro anterior':''].filter(Boolean).join(' · ');
  const fallback=rows.filter(r=>r.direction==='reference'&&(r.current||r.previous))
    .sort((a,b)=>Number(!!b.previous)-Number(!!a.previous)||b.date.localeCompare(a.date)).slice(0,2);
  const signals=p.signals.map(({name,current:c,previous:o})=>
    `<span class="tcSignal"><b>${esc(name)}</b><span>${fmt(c.weight)} kg · <strong>${fmt(o.reps)} → ${fmt(c.reps)}</strong> repetições</span><small>${date(o.date)} → ${date(c.date)}</small></span>`).join('');
  const readings=signals||fallback.map(r=>{
    const ref=r.current||r.previous;
    return `<span class="tcHighlight"><span>${esc(r.name)} <small>${fmtDate(ref.date)}</small></span><strong>${readable(ref.text)}</strong></span>`;
  }).join('');
  const highlights=p.top.length?p.top.map(r=>`<span class="tcHighlight"><span>${esc(r.name)}</span><strong>${readable(r.label)}</strong></span>`).join(''):readings;
  const priority=new Set([...p.signals,...p.top].map(r=>r.name));
  const named=[...priority];
  const ordered=rows.slice().sort((a,b)=>Number(priority.has(b.name))-Number(priority.has(a.name))||
    named.indexOf(a.name)-named.indexOf(b.name)||
    Number(!!b.previous)-Number(!!a.previous));
  const total=`${p.compared} de ${p.total} ${p.total===1?'comparável':'comparáveis'}`;
  return `<details class="tcCard tcProgress" data-disclosure="coach-progress">
    <summary data-coach-verdict>
      ${heading('Progresso por exercício','28 dias encerrados')}
      <span class="tcHow">Ver cargas e repetições</span>
    </summary>
    <div class="tcMore">
      <p class="tcAnswer">${verdict}</p>
      <p>De ${fmtDate(start)} a ${fmtDate(end)}</p>
      <p class="tcSupport">${reason}${example?`<span>${example}</span>`:''}</p>
      ${!available?'<span class="tcNotice">A ficha não carregou por completo.</span>':!p.total?'<span class="tcNotice">Sem exercícios nas quatro semanas encerradas.</span>':score||
        `<p class="tcHistoryNote">${history}.</p>`}
      ${highlights?`<span class="tcHighlights${p.top.length?'':' tcRefs'}">${!p.top.length?'<small>Nos registros'+(signals?' · mesma carga':'')+'</small>':''}${signals&&!p.top.length?`<span class="tcSignalGrid">${highlights}</span>`:highlights}</span>`:''}
      ${p.total&&available?(p.compared?`<span class="tcCaption">Exercícios · ${total}${p.mixed?' · '+countLabel(p.mixed,'misto'):''}${p.references?' · '+countLabel(p.references,'referência'):''}</span>`:
         '<span class="tcCaption">Registre a ordem das séries, a máquina, a técnica e o esforço em cada treino.</span>'):''}
      <div data-reading-note><b>Progresso nos treinos</b>
      ${p.compared?'<p>Última série de trabalho completa contra a primeira comparável. Avanços ordenados pela variação percentual de carga ou, com carga igual, de repetições.</p>':''}
      ${p.mixed?'<p>Misto indica que a carga e as repetições mudaram em sentidos opostos.</p>':''}
      ${p.references||p.fallback.length?'<p>O histórico inclui datas anteriores à janela. Os sinais pontuais mostram registros e ficam fora do veredito.</p>':''}
      </div>
      ${ordered.length?`<details class="tcArchive" data-disclosure="coach-exercises"><summary>Ver todos os exercícios</summary>${ordered.map(movement).join('')}</details>`:''}
    </div>
  </details>`;
}
// Untyped sets are the upper bound. Missing data never become zero.
const ceiling=g=>(g.sets||0)+(g.possible||0);
const setText=g=>g.possible?(g.sets?g.sets+' a ':'até ')+ceiling(g):String(g.sets);
function balanceCard(b){
  const counted=b.groups.filter(g=>g.inWindow!==false).map(g=>{
    if(g.zone!=='partial'||!g.min||b.unassignedSets||b.incomplete)return g;
    const zone=ceiling(g)<g.min?'below':g.sets>g.max?'above':g.sets>=g.min&&ceiling(g)<=g.max?'within':'partial';
    return {...g,zone};
  });
  return `<details class="tcCard tcBalance" data-coach-groups data-disclosure="coach-groups">
      <summary>${heading('Grupos musculares','Últimos 7 dias')}
        <span class="tcHow">Ver séries por grupo</span>
      </summary>
      <div class="tcMore">
        <small data-coach-live>Séries · ${dates(b.weekStart,b.end)} · inclui hoje</small>
        ${muscleList(counted,b)}
        <div data-reading-note><b>Grupos musculares</b>
        <p>Cada série entra em um grupo. Aquecimentos e prolongamentos ficam de fora. A faixa semanal serve de referência.</p>
        ${counted.some(g=>g.displaySets===0)?'<p>Zero indica que não há séries registradas no grupo. O treino pode ter ocorrido sem registro.</p>':''}
        ${b.unknownSets?'<p>A contagem inclui séries sem tipo informado. O limite inferior considera só as séries de trabalho confirmadas.</p>':''}
        ${b.partial?`<p>Parcial · ${[b.inferredSets?countLabel(b.inferredSets,'série com grupo estimado pelo nome','séries com grupo estimado pelo nome'):'',b.unknownSets?countLabel(b.unknownSets,'série sem tipo','séries sem tipo'):'',b.unassignedSets?countLabel(b.unassignedSets,'série sem grupo','séries sem grupo'):''].filter(Boolean).join(' · ')||'Há fichas incompletas'}.</p>`:''}
        </div>
        ${b.groups.length?'<h3>Último treino por grupo · 4 semanas</h3>':''}
        ${b.groups.slice().sort((a,b)=>b.days-a.days).map(g=>`<div class="tcLast"><span>${esc(g.name)}${g.lastInferred?'<small>Grupo estimado pelo nome</small>':''}</span><b>${age(g.days)}<small>${fmtDate(g.last)}</small></b></div>`).join('')}
      </div>
    </details>`;
}
const lights={none:'Sem série direta',low:'Abaixo da faixa',ok:'Na faixa',high:'Acima da faixa',unknown:'Dados incompletos'};
function muscleRow(g){
  const notes=[lights[g.light],g.min!=null&&g.max!=null?`Faixa semanal de ${g.min} a ${g.max} séries`:'Sem faixa definida',
    g.possible?countLabel(g.possible,'série sem tipo informado','séries sem tipo informado'):'',
    g.inferred?'Grupo estimado pelo nome':''].filter(Boolean);
  const unit=g.displaySets==null?'sem contagem':g.displaySets===1?'série':'séries';
  return `<span class="tcMuscle tcGroup" data-zone="${g.zone}" data-light="${g.light}">
    <i class="tcDot" aria-hidden="true"></i>${esc(g.name)}<b>${g.displaySets??'—'}</b><span>${unit}</span>
    <small>${notes.join(' · ')}</small></span>`;
}
function muscleList(groups,b){
  if(!groups.length||groups.every(g=>g.displaySets==null)){
    const message=b.incomplete?'Atualize as fichas para conferir as séries.':b.unassignedSets?
      'Confira o grupo dos exercícios registrados.':'Sem séries registradas nos últimos 7 dias.';
    return '<span class="tcNotice">'+message+'</span>';
  }
  const order=Object.keys(lights);
  const sorted=groups.slice().sort((a,b)=>order.indexOf(a.light)-order.indexOf(b.light)||
    a.displaySets-b.displaySets||a.name.localeCompare(b.name,'pt-BR'));
  return `${b.incomplete?'<span class="tcNotice">Só as séries identificadas nas fichas disponíveis.</span>':''}
    <span class="tcMuscles">${sorted.map(muscleRow).join('')}</span>`;
}
// Describe a logging gap only when we can account for this week's groups.
function leastRecentGroup(b){
  if(b.incomplete||b.unassignedSets||!b.weekSessions)return null;
  return b.groups.filter(g=>g.displaySets===0&&g.days>=7&&g.recentDays)
    .sort((a,b)=>b.days-a.days||b.recentDays-a.recentDays)[0]||null;
}
function nextCard(next,alert,b){
  const gap=leastRecentGroup(b);
  const notice=gap?`<span class="tcGap" data-coach-gap><b>${esc(gap.name)}</b> sem registro há ${gap.days} dias</span>`:'';
  if(!next)return `<details class="tcCard tcNext" data-coach-next data-disclosure="coach-next">
    <summary>${heading('Próximo treino','')}
      <span class="tcAnswer" data-coach-advice>Use “Registrar treino” para anotar cargas e repetições.</span>
      ${notice}
    </summary>
    <div class="tcMore"><p>Para sugerir uma carga, usamos séries recentes com peso em kg, repetições e pelo menos dois dias desde o último treino do grupo.</p></div>
  </details>`;
  const {focus:g,title,rows}=next;
  const recorded=g.zone==='missing'?(g.partial?'faltam dados':'sem séries registradas'):g.possible?setText(g)+' séries':countLabel(g.sets,'série');
  const group=g.name.toLocaleLowerCase('pt-BR');
  const missing=gap?.name===g.name;
  const why=missing?'Retome '+group+', sem registro na última semana.':
    g.light==='low'&&!b.unassignedSets?'Priorize '+group+', com poucas séries registradas na semana.':
    'Priorize '+group+' pelo intervalo entre treinos.';
  const allRepeat=rows.every(r=>!r.increase&&!r.limit);
  const allUnknown=rows.every(r=>!r.typed);
  return `<details class="tcCard tcNext" data-coach-next data-disclosure="coach-next">
    <summary>${heading('Próximo treino','Sugestão'+(title===g.name?'':' · '+esc(title)))}
      <span class="tcAnswer" data-coach-advice${missing?' data-coach-gap':''}>${esc(why)}</span>
      ${missing?'':notice}
      <span class="tcTargets">${rows.map(r=>`<span class="tcHighlight"><span>${esc(shortName(r.name))}</span><strong>${readable(r.target)}</strong></span>`).join('')}</span>
    </summary>
    <div class="tcMore">
      <p>${esc(g.name)} · último registro em ${fmtDate(g.last)} (${age(g.days)}). Na semana, ${recorded} para uma faixa de ${g.min} a ${g.max} séries.${title!==g.name?' O treino inclui grupos relacionados abaixo da faixa.':''}</p>
      <p data-reading-note>${allRepeat?'Repita a carga e as repetições da série registrada no mesmo equipamento.':'Metas para uma série no mesmo equipamento. Só sugerimos aumento nas mesmas condições.'}${allUnknown?' O tipo de série não foi registrado.':''}${rows.length<3?' Só há base para estes movimentos no grupo.':''}</p>
      ${alert?`<p>${esc(alert)}</p>`:''}
      ${rows.map(r=>`<div class="tcDetail">
        <b>${esc(r.name)}</b>
        <span>${fmtDate(r.date)} · ${readable(r.current)}${r.typed||allUnknown?'':' · tipo não informado'}</span>
        <small>${esc([r.machine,r.location].filter(Boolean).join(' · ')||'Equipamento não identificado')}</small>${allRepeat?'':'<span>'+esc(r.reason)+'</span>'}
      </div>`).join('')}
    </div>
  </details>`;
}

// Keep the original arrays intact so the session reader can detect conflicting IDs.
function trainingRows(data,today){
  return (Array.isArray(data.workouts)?data.workouts:[]).filter(w=>{
    const day=validDay(w?.workout_date);
    return day&&day<=today&&w.is_canonical===true&&w.record_status!=='quarantined';
  }).sort((a,b)=>String(b.workout_date).localeCompare(String(a.workout_date)));
}

// Muscle distribution is live, including today. Frequency, progression,
// sleep and volume keep their completed periods. Never concatenate today's
// raw sets onto yesterday's totals, which would make an eight-day week.
export function liveMuscleGroups(data={},status={},today,rows=trainingRows(data,today),sessions=coachSessions(rows,data,status)){
  const summary=coachBalance({sessions,data,status,today,start:shift(today,-27),end:today});
  const ids=new Set(sessions.map(s=>s.w.source_record_id));
  const incomplete=summary.incomplete||status.workouts!=='ready'||!Array.isArray(data.workouts)||
    rows.some(w=>validDay(w.workout_date)>=summary.weekStart&&!ids.has(w.source_record_id));
  // Preserve known positive counts if another session lacks detail. A gap
  // can only be inferred if every eligible set has a group and source links.
  const groups=summary.groups.map(g=>{
    if(!incomplete&&(!summary.unassignedSets||g.displaySets>0))return g;
    const amount=ceiling(g);
    return {...g,partial:true,displaySets:amount||null,light:'unknown',zone:amount?'partial':'missing'};
  });
  const quietGroups=groups.filter(g=>g.displaySets===0&&g.recentDays)
    .sort((a,b)=>b.days-a.days||b.recentDays-a.recentDays).map(g=>g.name);
  return {...summary,groups,quietGroups,incomplete};
}

export function trainingAdvice(data={},status={},today){
  const rows=trainingRows(data,today),sessions=coachSessions(rows,data,status);
  const input={sessions,data,status,today,start:shift(today,-28),end:shift(today,-1)};
  const liveGroups=liveMuscleGroups(data,status,today,rows,sessions);
  const balance=coachBalance(input),volume=coachVolume(input);
  const progress=coachProgress({...input,preferredGroup:balance.preferredGroup,groupFor:getDisplayGroup});
  const next=nextWorkout(input,liveGroups,progress.next,volume.alert);
  return {balance,liveGroups,next,progress,volume};
}

export function renderCoach(rows,data,status,today,sessionHTML='',scheduled=''){
  const {balance:b,liveGroups,next,progress:p,volume:v}=trainingAdvice(data,status,today);
  const w=rows[0],available=['workouts','exercises','sets'].every(k=>status[k]==='ready'&&Array.isArray(data[k]));
  const sessionRow=(row,latest)=>{
    const id=esc(row.source_record_id),date=fmtDate(row.workout_date);
    const duration=Number(row.duration_minutes);
    const facts=[row.location,Number.isFinite(duration)&&duration>0?(row.telemetry_duration_is_approximate?'≈ ':'')+fmt(duration)+' min':null].filter(Boolean).join(' · ');
    const label=`<span><b>${esc(row.workout_type||'Treino')}</b>${facts?`<small>${esc(facts)}</small>`:''}</span><time datetime="${esc(row.workout_date)}">${date}</time>${arrow}`;
    // The depth handler opens the selected session on its own screen. The
    // existing disclosure also works while the depth handler is loading.
    return latest&&sessionHTML?`<details class="tcLastSession" data-coach-latest>
      <summary data-depth-workout="${id}" class="tcSessionRow">${label}</summary>
      <div class="tcSessionBody">${sessionHTML}</div>
    </details>`:`<button type="button" class="tcSessionRow" data-depth-workout="${id}">${label}</button>`;
  };
  const recent=`<section data-training-recent>
    <header><h2>Sessões recentes</h2>${w?'<button type="button" data-depth-training-view="history">Ver todas</button>':''}</header>
    ${w?rows.slice(0,3).map((row,i)=>sessionRow(row,i===0)).join(''):'<p>Você ainda não registrou um treino. Use “Registrar treino” para começar.</p>'}
    ${scheduled}
  </section>`;
  return `${recent}<div class="tcBoard">
    ${nextCard(next,v.alert,liveGroups)}
    ${balanceCard(liveGroups)}
    ${progressCard(p,v.weeks[0].start,b.end,available)}
  </div><details data-reading-about data-disclosure="coach-about"><summary>Sobre estes dados</summary></details>`;
}
