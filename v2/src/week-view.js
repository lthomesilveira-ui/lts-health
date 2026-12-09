import {displaySource} from './source-display.js';
import {labResultText} from './labs-layout-v2.js';
import {state,esc,fmtDate,fmtNum} from './core.js';
import {calendar,comparableLoad,localDay,metrics,periods,readings,readingsForRecovery,shift,training} from './week-model.js';
import {trainingSessionSummary} from './training-session-summary.js';
import {hasReportedMeasurementIssue,isSetExtension,setStepLabel} from './training-session.js';

const short=d=>d?fmtDate(d).slice(0,5):'';
const range=b=>short(b.start)+' a '+fmtDate(b.end);
const num=(v,p=0)=>fmtNum(v,p,p);
const fmt=(key,value)=>num(value,key==='sleep'?1:0)+' '+metrics[key][2];
const stamp=t=>t?new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date(t)):'';
const quantity=(n,one,many)=>n+' '+(n===1?one:many);
const button=(pane,label,id='',cls='')=>`<button type="button" class="${cls}" data-week-pane="${esc(pane)}" data-week-id="${esc(id)}">${label}</button>`;
const back=()=>'<button type="button" class="wkBack" data-week-back>‹ Voltar</button>';
const empty=(status,key)=>status==='error'?'Fonte indisponível':!status||status==='loading'?'Buscando registro…':key==='water'?'Água ainda não sincronizada':'Sem registro no período';
const title=(label,sub)=>`<header class="wkHead"><h1>${esc(label)}</h1><p>${esc(sub)}</p></header>`;
const periodSelect=period=>`<label class="wkPeriod">Período <select data-week-period>${Object.entries(periods).map(([k,v])=>`<option value="${k}" ${period===k?'selected':''}>${v}</option>`).join('')}</select></label>`;
function metricCard(m,store,open=false){
  const p=m.today,v=open?p.value:m.value,status=m.status;
  const count=open?(v!=null?1:0):m.count,total=open?1:m.points.length;
  const partialDays=open?0:m.points.filter(point=>point.partial&&point.value!=null).length;
  const summary=v!=null?fmt(m.key,v):partialDays?'Somente registros parciais':empty(status,m.key);
  const date=open?p.updated:m.updated;
  return button('metric',`<span>${metrics[m.key][0]}</span><strong>${summary}</strong><small>${status==='ready'||v!=null?count+' de '+total+' '+(total===1?'dia':'dias')+' com registro':'Cobertura pendente'}${partialDays?' · '+quantity(partialDays,'dia parcial','dias parciais'):''}${!open&&v!=null?' · média/dia':''}</small><small>${status==='error'?'Atualização pendente':date?'Atualizado '+stamp(date):store.readAt[m.key]?'Consultado '+stamp(store.readAt[m.key]):''}</small><em>Ver detalhes ›</em>`,(open?'today-':'')+m.key,'wkCard');
}
function workoutsCard(t,store,bounds,open){
  const status=store.status.workouts,rows=t.sessions;
  const lastUpdated=rows.map(row=>row.created_at).filter(Boolean).sort().at(-1);
  return button('sessions',`<span>Treinos</span><strong>${rows.length?rows.length+' '+(rows.length===1?'sessão':'sessões'):empty(status)}</strong><small>${status==='ready'||rows.length?t.days+' de '+quantity(bounds.days,'dia','dias')+' com treino':'Cobertura pendente'}</small><small>${lastUpdated?'Atualizado '+stamp(lastUpdated):store.readAt.workouts?'Consultado '+stamp(store.readAt.workouts):''}</small><em>Ver fichas ›</em>`,open?'today':'closed','wkCard');
}
function workoutButton(w,store){
  const sum=trainingSessionSummary(w,store.data,store.status),c=sum.counts;
  return button('session',`<b>${short(w.workout_date)} · ${esc(w.location||w.workout_type||'Treino')}</b><span>${c.exercises!=null?quantity(c.exercises,'exercício','exercícios'):''}${c.primary!=null?' · '+quantity(c.primary,'série','séries'):''}${c.extensions?' · '+(sum.acceptedSets.filter(x=>x.phase==='rest_pause').length===c.extensions?c.extensions+' rest-pause':quantity(c.extensions,'extensão','extensões')):''} ›</span>`,w.source_record_id,'wkLink');
}
function groupList(t,store){
  if(!t.groups.length)return `<p>${empty(store.status.exercises)}</p>`;
  return t.groups.map(g=>`<details data-disclosure="wk-group-${esc(g.kind+' '+g.label)}"><summary><b>${esc(g.label)}</b> · ${g.sessions.size} sessões${store.status.sets==='ready'?' · '+g.primary+' séries':''}</summary><p>${esc(g.kind)} · ${[...g.exercises].map(esc).join(', ')}</p>${store.status.sets==='ready'?`<small>${g.working} séries de trabalho identificadas · ${g.unknown} sem fase registrada</small>`:''}</details>`).join('');
}
function techniqueLabel(value){
  if(!value||['rest_pause','drop'].includes(value))return '';
  const known={straight_set:'série contínua',drop_set:'drop',near_failure:'quase falha',to_failure:'falha',unilateral:'unilateral'};
  return known[value]||(!String(value).includes('_')?value:'técnica descrita na ficha');
}
function observationList(week,t,store){
  const list=[],p=comparableLoad(store,week.bounds);
  if(p)list.push(`<b>${esc(p.exercise)} · carga registrada</b><p>${num(p.latest.value,1)} ${esc(p.unit)} × ${p.reps} em ${short(p.latest.date)}, ante ${num(p.previous.value,1)} × ${p.reps} em ${short(p.previous.date)}. Na próxima ficha, mantenha a referência da máquina e registre a execução.</p>${button('session','Ficha atual',p.latest.workoutId)} ${button('session','Ficha anterior',p.previous.workoutId)}`);
  const workload=t.groups.find(g=>g.unknown>0);
  if(workload)list.push(`<b>${esc(workload.label)} · esforço registrado</b><p>De ${range(week.bounds)}, ${workload.unknown} de ${workload.primary} séries ficaram sem fase. No próximo treino, marque as séries de trabalho para acompanhar o volume do grupo.</p>`);
  for(const k of ['sleep','protein','energy']){
    const m=week.metrics[k];if(m.previous==null||Math.abs(m.value-m.previous)<(k==='sleep'?.25:k==='protein'?5:100))continue;
    list.push(`<b>${metrics[k][0]} · ${m.value>m.previous?'aumento':'redução'} na média</b><p>${fmt(k,m.value)} de ${range(week.bounds)}, ante ${fmt(k,m.previous)} de ${range(m.previousBounds)}. ${m.count} dias comparáveis em cada período. Observe se a tendência se mantém na próxima semana.</p>${button('metric','Ver dias',k)}`);
  }
  const water=week.metrics.water;
  if(water.status==='ready'&&!water.count)list.push(`<b>Água · semana sem leitura válida</b><p>De ${range(week.bounds)}, nenhum dia teve volume confirmado. Acompanhe a chegada do próximo registro do diário antes de avaliar a ingestão.</p>${button('metric','Ver dias','water')}`);
  return list.slice(0,3).map(x=>'<article>'+x+'</article>').join('')||'<p>Ainda não há mudança comparável para destacar nesta semana.</p>';
}
function sessionView(w,store){
  if(!w)return back()+title('Ficha de treino','Sem registro no período');
  const s=trainingSessionSummary(w,store.data,store.status),c=s.counts;
  const extensions=s.acceptedSets.filter(isSetExtension),rp=extensions.filter(x=>x.phase==='rest_pause').length,drop=extensions.length-rp;
  const count=[c.exercises!=null?quantity(c.exercises,'exercício','exercícios'):'',c.primary!=null?quantity(c.primary,'série','séries'):'',rp?rp+' rest-pause':'',drop?drop+' drop':''].filter(Boolean).join(' · ');
  let html=back()+title('Exercícios e séries',fmtDate(w.workout_date)+' · '+(w.location||w.workout_type||'Treino'))+'<p class="wkLead">'+esc(count)+'</p>';
  if(!s.available)html+='<p>'+empty(store.status.exercises==='error'||store.status.sets==='error'?'error':'loading')+'</p>';
  const disputed=hasReportedMeasurementIssue(w,store.data.evidence);
  for(const ex of s.acceptedExercises){
    const sets=s.acceptedSets.filter(x=>x.exercise_source_record_id===ex.source_record_id);
    html+=`<article class="wkExercise"><h2>${esc(ex.exercise)}</h2><p>${esc([ex.machine,ex.muscle_group].filter(Boolean).join(' · '))}</p>${sets.map((x,i)=>{
      const phase={working:'Trabalho',warmup:'Aquecimento',other:'Outra fase',rest_pause:'Rest-pause',drop:'Drop'}[x.phase]||'Fase não registrada';
      const rir=x.rir!=null?'RIR '+x.rir:x.rir_min!=null&&x.rir_max!=null?'RIR '+x.rir_min+'–'+x.rir_max:'';
      const side=({left:'esquerdo',right:'direito',both:'ambos'})[x.side]||x.side;
      const reps=x.reps_raw??x.reps_numeric;
      const flags=[phase,side?'Lado '+side:x.both_sides?'Ambos os lados':'',x.reps_convention==='per_leg'?'por perna':'',x.failure===true?'Falha':x.near_failure===true?'Quase falha':'',rir,techniqueLabel(x.technique),x.rest_pause_seconds||x.rest_seconds?(x.rest_pause_seconds||x.rest_seconds)+' s de pausa':''].filter(Boolean);
      return `<div class="wkSet"><b>${esc(setStepLabel(sets,i))}</b><span>${x.weight!=null?esc(fmtNum(x.weight,0,2)+' '+(x.weight_unit||'')):'Carga não registrada'}${reps!=null?' × '+esc(reps):''}</span><small>${flags.map(esc).join(' · ')}</small></div>`;
    }).join('')}${ex.source_text||sets.some(x=>x.source_text)?`<details><summary>Ver relato do exercício</summary><p>${esc(ex.source_text||sets.map(x=>x.source_text).filter(Boolean).join(' · '))}</p></details>`:''}</article>`;
  }
  if(w.calories_kcal!=null||w.heart_rate_avg!=null||disputed)html+=`<details><summary>Medidas da sessão</summary><p>${w.calories_kcal!=null?'Gasto da sessão · '+num(w.calories_kcal)+' kcal':''}</p><p>${w.heart_rate_avg!=null?'FC média · '+num(w.heart_rate_avg)+' bpm':''} ${disputed?'· FC com ressalva de medição':''}</p></details>`;
  return html+button('legacyWorkout','Abrir ficha completa',w.source_record_id);
}
function metricDetail(m,store,period,open,week){
  const points=open?[m.today]:m.points;
  const extra=open?'Hoje, parcial':range(week.bounds);
  const last=m.latest;
  return back()+title(metrics[m.key][0],extra)+(open?'':periodSelect(period))+
    (!open&&m.previous!=null?`<p>Média anterior · ${fmt(m.key,m.previous)} · ${range(m.previousBounds)}</p>`:'')+
    (m.key==='water'&&m.lastClosed?`<p>Último dia confirmado · ${fmtDate(m.lastClosed.date)} · ${fmt(m.key,m.lastClosed.value)}</p>`:'')+
    (last?`<p>Última leitura disponível · ${fmtDate(last.date)} · ${fmt(m.key,last.value)}${last.partial?' · parcial':''}</p>`:'')+
    `<div class="wkDays">${[...points].reverse().map(p=>`<div><b>${short(p.date)}</b><span>${p.ambiguous?'Leituras divergentes':p.value!=null?fmt(m.key,p.value):m.status==='ready'?'Sem registro no dia':empty(m.status,m.key)}</span><small>${esc(p.source?displaySource(p.source):'')}${p.partial&&p.value!=null?' · parcial':''}${p.updated?' · '+stamp(p.updated):''}</small></div>`).join('')}</div>`+
    (m.key==='water'?'<p>Cada dia usa um único total do MyFitnessPal, vindo do diário ou de uma exportação validada do Google Health. Valores divergentes ficam fora da média. Dias parciais ficam fora da média. Um dia sem leitura não informa quanto você bebeu.</p>':'');
}
function consultation(store,week,t){
  const rows=store.data.body||[],latest=rows[0],b=latest&&rows.filter(x=>x.measured_at===latest.measured_at).length===1?latest:null,prev=b?.device&&rows.find(x=>x.measured_at<b.measured_at&&x.device===b.device&&x.source===b.source);
  const comparable=prev&&b.conditions&&typeof b.conditions==='object'&&Object.keys(b.conditions).length&&prev.conditions&&JSON.stringify(b.conditions)===JSON.stringify(prev.conditions);
  const labs=store.data.labs||[],date=labs[0]?.collection_date;
  return title('Visão para consulta',range(week.bounds))+'<h2>Última bioimpedância</h2>'+
    (b?`<p>${fmtDate(b.measured_at)} · ${esc(b.device||b.source||'Método não registrado')}</p>`+
    [['Peso','weight_kg'],['Massa muscular esquelética','skeletal_muscle_mass_kg'],['Massa de gordura','fat_mass_kg'],['Gordura corporal','body_fat_pct']].map(([name,k])=>`<div class="wkLine"><b>${name}</b><span>${b[k]!=null?num(b[k],1)+(k==='body_fat_pct'?'%':' kg'):'Sem registro'}${comparable&&prev[k]!=null?' · anterior '+num(prev[k],1):''}</span></div>`).join('')+
    (prev?`<p>Exame anterior no mesmo equipamento em ${fmtDate(prev.measured_at)}. ${comparable?'Mesmas condições registradas.':'Horário, hidratação e preparo equivalentes não foram confirmados.'}</p>`:''):'<p>'+(latest?'Mais de uma avaliação na última data. Consulte as fichas de composição.':empty(store.status.body))+'</p>')+
    '<h2>Médias do período</h2>'+['energy','protein','water','total','active','sleep'].map(k=>{const m=week.metrics[k];return `<div class="wkLine"><b>${metrics[k][0]}</b><span>${m.value!=null?fmt(k,m.value):empty(m.status,k)} · ${m.status==='ready'||m.count?m.count+'/'+week.bounds.days+' dias':'Cobertura pendente'}</span></div>`;}).join('')+
    `<p>${store.status.workouts==='ready'?t.sessions.length+' sessões · '+num(t.sessions.length*7/week.bounds.days,1)+' por semana · '+t.days+'/'+week.bounds.days+' dias com treino':empty(store.status.workouts)}</p>`+
    '<h2>Exames e referências do laudo</h2>'+(date?`<p>Coleta de ${fmtDate(date)} · ${esc(labs[0].laboratory||'')}</p>`+labs.filter(x=>x.collection_date===date).map(x=>`<div class="wkLine"><b>${esc(x.biomarker)}</b><span>${esc(labResultText(x))}<small>Referência · ${esc(x.reference_range||'não informada no laudo')}</small></span></div>`).join(''):'<p>'+empty(store.status.labs)+'</p>')+
    '<button data-route="saude">Histórico de exames ›</button>';
}
export function renderWeek(){
  const store=state.week?.owner===state.session?.user?.id&&state.week||{data:{},status:{},readAt:{}};
  const pane=state.ui.weekPane||{},period=state.ui.weekPeriod||'7',today=localDay();
  const selected=pane.kind==='metric'||pane.kind==='sessions'||pane.kind==='consult'?period:'7';
  const week=readings(store,selected,today),t=training(store,week.bounds),dayBounds={start:today,end:today,days:1},day=training(store,dayBounds);
  let html='';
  if(pane.kind==='group'){
    const g=t.groups.find(x=>x.key===pane.id);
    html=back()+title(g?.label||'Grupo treinado',range(week.bounds));
    if(g)html+='<p>'+esc(g.kind)+' · '+quantity(g.sessions.size,'sessão','sessões')+'</p><h2>Exercícios que contribuíram</h2><p>'+[...g.exercises].map(esc).join(', ')+'</p>'+groupList({groups:[g]},store)+t.sessions.filter(w=>g.sessions.has(w.source_record_id)).map(w=>workoutButton(w,store)).join('');
    else html+='<p>'+empty(store.status.exercises)+'</p>';
  }else if(pane.kind==='metric'){
    const open=pane.id.startsWith('today-'),m=week.metrics[pane.id.replace(/^today-/,'')];if(m)html=metricDetail(m,store,period,open,week);
  }else if(pane.kind==='session')html=sessionView(t.all.find(w=>w.source_record_id===pane.id),store);
  else if(pane.kind==='sessions'){
    const isToday=pane.id==='today',selection=isToday?day:t;
    html=back()+title('Treinos',isToday?fmtDate(today):range(week.bounds))+(isToday?'':periodSelect(period))+(selection.sessions.map(w=>workoutButton(w,store)).join('')||'<p>'+empty(store.status.workouts)+'</p>')+'<h2>Grupos treinados</h2>'+groupList(selection,store);
  }else if(pane.kind==='consult')html=back()+periodSelect(period)+consultation(store,week,t);
  else{
    const first=['energy','protein','water'];const latest=t.all[0],last4=training(store,{start:shift(today,-28),end:shift(today,-1)});
    const fourBounds={start:shift(today,-28),end:shift(today,-1),days:28};
    const sleep=week.metrics.sleep;
    // Selection of a new emphasis requires comparable load, recovery and body evidence.
    // Report the available observations independently when any part is missing.
    const priorSleep=readingsForRecovery(store,fourBounds,today);
    const latestBody=(store.data.body||[])[0];
    const load=comparableLoad(store,fourBounds);
    const context4='<p>Sono · '+(priorSleep.count?num(priorSleep.value,1)+' h em '+priorSleep.count+' de 28 dias':empty(sleep.status))+'</p><p>Carga · '+(load?esc(load.exercise)+' · '+short(load.previous.date)+' e '+short(load.latest.date):'sem par de séries com execução comparável')+'</p><p>Composição · '+(latestBody?fmtDate(latestBody.measured_at)+' · '+esc(latestBody.device||latestBody.source||'Método não registrado'):empty(store.status.body))+'</p>';
    html='<div class="wkHeading">'+title('Últimos 7 dias encerrados',range(week.bounds)+' · São Paulo')+'<button type="button" data-home-refresh aria-label="Atualizar a semana">Atualizar</button></div>'+
      '<div class="wkCards">'+first.map(k=>metricCard(week.metrics[k],store)).join('')+workoutsCard(t,store,week.bounds,false)+'</div>'+
      (t.groups.length?'<div class="wkGroupBar">'+t.groups.slice(0,3).map(g=>button('group',esc(g.label)+' · '+(store.status.sets==='ready'?quantity(g.primary,'série','séries'):quantity(g.sessions.size,'sessão','sessões')),g.key)).join('')+'</div>':'')+
      (latest?'<h2>Último treino</h2>'+workoutButton(latest,store):'')+
      '<h2>O que observar</h2><div class="wkInsights">'+observationList(week,t,store)+'</div>'+
      '<h2>Hoje, parcial</h2><p>'+fmtDate(today)+' · São Paulo</p><div class="wkCards wkToday">'+first.map(k=>metricCard(week.metrics[k],store,true)).join('')+workoutsCard(day,store,dayBounds,true)+'</div>'+
      '<h2>Treino da semana</h2>'+groupList(t,store)+'<details data-disclosure="wk-four"><summary>Frequência e séries nas últimas 4 semanas</summary><p>'+range({start:shift(today,-28),end:shift(today,-1)})+'</p>'+groupList(last4,store)+context4+'<p>Os grupos seguem o registro de cada exercício. Estímulo secundário aparece quando a ficha o identifica.</p></details>'+
      '<h2>Gasto e recuperação</h2><div class="wkCards">'+['total','active','sleep'].map(k=>metricCard(week.metrics[k],store)).join('')+'</div><p>O gasto da sessão fica na ficha de cada treino.</p>'+
      button('consult','Visão para consulta ›','','wkLink')+button('legacy','Histórico e indicadores ›','','wkLink');
  }
  return `<section class="ltsHomeReference wkHome">${html}</section>`;
}
