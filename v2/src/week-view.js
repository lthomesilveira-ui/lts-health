import {dailyReferences,referenceEditor} from './personal-goals.js';
import {mealJournal} from './native-meal.js';
import {workingSetReader,workSetComparison,featuredWorkSet} from './training-working-sets.js';
import {waterUi} from './native-water.js';
import {manualWaterDay,waterScope} from './native-water-model.js';
import {displaySource} from './source-display.js';
import {labResultText} from './labs-layout-v2.js';
import {state,esc,fmtDate,fmtNum} from './core.js';
import {comparableLoad,localDay,metrics,periods,readings,readingsForRecovery,shift,training} from './week-model.js';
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
const empty=status=>status==='error'?'Não foi possível atualizar':!status||status==='loading'?'Buscando registro…':'Sem registro';
const title=(label,sub)=>`<header class="wkHead"><h1>${esc(label)}</h1><p>${esc(sub)}</p></header>`;
const periodSelect=period=>`<label class="wkPeriod">Período <select data-week-period>${Object.entries(periods).map(([k,v])=>`<option value="${k}" ${period===k?'selected':''}>${v}</option>`).join('')}</select></label>`;
function syncNotice(store){
  const names={energy:'calorias',protein:'proteína',nutrition:'nutrição',water:'água importada',waterEntries:'diário de água',mealEntries:'refeições',workouts:'treinos',exercises:'exercícios',sets:'séries',body:'peso',total:'gasto total',active:'gasto ativo',sleep:'sono',goals:'metas',nutritionPlans:'plano alimentar'};
  const failed=Object.keys(names).filter(k=>store.status[k]==='error');
  if(!failed.length)return '';
  const reads=failed.map(k=>store.readAt?.[k]).filter(Boolean);
  if(!reads.length)return '';
  const when=stamp(reads.sort()[0]);
  return `<p class="wkSync" role="status">Falha ao atualizar ${failed.filter(k=>store.readAt[k]).map(k=>names[k]).join(', ')}. Última sincronização com o Health · ${when}.</p>`;
}
function dailyValue(m,refs,point=m.today){
  const unit=metrics[m.key][2],target=refs.targets?.[metrics[m.key][3]||'water_ml'];
  // Use the same precision in the headline and the balance. Imported
  // measurements can contain several insignificant decimal places.
  const scale=m.key==='protein'||target!=null&&!Number.isInteger(Number(target))?10:1;
  const missing=point.value==null,v=missing?null:Math.round(Number(point.value)*scale)/scale;
  if(point.ambiguous)return '<strong>'+(point.needsReview?'Conciliar':'Sem total confirmado')+'</strong>';
  if(m.incomplete||point.mealPending){
    if(missing)return m.status==='loading'?'<strong>Buscando registro…</strong>':'';
    return '<strong>'+fmt(m.key,v)+'</strong>'+(m.key==='water'?'':'<small>Total parcial</small>');
  }
  const value=missing?(m.key==='water'?'Nada registrado':'Sem registro hoje'):fmtNum(v,0,1)+' '+unit;
  if(!(target>0))return '<strong>'+value+'</strong>';
  // No entry is different from zero intake. The gap is relative to the diary only.
  const delta=Math.round((target-(v??0))*1000)/1000;
  const exact=Math.abs(delta),rounded=Math.round(exact);
  const measure=exact<1?fmtNum(exact,0,3):(rounded===exact?'':'~')+num(rounded);
  const verdict=delta===0?'Meta atingida':delta<0?'+'+fmtNum(exact,0,3)+' '+unit+' acima da referência':
    (exact===1?'Falta ':'Faltam ')+measure+' '+unit;
  const line=missing?value:fmtNum(v,0,1)+' de '+fmtNum(target,0,1)+' '+unit;
  return `<strong>${line}</strong><small class="wkGap">${verdict}</small>`;
}
function metricCard(m,store,refs){
  const total=m.points.length;
  if(m.status==='error'&&!m.count&&!refs)return '';
  const body=refs?dailyValue(m,refs):`<strong>${m.value!=null?fmt(m.key,m.value):empty(m.status)}</strong><small>Média · ${m.count}/${total} dias com dados${m.incomplete?' · parcial':''}</small>`;
  return body?button('metric',`<span>${metrics[m.key][0]}</span>${body}`,(refs?'today-':'')+m.key,'wkCard'):'';
}
function workoutsCard(t,store,bounds){
  const status=store.status.workouts,rows=t.sessions;
  if(status==='error'&&!rows.length)return '';
  return button('sessions',`<span>Treinos</span><strong>${rows.length?quantity(rows.length,'sessão','sessões'):empty(status)}</strong><small>${t.days}/${bounds.days} dias com treino</small>`,'closed','wkCard');
}
function todayCards(week,store,day,latestWeight,refs){
  const current=day.sessions[0],count=day.sessions.length;
  const recent=latestWeight?fmtNum(latestWeight.weight_kg,1,2)+' kg':empty(store.status.body);
  return `<div class="wkCards wkToday">
    ${metricCard(week.metrics.energy,store,refs)}${metricCard(week.metrics.protein,store,refs)}
    ${store.status.workouts==='error'&&!count?'':`<button type="button" class="wkCard" data-current-training data-week-pane="${current?'session':'sessions'}" data-week-id="${current?esc(current.source_record_id):'today'}">
      <span>Treino${current?' ›':''}</span><strong>${count?quantity(count,'sessão','sessões'):store.status.workouts==='ready'?'Sem registro hoje':empty(store.status.workouts)}</strong>${count?'<small>Hoje</small>':''}
    </button>`}
    ${store.status.body==='error'&&!latestWeight?'':`<button type="button" class="wkCard" data-current-weight data-route="bio">
      <span>Último peso</span><strong>${recent}</strong>${latestWeight?'<small>'+fmtDate(latestWeight.measured_at)+'</small>':''}
    </button>`}
  </div>`;
}
function foodDay(store,week,date=week.today){
  const point=key=>date===week.today?week.metrics[key].today:week.metrics[key].points.find(p=>p.date===date);
  return mealJournal(store,date,{energy:point('energy'),protein:point('protein')},date===week.today);
}
function waterJournal(store,week,date=week.today,allowAdd=true,refs=dailyReferences(store,week.today)){
  const m=week.metrics.water,point=date===week.today?m.today:m.points.find(p=>p.date===date)||{},manual=manualWaterDay(store.data.waterEntries,date),ui=waterUi();
  const ready=store.status.waterEntries==='ready';
  const disabled=ui.busy||ui.pending||!ready?'disabled':'';
  const label=date===week.today?dailyValue(m,refs):
    '<strong>'+(point.ambiguous?'Conciliar':point.value!=null?fmt('water',point.value):empty(m.status))+'</strong>';
  const roll=m.value!=null?fmt('water',m.value):empty(m.status);
  const detail=`<details data-disclosure="native-water-${esc(date)}"><summary>Registros e fontes${manual.drinks.length?' · '+manual.drinks.length:''}</summary>
    ${m.incomplete?'<p>Leitura parcial. Ainda falta conferir uma das fontes de água.</p>':''}
    ${point.source?`<p>Fonte: ${esc(displaySource(point.source))}</p>`:''}${point.needsReview?'<p>Use só o Health se todos os volumes do dia estiverem registrados nele.</p>':''}
    ${manual.drinks.map(r=>`<div class="wkDrink"><span>${num(r.volume_ml)} mL · ${stamp(r.created_at)}</span><div class="wkWaterEdit"><input type="number" min="1" max="100000" step="1" inputmode="numeric" aria-label="Corrigir volume em mL" data-water-draft="${esc(r.entry_id)}" value="${r.volume_ml}"><button data-water-action="correct" data-water-id="${esc(r.entry_id)}" ${disabled}>Corrigir</button><button data-water-action="undo" data-water-id="${esc(r.entry_id)}" ${disabled}>Desfazer</button></div></div>`).join('')||'<p>Nenhum lançamento no Health.</p>'}
    ${manual.drinks.length?`<p>Total dos lançamentos Health: ${num(manual.total)} mL</p>`:''}
    ${point.overlap&&manual.drinks.length&&!point.needsReview?`<p>Fonte selecionada: ${manual.decision==='use_manual'?'Health':'Importada'}</p><button data-water-action="use_manual" data-water-date="${esc(date)}" ${disabled}>Só Health</button> <button data-water-action="use_imported" data-water-date="${esc(date)}" ${disabled}>Só importado</button>`:''}
    </details>`;
  return `<article class="wkWater"><div class="wkWaterHead"><div><span>Água · ${date===week.today?'Hoje':short(date)}</span>${label}${m.incomplete&&point.value!=null?'<small data-water-partial>Total parcial</small>':''}</div>${button('metric','Detalhes ›','water')}</div>
    ${allowAdd?`<div class="wkWaterActions"><button data-water-action="add" data-water-value="250" ${disabled}>+250 mL</button><button data-water-action="add" data-water-value="500" ${disabled}>+500 mL</button></div><div class="wkWaterEdit"><input type="number" min="1" max="100000" step="1" inputmode="numeric" placeholder="Outro (mL)" aria-label="Outro volume em mL" data-water-draft="new-${esc(date)}"><button data-water-action="custom" ${disabled}>Registrar</button></div>`:''}
    ${point.needsReview?`<p class="wkWaterStatus">Há água no Health e em outra fonte. Escolha qual total usar.</p><div class="wkWaterActions"><button data-water-action="use_manual" data-water-date="${esc(date)}" ${disabled}>Só Health · ${num(manual.total)} mL</button><button data-water-action="use_imported" data-water-date="${esc(date)}" ${disabled}>${point.imported?.value!=null?'Só importado · '+num(point.imported.value)+' mL':'Manter importação separada'}</button></div>`:''}
    ${allowAdd&&manual.drinks.length?`<button class="wkUndo" data-water-action="undo" data-water-id="${esc(manual.drinks[0].entry_id)}" ${disabled}>Desfazer último</button>`:''}
    ${ui.notice?`<small role="status">${esc(ui.notice)}</small>`:''}${ui.pending&&!ui.busy?`<button data-water-action="retry">Tentar novamente</button>`:''}
    ${allowAdd&&!(m.status==='error'&&!m.count)?`<div class="wkWaterWeekly"><span>Últimos 7 dias encerrados · ${range(week.bounds)}</span><b>${m.value!=null?'Média · '+roll:roll}</b><small>${m.count}/7 dias com dados${m.incomplete?' · parcial':''}</small></div>`:''}
    ${detail}</article>`;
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
  const pending=store.historyLoading;
  if(pending)html+='<p role="status" data-work-set-pending>Buscando séries anteriores…</p>';
  else if(store.historyFailed)html+='<p role="status" data-work-set-partial>Histórico parcial. Só os registros recentes foram conferidos.</p>';
  const compare=pending?()=>({}):workingSetReader(w,store.data,store.status);
  if(s.available&&!s.acceptedExercises.length)html+='<p>Sem exercícios detalhados para comparar séries.</p>';
  const rows=s.acceptedExercises.map(ex=>{
    const result=compare(ex);
    if(store.historyFailed&&result.kind==='matched'){
      return {ex,result:{...result,kind:'descriptive',reason:'Referência parcial · histórico incompleto.'}};
    }
    return {ex,result};
  });
  const featured=featuredWorkSet(rows);
  if(featured?.result.previous&&featured!==rows[0]){
    html+=`<aside class="wkWorkingOverview"><b>${esc(featured.ex.exercise)}</b>${workSetComparison(featured.result)}</aside>`;
  }
  for(const {ex,result} of rows){
    const sets=s.acceptedSets.filter(x=>x.exercise_source_record_id===ex.source_record_id);
    html+=`<article class="wkExercise"><h2>${esc(ex.exercise)}</h2><p>${esc([ex.machine,ex.muscle_group].filter(Boolean).join(' · '))}</p>${pending?'':workSetComparison(result)}${sets.map((x,i)=>{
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
  const food=['energy','protein'].includes(m.key)
    ?(open?foodDay(store,week):points.filter(p=>p.mealPending||p.mealChoice).map(p=>foodDay(store,week,p.date)).join('')):'';
  return back()+title(metrics[m.key][0],extra)+food+(open?'':periodSelect(period))+(m.key==='water'?(open?waterJournal(store,week):m.points.filter(p=>p.needsReview).map(p=>waterJournal(store,week,p.date,false)).join('')):'')+
    (!open&&m.previous!=null?`<p>Média anterior · ${fmt(m.key,m.previous)} · ${range(m.previousBounds)}</p>`:'')+
    (m.key==='water'&&m.lastClosed?`<p>Último dia confirmado · ${fmtDate(m.lastClosed.date)} · ${fmt(m.key,m.lastClosed.value)}</p>`:'')+
    (last?`<p>Última leitura disponível · ${fmtDate(last.date)} · ${fmt(m.key,last.value)}${last.partial?' · parcial':''}</p>`:'')+
    `<div class="wkDays">${[...points].reverse().map(p=>`<div><b>${short(p.date)}</b><span>${p.ambiguous?'Leituras divergentes':p.value!=null?fmt(m.key,p.value):m.status==='ready'?'Sem registro no dia':empty(m.status,m.key)}</span><small>${esc(p.source?displaySource(p.source):'')}${p.partial&&p.value!=null?' · parcial':''}${p.updated?' · '+stamp(p.updated):''}</small></div>`).join('')}</div>`+
    (m.key==='water'?'<p>O Health e as fontes importadas nunca são somados automaticamente. Quando há sobreposição, escolha a fonte do total. A média de dias encerrados exclui divergências e registros parciais.</p>':'');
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
    `<p>${store.status.workouts==='ready'&&t.sessions.length?t.sessions.length+' sessões · '+num(t.sessions.length*7/week.bounds.days,1)+' por semana · '+t.days+'/'+week.bounds.days+' dias com treino':empty(store.status.workouts)}</p>`+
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
    const latest=t.all[0],last4=training(store,{start:shift(today,-28),end:shift(today,-1)});
    const fourBounds={start:shift(today,-28),end:shift(today,-1),days:28};
    const sleep=week.metrics.sleep;
    // Selection of a new emphasis requires comparable load, recovery and body evidence.
    // Report the available observations independently when any part is missing.
    const priorSleep=readingsForRecovery(store,fourBounds,today);
    const latestBody=(store.data.body||[])[0];
    const load=comparableLoad(store,fourBounds);
    const context4='<p>Sono · '+(priorSleep.count?num(priorSleep.value,1)+' h em '+priorSleep.count+' de 28 dias':empty(sleep.status))+'</p><p>Carga · '+(load?esc(load.exercise)+' · '+short(load.previous.date)+' e '+short(load.latest.date):'sem par de séries com execução comparável')+'</p><p>Composição · '+(latestBody?fmtDate(latestBody.measured_at)+' · '+esc(latestBody.device||latestBody.source||'Método não registrado'):empty(store.status.body))+'</p>';
    const weights=(store.data.body||[]).filter(r=>Number(r.weight_kg)>0&&r.measured_at&&r.measured_at.slice(0,10)<=today);
    const latestWeight=weights[0];
    const thisWeek=weights.filter(r=>r.measured_at.slice(0,10)>=week.bounds.start&&r.measured_at.slice(0,10)<=week.bounds.end);
    const bodyDays=new Set(thisWeek.map(r=>r.measured_at.slice(0,10))).size;
    const weightContext=thisWeek.length?num(thisWeek[0].weight_kg,1)+' kg · '+short(thisWeek[0].measured_at):empty(store.status.body);
    const sessions=(day.sessions.length?day.sessions:latest?[latest]:[]);
    const refs=dailyReferences(store,today);
    html='<div class="wkHeading">'+title('Hoje',fmtDate(today)+' · parcial')+'<button type="button" data-home-refresh aria-label="Atualizar a semana">Atualizar</button></div>'+
      syncNotice(store)+referenceEditor(store,today,refs)+todayCards(week,store,day,latestWeight,refs)+waterJournal(store,week,today,true,refs)+foodDay(store,week)+
      sessions.map(w=>workoutButton(w,store)).join('')+
      '<h2>Últimos 7 dias encerrados</h2><p>'+range(week.bounds)+'</p><div class="wkCards wkClosed">'+
      ['water','energy','protein'].map(k=>metricCard(week.metrics[k],store)).join('')+workoutsCard(t,store,week.bounds)+
      (store.status.body==='error'&&!thisWeek.length?'':button('consult',`<span>Último peso no período</span><strong>${weightContext}</strong><small>${bodyDays}/7 dias com dados</small>`,'','wkCard wkWeight'))+'</div>'+
      '<details data-disclosure="wk-observations"><summary>O que observar</summary><div class="wkInsights">'+observationList(week,t,store)+'</div></details>'+
      (store.status.exercises==='error'&&!t.groups.length?'':'<details data-disclosure="wk-training"><summary>Treino da semana</summary>'+groupList(t,store)+'</details>')+
      '<details data-disclosure="wk-four"><summary>Frequência e séries nas últimas 4 semanas</summary><p>'+range(fourBounds)+'</p>'+groupList(last4,store)+context4+'</details>'+
      (['total','active','sleep'].every(k=>store.status[k]==='error')?'':'<details data-disclosure="wk-recovery"><summary>Gasto e recuperação</summary><div class="wkCards">'+['total','active','sleep'].map(k=>metricCard(week.metrics[k],store)).join('')+'</div></details>')+
      button('consult','Visão para consulta ›','','wkLink')+'<button type="button" data-route="saude" class="wkLink">Exames e relatórios ›</button>'+button('legacy','Histórico e indicadores ›','','wkLink');
  }
  return `<section class="ltsHomeReference wkHome">${waterScope(location.search)!=='live'?'<p role="status" class="wkWaterStatus">Modo de teste de água · registros isolados do histórico real</p>':''}${html}</section>`;
}

