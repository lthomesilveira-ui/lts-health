import {polarTotalRows,diaryStatus} from './polar-readings.js';
import {dailyDecision,dailyFocus} from './progress-home.js';
import {dailyTasks,closingView} from './daily-review.js';
import {insightOfDay} from './insight-view.js';
import {bioNote} from './body-guidance.js';
import {dailyAmount,dailyReferences} from './personal-goals.js';
import {mealJournal,mealActionButton,snapMealButton,mealCorrectionDate} from './native-meal.js';
import {workingSetReader,workSetComparison,featuredWorkSet,trainingVerdict,recordedWeight,setFlags,setOrdinal,displayEquipment} from './training-working-sets.js';
import {waterUi} from './native-water.js';
import {manualWaterDay,waterScope} from './native-water-model.js';
import {displaySource} from './source-display.js';
import {labResultText} from './labs-layout-v2.js';
import {state,esc,fmtDate,fmtNum} from './core.js';
import {comparableLoad,dailyPoints,localDay,metrics,periods,readings,readingsForRecovery,shift,training} from './week-model.js';
import {trainingSessionSummary} from './training-session-summary.js';
import {sessionPlace,dropAction,canEditSession} from './session-edit.js';
import {hasReportedMeasurementIssue,isSetExtension,setStepLabel,formatReps} from './training-session.js';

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
const glyphs={
 energy:'M12.5 2.5C13 7 6 9.5 6 14a6.2 6.2 0 1 0 12.4 0c0-2.7-1.2-4.5-2.3-5.7-.1 1.6-.6 2.5-1.4 3.1.5-3.6-.6-6.8-2.2-8.9ZM10 19.9c-1.8-2.5.7-4.2 2.2-6 1.8 2.2 3.3 4.4 1.9 6',
 protein:'M9 4h6l3 5.3-3 5.2H9L6 9.3 9 4Zm6 10.5 3 5.2h3M9 14.5l-3 5.2H3M6 9.3H2m16 0h4',
 water:'M12 2.5c-2.1 3.4-6.8 8-6.8 12.1a6.8 6.8 0 1 0 13.6 0C18.8 10.5 14.1 5.9 12 2.5ZM8.6 14.7c.1 1.5 1 2.6 2.3 3',
 training:'M7 12h10M7 6v12M4 8v8M2 11v2m15-7v12m3-10v8m2-5v2',
 weight:'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM7 8q5-4 10 0m-5 4 2-4',
 arrow:'m9 6 6 6-6 6'
};
const icon=k=>`<svg class="dayIcon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyphs[k]}"/></svg>`;
function indicator(percent){
  const fill=Math.min(100,Math.max(0,percent??0));
  return `<i class="dayTrack" aria-hidden="true"><i style="width:${fill}%"></i></i>`;
}
function gapLabel(target,v,unit){
  const delta=Math.round((target-(v??0))*1000)/1000;
  const exact=Math.abs(delta),rounded=Math.round(exact);
  const measure=exact<1?'menos de 1':(rounded===exact?'':'~')+num(rounded);
  return delta===0?'Meta atingida':delta<0?(exact<1?'Menos de 1':'+'+num(exact))+' '+unit+' acima da meta':
    exact<1?'Falta menos de 1 '+unit:
    (rounded===1&&exact>=1?'Falta ':'Faltam ')+measure+' '+unit;
}

// Polar reports a daily total separately from activity and individual sessions.
// Use the normal source ranking/conflict rules within that feed only. Today's
// observations are marked partial simply because the day is still open.
export function energyBalance(store,week,refs={},date=week.today){
  const {today,metrics:{energy}}=week,closed=date<today;
  // The open point is partial by definition. For an earlier date use the
  // closed series, where "partial" still means that information is missing.
  const point=(closed?energy.points?.find(p=>p.date===date):energy.today)||{};
  const goal=refs.targets?.calories_kcal??null;
  const eaten=point.date===date&&!point.ambiguous&&point.value!=null?Math.round(point.value):null;
  const confirmed=eaten!=null&&energy.status==='ready'&&!energy.incomplete&&!point.mealPending&&
    !point.incomplete&&(!closed||!point.partial);
  const candidates=store.status.total==='ready'?polarTotalRows(store.data.total||[]).filter(row=>
    row.metric_date===date&&(!closed||row.report_closed===true&&!row.known_partial)):[];
  const polar=dailyPoints('total',{data:{total:candidates}},today).get(date);
  const spent=polar?.value>0&&(!closed||!polar.partial)?Math.round(polar.value):null;
  const balance=confirmed&&spent!=null?eaten-spent:null;
  // A device sync time is not the database import time. Only show the
  // timestamp belonging to the chosen source on this local day.
  const row=spent!=null&&candidates.find(r=>r.source_record_id===polar.id&&Number(r.value)===polar.value);
  const stamp=row?.flow_sync;
  const sync=typeof stamp==='string'&&/(Z|[+-]\d{2}:\d{2})$/.test(stamp)?new Date(stamp):null;
  const through=sync&&Number.isFinite(+sync)&&localDay(sync)===date?
    new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}).format(sync):'';
  return {eaten,goal,spent,balance,confirmed,through,partial:row?.known_partial===true,conflict:!!polar?.ambiguous};
}
const netValue=v=>v==null?'Pendente':(v>0?'+':v<0?'−':'')+num(Math.abs(v));
function closedEnergy(store,week,date,link){
  const {eaten,spent,balance,confirmed,conflict}=energyBalance(store,week,{},date);
  if(link&&eaten==null&&spent==null)return '';
  const cell=(key,label,value)=>{
    const empty=key==='intake'?'—':'Pendente';
    const amount=value==null?empty:key==='balance'?netValue(value):num(value);
    const marker=!link&&key==='intake'?' data-day-total="energy"':'';
    return '<span class="netMetric"><span>'+label+'</span><b'+marker+'><span data-net="'+key+'"'+
      (amount==='Pendente'?' class="waiting"':'')+'>'+amount+'</span>'+
      (value==null?'':' <small>kcal</small>')+'</b></span>';
  };
  const content='<span class="netDate"><span>Polar</span><b>'+short(date)+(link?' ›':'')+'</b></span>'+
    cell('intake','Comeu'+(eaten!=null&&!confirmed?' · parcial':''),eaten)+
    cell('spent','Gastou',spent)+cell('balance','Saldo',balance);
  const attrs='class="closedEnergy" data-net-date="'+date+'"';
  const row=link?'<button type="button" '+attrs+' data-diary-open="'+date+'" title="Abrir diário de '+fmtDate(date)+'">'+content+'</button>':
    '<div '+attrs+' role="group" aria-label="Energia em kcal de '+fmtDate(date)+'">'+content+'</div>';
  return row+(!link&&conflict?'<p role="status">Totais do Polar divergem. Confira a atividade antes de calcular o saldo.</p>':'');
}
function energyCard(store,week,refs,headline){
  const m=week.metrics.energy;
  const {eaten,spent,balance,confirmed,goal,conflict,through,partial}=energyBalance(store,week,refs);
  if(m.incomplete&&eaten==null&&spent==null)return '';

  const printed=v=>v==null?'—':num(v);
  const source=spent==null?'Polar · aguardando atividade':through?'Polar · parcial até '+through:partial?'Polar · estimativa parcial':'Gasto estimado pelo relógio Polar';
  const diagnostic=diaryStatus(state.polarConnection);
  const meaning=balance==null?'':'Saldo parcial · Comeu − gastou · '+(balance>0?'superávit':balance<0?'déficit':'equilíbrio');
  const missing=conflict?'Totais do Polar divergem':store.status.total==='error'?'Falha ao ler o Polar':
    store.status.total!=='ready'?'Consultando o Polar…':'Falta o gasto total do Polar';
  const secondPair=spent==null
    ?'<span class="netHelp"><span class="netStatus">'+missing+'</span>'+
      column('spent','Gastou','Pendente','span')+column('balance','Saldo','pendente','span')+'</span>'
    :column('spent','Gastou','~'+num(spent))+column('balance','Saldo',netValue(balance));
  const verdict=confirmed?(goal>0&&headline!=='energy'?gapLabel(goal,eaten,'kcal'):''):
    m.today.ambiguous||m.today.mealPending?'Confira o diário':m.incomplete?'Total parcial':'Sem registro';
  function column(key,label,n,tag='b'){
    return '<span class="dayKcalCell" data-kcal="'+key+'"><span>'+label+'</span><'+tag+
      ' data-net="'+key+'"'+(n.toLowerCase()==='pendente'?' class="waiting"':'')+'>'+n+'</'+tag+'>'+(/[0-9]/.test(n)?'<small class="energyUnit">kcal</small>':'')+'</span>';
  }
  const today=button('metric','<span class="dayKcalNote"><span>Energia'+previewTag(refs,'calories_kcal')+'</span><span>'+(conflict||store.status.total!=='ready'?missing:source)+'</span></span>'+
    '<span class="dayKcalRow" data-net-date="'+week.today+'">'+column('intake','Comeu',printed(eaten),'strong')+
    (goal!=null?column('goal','Meta',printed(goal)):'')+secondPair+'</span>'+
    (goal>0&&confirmed?indicator(100*eaten/goal):'')+
    '<span class="netActions">'+(spent==null?'<small>'+(verdict?'· ':'')+'Como sincronizar ›</small>':'')+
    (verdict?'<small class="wkGap">'+verdict+'</small>':'')+'</span>'+
    (meaning?'<small class="netMeaning">'+meaning+'</small>':spent==null&&diagnostic&&state.polarConnection.diary.status!=='ok'?'<small class="netMeaning">'+esc(diagnostic)+'</small>':''),'today-energy','wkCard dayEnergy');
  return '<div class="energyPair">'+today+closedEnergy(store,week,shift(week.today,-1),true)+'</div>';
}
function dailyValue(m,refs,point=m.today,headline){
  const unit=metrics[m.key][2],target=refs.targets?.[metrics[m.key][3]||'water_ml'];
  // Derive the balance before rounding its label or the displayed target.
  const missing=point.value==null,v=dailyAmount(m.key,point.value,target);
  if(point.ambiguous)return '<strong>'+(point.needsReview?'Conciliar':'Sem total confirmado')+'</strong>';
  if(m.incomplete||point.incomplete||point.mealPending){
    if(missing)return m.status==='loading'?'<strong>Buscando registro…</strong>':'';
    return '<strong>'+fmt(m.key,v)+'</strong>'+(m.key==='water'?'':'<small>Total parcial</small>');
  }
  if(m.key==='water'&&!(v>0))return '<strong class="dayReading pgBlank" data-empty-diary><b>—</b> <span>Sem registro</span></strong>'+indicator(null)+'<small class="wkGap pgBlank">'+(target>0?'Meta de '+num(target)+' mL':'Registrar água')+'</small>';
  // A diary placeholder is presentation only. A failed, partial or ambiguous read
  // has already returned above. Never inject this zero into points or means.
  const amount=missing?'0':num(v);
  const inactive=missing?' data-empty-diary aria-label="Sem registro de '+metrics[m.key][0].toLowerCase()+' hoje"':'';
  if(!(target>0))return '<strong class="dayReading"'+inactive+'><b>'+amount+'</b> <span>'+unit+'</span></strong>';
  // No entry is different from zero intake. The gap is relative to the diary only.
  const verdict=gapLabel(target,v,unit);
  const targetText=m.key==='protein'&&target>=1?num(target):fmtNum(target,0,1);
  // With no entry, the whole reference is still unfilled. Show it once.
  if(missing)return `<strong class="dayReading"${inactive}><b>${amount}</b> <span class="wkGap">de ${targetText} ${unit}</span></strong>`+indicator(null);
  const line=`<b>${amount}</b> <span>de ${targetText} ${unit}</span>`;
  return `<strong class="dayReading"${inactive}>${line}</strong>${indicator(100*v/target)}${headline===m.key?'':'<small class="wkGap">'+verdict+'</small>'}`;
}
function previewTag(refs,field){
  const source=refs?.sources?.[field];
  return source?.preview?`<em class="wkPreview" role="note" aria-label="${esc(source.origin)}"></em>`:'';
}
function metricCard(m,store,refs,headline){
  const total=m.points.length;
  if(m.status==='error'&&!m.count&&!refs)return '';
  const body=refs?dailyValue(m,refs,m.today,headline):`<strong>${m.value!=null?fmt(m.key,m.value):empty(m.status)}</strong><small>Média · ${m.count} de ${total} dias com dados${m.incomplete?' · parcial':''}</small>`;
  return body?button('metric',`<span class="dayLabel">${refs&&m.key==='protein'?icon('protein'):''}${m.key==='energy'?'<span aria-label="Calorias consumidas">Calorias</span>':metrics[m.key][0]}${previewTag(refs,metrics[m.key][3])}</span>${body}`,(refs?'today-':'')+m.key,'wkCard'):'';
}
function workoutsCard(t,store,bounds){
  const status=store.status.workouts,rows=t.sessions;
  if(status==='error'&&!rows.length)return '';
  return button('sessions',`<span>Treinos</span><strong>${rows.length?quantity(rows.length,'sessão','sessões'):empty(status)}</strong><small>${t.days} de ${bounds.days} dias com treino</small>`,'closed','wkCard');
}
function dailyActivity(store,day,weight){
  const workout=day.sessions[0],rows=day.sessions.length;
  const summary=workout?trainingSessionSummary(workout,store.data,store.status).counts:null;
  const value=workout?'<span class="dayPlace">'+esc(workout.location||workout.workout_type||'Treino')+'</span>'+(summary.primary!=null?' · '+quantity(summary.primary,'série','séries'):''):store.status.workouts==='ready'?'Registrar treino':empty(store.status.workouts);
  const action=workout?'data-week-pane="session" data-week-id="'+esc(workout.source_record_id)+'"':'data-entry="workout"';
  return `<section class="dayActivity">
    <div class="dayTraining">
      <button type="button" class="wkLink" data-current-training ${action}>
       ${icon('training')}<span>${workout?'<span>Treino de hoje</span>':''}<strong>${value}</strong></span>${workout?icon('arrow'):'<span class="dayRegister" aria-hidden="true">+</span>'}
      </button>
      ${workout?'<button class="dayRegister" data-entry="workout" aria-label="Registrar outro treino">+</button>':''}
    </div>
    ${rows>1?day.sessions.slice(1).map(w=>workoutButton(w,store)).join(''):''}
    <button class="dayWeight" type="button" data-current-weight ${weight?'data-route="evolucao"':'data-entry="body"'}>
      ${icon('weight')}<span>${weight?'<span>Peso de hoje</span><strong>'+fmtNum(weight.weight_kg,1,2)+' kg</strong>':'<strong>Registrar peso</strong>'}</span>
      ${weight?icon('arrow'):'<span class="dayRegister" aria-hidden="true">+</span>'}</button>
  </section>`;
}
function appVersion(){
  const build=globalThis.document?.querySelector?.('meta[name="lts-build"]')?.content;
  const version=build&&/^health-integrated-\d{8}(\.\d+)$/.exec(build)?.[1];
  return version?'<small class="dayVersion" data-app-version>Versão 2'+esc(version)+'</small>':'';
}
function daySelector(date,today){
  const current=date===today;
  return `<div class="diaryNav" role="group" aria-label="Navegar pelo diário">
    <button type="button" data-diary-step="-1" aria-label="Dia anterior" ${date==='0001-01-01'?'disabled':''}>${icon('arrow')}</button>
    <label><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>
      <time aria-live="polite" datetime="${date}">${fmtDate(date)}</time>
      <input type="date" required data-diary-date value="${date}" min="0001-01-01" max="${today}" aria-label="Escolher dia do diário"></label>
    <button type="button" data-diary-step="1" aria-label="Dia seguinte" ${current?'disabled':''}>${icon('arrow')}</button>
    <button type="button" data-diary-today ${current?'disabled':''}>Hoje</button>
  </div>`;
}
function pastDay(store,date,today,rangeWeek){
  const closedWeek=date>=rangeWeek.bounds.start?rangeWeek:readings(store,'7',shift(date,1));
  const week=readings(store,'7',date),day=training(store,{start:date,end:date,days:1});
  const cell=(label,key,value)=>{
    const metric=week.metrics[key];
    const p=metric?.today;
    const note=metric?.incomplete||p?.mealPending||p?.incomplete?'Parcial':label;
    return `<div><span>${label}</span><b data-day-total="${key}">${value??'—'}</b>${value==null?`<small>${p?.ambiguous?'Conciliar':empty(metric?.status||store.status.workouts)}</small>`:note!==label?'<small>Parcial</small>':''}</div>`;
  };
  const amount=k=>week.metrics[k].today.value;
  const workoutReady=store.status.workouts==='ready';
  const sessions=workoutReady?day.sessions:[];
  return `<div class="dayIntro"><header class="dayHeading"><div><h1>Diário</h1>${appVersion()}</div>${snapMealButton(store)}</header></div>
    ${daySelector(date,today)}${syncNotice(store)}
    <section class="pastDay" data-diary-view="${date}">
      ${closedEnergy(store,closedWeek,date,false)}
      <div class="dayFigures" aria-label="Totais do dia">
        ${cell('Proteína','protein',amount('protein')!=null?fmtNum(amount('protein'),0,1)+' g':null)}
        ${cell('Treinos','workouts',workoutReady?sessions.length:null)}
      </div>
      <div class="dayIntake wkToday">
        <div class="diaryActions">${mealActionButton(store)}<button type="button" data-entry="workout">+ Treino</button></div>
        ${waterJournal(store,week,date,true)}
      </div>
      ${sessions.map(w=>`<div class="diaryWorkout">${button('session',icon('training')+'<span>'+esc(w.workout_type||'Treino')+'<small>'+esc([w.reported_start_clock,w.location].filter(Boolean).join(' · ')||'Ver ficha')+'</small></span>',w.source_record_id)}${canEditSession(w)?`<button type="button" data-edit-session="${esc(w.source_record_id)}">Editar treino</button>`:''}</div>`).join('')}
      ${foodDay(store,week,date,true)}
    </section>`;
}
function currentHeading(today,store){
  return '<header class="dayHeading"><div><h1>Hoje</h1>'+appVersion()+'</div>'+snapMealButton(store)+'</header>';
}
function foodDay(store,week,date=week.today,separateAction=false){
  const point=key=>date===week.today?week.metrics[key].today:week.metrics[key].points.find(p=>p.date===date);
  return mealJournal(store,date,{energy:point('energy'),protein:point('protein')},date===week.today,separateAction,separateAction);
}
// Shared display, independent of the page's write transport. The history
// screen has its own store, so its buttons use the existing quick-water path.
function waterToday(m,refs){
  if(m.status==='error'&&!(m.today.value>0))return '<strong role="status">Total indisponível</strong>';
  if(!m.status)return '<strong>Buscando registro…</strong>';
  const reading=dailyValue(m,refs,m.today,m.today.date!==localDay()?'water':null)||'<strong>Sem total disponível</strong>';
  if((m.incomplete||m.today.incomplete)&&m.today.value!=null)return reading+'<small data-water-partial>Total parcial</small>';
  if(m.status!=='ready'||m.today.ambiguous||!(m.today.value>0)||m.today.date!==localDay())return reading;
  const remaining=Math.round(Number(refs.targets?.water_ml)-m.today.value);
  if(!(remaining>0))return reading;
  const bottles=Math.floor(remaining/700),rest=remaining%700;
  const amount=bottles?num(bottles)+(bottles===1?' garrafa':' garrafas')+(rest?' + '+num(rest)+' mL':''):'';
  return reading+'<small data-bottle-plan>'+(amount?amount+' até':'Até')+' o fim do dia</small>';
}
function waterReload(m){
  return m.status==='error'?'<button type="button" data-reload-water>Recarregar água</button>':'';
}
export function nutritionWaterCard(week,refs){
  const water=week.metrics.water;
  const action=(value,label)=>`<button type="button" data-card-water="${value}" disabled>${label}</button>`;
  return `<section class="nvWater" data-nutrition-water aria-label="Água de hoje">
    <div class="dayLabel">${icon('water')}Água de hoje${previewTag(refs,'water_ml')}</div>
    <div class="nvWaterSummary" aria-live="polite">${waterToday(water,refs)}</div>
    ${waterReload(water)}
    <div class="nvWaterButtons">${action(700,'+700 mL')}${action(250,'+250 mL')}${action(500,'+500 mL')}<button type="button" data-card-water="other" aria-haspopup="dialog" aria-controls="quickWaterPanel">Outro</button></div>
    ${water.today.ambiguous?'<button type="button" data-card-water="journal">Conferir registros de água</button>':''}
  </section>`;
}
function waterJournal(store,week,date=week.today,allowAdd=true,refs=dailyReferences(store,week.today)){
  const m=week.metrics.water,point=date===week.today?m.today:m.points.find(p=>p.date===date)||{},ui=waterUi();
  const ready=store.status.waterEntries==='ready';
  const manual=manualWaterDay(ready?store.data.waterEntries:[],date);
  const disabled=ui.busy||ui.pending||!ready?'disabled':'';
  const label=date===week.today?waterToday(m,refs):
    '<strong>'+(point.ambiguous?'Conciliar':point.value!=null?fmt('water',point.value):empty(m.status))+'</strong>';
  const dayInput=(key,label)=>`<label class="wkWaterDate">${label}<input type="date" required data-water-day data-water-draft="day-${esc(key)}" max="${localDay()}" value="${esc(date)}" aria-label="${label} de água"></label>`;
  const detail=`<details data-disclosure="native-water-${esc(date)}"><summary aria-label="Outro volume, editar registros e fontes de água"><span>Registros e fontes</span><b aria-hidden="true">${manual.drinks.length?"Editar":"Outro"}</b></summary>
    ${allowAdd?`<div class="wkWaterEdit wkWaterDated">${dayInput("new-"+date,"Data do registro")}<input type="number" min="1" max="100000" step="1" inputmode="numeric" autocomplete="off" enterkeyhint="done" placeholder="Ex. 700" aria-label="Outro volume em mL" data-water-draft="new-${esc(date)}"><span aria-hidden="true">mL</span><button data-water-action="custom" ${disabled}>Registrar</button></div>`:''}
    <b>Registros de água${manual.drinks.length?' · '+manual.drinks.length:''}</b>
    ${m.incomplete?'<p>Leitura parcial. Ainda falta conferir uma das fontes de água.</p>':''}
    ${point.source?`<p>Fonte: ${esc(displaySource(point.source))}</p>`:''}${point.needsReview?'<p>Use só o Health se todos os volumes do dia estiverem registrados nele.</p>':''}
    ${manual.drinks.map(r=>`<div class="wkDrink"><span>${num(r.volume_ml)} mL${r.created_at?" · lançado em "+stamp(r.created_at):""}</span><div class="wkWaterEdit wkWaterDated">${dayInput(r.entry_id,"Data do consumo")}<input type="number" min="1" max="100000" step="1" inputmode="numeric" aria-label="Corrigir volume em mL" data-water-draft="${esc(r.entry_id)}" value="${r.volume_ml}"><button data-water-action="correct" data-water-id="${esc(r.entry_id)}" ${disabled}>Salvar</button><button data-water-action="undo" data-water-id="${esc(r.entry_id)}" ${disabled}>Desfazer</button></div></div>`).join('')||(!ready?'<p>'+empty(store.status.waterEntries)+'</p>':'<p>Nenhum lançamento no Health.</p>')}
    ${manual.drinks.length?`<p>Total dos lançamentos Health: ${num(manual.total)} mL</p>`:''}
    ${point.overlap&&manual.drinks.length&&!point.needsReview?`<p>Fonte selecionada: ${manual.decision==='use_manual'?'Health':'Importada'}</p><button data-water-action="use_manual" data-water-date="${esc(date)}" ${disabled}>Só Health</button> <button data-water-action="use_imported" data-water-date="${esc(date)}" ${disabled}>Só importado</button>`:''}
    </details>`;
  return `<article class="wkWater" data-water-journal="${esc(date)}"><div class="wkWaterHead"><button type="button" data-week-pane="metric" data-week-id="water" title="Detalhes da água"><span class="dayLabel">${icon('water')}Água${date===week.today?previewTag(refs,'water_ml'):' · '+short(date)}</span>${label}${date!==week.today&&m.incomplete&&point.value!=null?'<small data-water-partial>Total parcial</small>':''}</button></div>
    ${waterReload(m)}
    ${allowAdd?`<div class="wkWaterActions wkWaterPresets"><button data-water-action="add" data-water-value="700" aria-label="Registrar uma garrafa de 700 mL" ${disabled}>+700<span> mL</span></button><button data-water-action="add" data-water-value="250" ${disabled}>+250<span> mL</span></button><button data-water-action="add" data-water-value="500" ${disabled}>+500<span> mL</span></button></div>`:''}
    ${point.needsReview?`<p class="wkWaterStatus">Há água no Health e em outra fonte. Escolha qual total usar.</p><div class="wkWaterActions"><button data-water-action="use_manual" data-water-date="${esc(date)}" ${disabled}>Só Health · ${num(manual.total)} mL</button><button data-water-action="use_imported" data-water-date="${esc(date)}" ${disabled}>${point.imported?.value!=null?'Só importado · '+num(point.imported.value)+' mL':'Manter importação separada'}</button></div>`:''}
    ${allowAdd&&manual.drinks.length?`<button class="wkUndo" data-water-action="undo" data-water-id="${esc(manual.drinks[0].entry_id)}" ${disabled}>Desfazer último</button>`:''}
    ${ui.notice?`<small role="status">${esc(ui.notice)}</small>`:''}${ui.pending&&!ui.busy?`<button data-water-action="retry">Tentar novamente</button>`:''}
    ${detail}</article>`;
}
function workoutButton(w,store){
  const sum=trainingSessionSummary(w,store.data,store.status),c=sum.counts;
  return button('session',`<b>${short(w.workout_date)} · ${esc(w.location||w.workout_type||'Treino')}</b><span>${c.exercises!=null?quantity(c.exercises,'exercício','exercícios'):''}${c.primary!=null?' · '+quantity(c.primary,'série','séries'):''}${c.extensions?' · '+(sum.acceptedSets.filter(x=>x.phase==='rest_pause').length===c.extensions?c.extensions+' rest-pause':quantity(c.extensions,'extensão','extensões')):''} ›</span>`,w.source_record_id,'wkLink');
}
function groupList(t,store){
  if(!t.groups.length)return `<p>${empty(store.status.exercises)}</p>`;
  return t.groups.map(g=>`<details data-disclosure="wk-group-${esc(g.kind+' '+g.label)}"><summary><b>${esc(g.label)}</b> · ${quantity(g.sessions.size,'sessão','sessões')}${store.status.sets==='ready'?' · '+quantity(g.primary,'série','séries'):''}</summary><p>${esc(g.kind)} · ${[...g.exercises].map(esc).join(', ')}</p>${store.status.sets==='ready'?`<small>${quantity(g.working,'série de trabalho identificada','séries de trabalho identificadas')} · ${g.unknown} sem fase registrada</small>`:''}</details>`).join('');
}
function observationList(week,t,store){
  const list=[],p=comparableLoad(store,week.bounds);
  if(p)list.push(`<b>${esc(p.exercise)} · carga registrada</b><p>${num(p.latest.value,1)} ${esc(p.unit)} × ${p.reps} em ${short(p.latest.date)}, ante ${num(p.previous.value,1)} × ${p.reps} em ${short(p.previous.date)}. Na próxima ficha, mantenha a referência da máquina e registre a execução.</p>${button('session','Ficha atual',p.latest.workoutId)} ${button('session','Ficha anterior',p.previous.workoutId)}`);
  const workload=t.groups.find(g=>g.unknown>0);
  if(workload)list.push(`<b>${esc(workload.label)} · esforço registrado</b><p>De ${range(week.bounds)}, ${workload.unknown} de ${workload.primary} séries ficaram sem fase. No próximo treino, marque as séries de trabalho para acompanhar o volume do grupo.</p>`);
  for(const k of ['protein','energy']){
    const m=week.metrics[k];if(m.previous==null||Math.abs(m.value-m.previous)<(k==='protein'?5:100))continue;
    list.push(`<b>${metrics[k][0]} · ${m.value>m.previous?'aumento':'redução'} no consumo</b><p>Média diária · ${fmt(k,m.value)} de ${range(week.bounds)}.<br>Semana anterior · ${fmt(k,m.previous)} por dia de ${range(m.previousBounds)}.<br>${m.count} dias comparáveis em cada semana.</p>${button('metric','Ver dias',k)}`);
  }
  if(!list.length)return '';
  return '<details data-disclosure="wk-observations"><summary>O que observar</summary><div class="wkInsights">'+
    list.slice(0,3).map(x=>'<article>'+x+'</article>').join('')+'</div></details>';
}

// The reading model only supplies a prior mean for aligned days, same
// source and sufficient coverage. Report the change at display precision.
export function recoveryInsight(week){
  const lines=[];
  for(const key of ['sleep','total','active']){
    const m=week.metrics[key];
    if(m.status!=='ready'||m.previous==null||m.value==null)continue;
    const scale=key==='sleep'?60:1;
    const delta=Math.round(m.value*scale)-Math.round(m.previous*scale);
    if(!delta)continue;
    const direction=delta>0?'a mais':'a menos';
    const change=key==='sleep'?num(Math.abs(delta))+' min':fmt(key,Math.abs(delta));
    const summary=metrics[key][0]+' · '+change+' '+direction+' por dia';
    const average=value=>key==='sleep'?Math.floor(Math.round(value*60)/60)+' h '+Math.round(value*60)%60+' min':fmt(key,value);
    const detail=average(m.value)+' em '+range(week.bounds)+', ante '+average(m.previous)+' em '+
      range(m.previousBounds)+' · '+m.count+' de '+week.bounds.days+' dias em cada período';
    lines.push(button('metric','<b>'+summary+'</b><small>'+detail+'</small>',key,'wkChange'));
  }
  if(!lines.length)return '';
  return '<section class="wkRecovery" data-recovery-insight><h2>Gasto e recuperação</h2>'+lines.join('')+'</section>';
}
function sessionView(w,store){
  if(!w)return back()+title('Ficha de treino','Sem registro no período');
  const s=trainingSessionSummary(w,store.data,store.status),c=s.counts;
  const extensions=s.acceptedSets.filter(isSetExtension),rp=extensions.filter(x=>x.phase==='rest_pause').length,drop=extensions.length-rp;
  const count=[c.exercises!=null?quantity(c.exercises,'exercício','exercícios'):'',c.primary!=null?quantity(c.primary,'série','séries'):'',rp?quantity(rp,'continuação após pausa','continuações após pausa'):'',drop?quantity(drop,'redução de carga','reduções de carga'):''].filter(Boolean).join(' · ');
  let html=back()+title('Exercícios e séries',fmtDate(w.workout_date)+' · '+(w.workout_type||'Treino'))+sessionPlace(w)+'<p class="wkLead">'+esc(count)+'</p>';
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
  if(!pending&&!store.historyFailed)html+=trainingVerdict(rows,w.workout_date);
  const featured=featuredWorkSet(rows);
  let featuredHTML='';
  // The sheet contains copies sorted by set number. Match a comparison to its
  // unique original row by identity, not by position or the highest load.
  const exercises=rows.map(({ex,result},index)=>{
    const sets=s.acceptedSets.filter(x=>x.exercise_source_record_id===ex.source_record_id);
    const id=result.current?.set?.source_record_id;
    const pos=id?sets.findIndex(x=>x.source_record_id===id):-1;
    const step=pos<0?'':setOrdinal(setStepLabel(sets,pos));
    const groupNotice=result.reason==='Máquina não informada.'&&!store.historyFailed;
    const comparison=pending?'':workSetComparison(result,{tableStep:step,summarizeEquipment:groupNotice});
    const highlighted=featured?.ex===ex&&result.previous&&index>0;
    if(highlighted)featuredHTML=`<aside class="wkWorkingOverview" data-featured-index="${index}"><b>${esc(ex.exercise)}</b>${comparison}</aside>`;
    return `<article class="wkExercise"${groupNotice?' data-missing-equipment':''}><h2>${esc(ex.exercise)}</h2><p>${esc([displayEquipment(ex.machine),ex.muscle_group].filter(Boolean).join(' · '))}</p>${highlighted?'':comparison}${sets.map((x,i)=>{
      const reps=formatReps(x.reps_raw??x.reps_numeric),flags=setFlags(x);
      const edit=dropAction(w,x,recordedWeight(x),reps);
      if(edit)return `<div class="wkSet sessionDropRow">${edit}${flags.length?`<small>${flags.map(esc).join(' · ')}</small>`:''}</div>`;
      const unit=/^\d+(?:,\d+)?$/.test(reps)?(reps==='1'?' repetição':' repetições'):'';
      return `<div class="wkSet"${i===pos?' data-work-set-current':''}><b>${esc(setOrdinal(setStepLabel(sets,i)))}</b><span>${esc(recordedWeight(x)||'Carga não registrada')}${reps!=null?' × '+esc(reps)+unit:''}</span><small>${flags.map(esc).join(' · ')}</small></div>`;
    }).join('')}${ex.source_text||sets.some(x=>x.source_text)?`<details><summary>Ver relato do exercício</summary><p>${esc(ex.source_text||sets.map(x=>x.source_text).filter(Boolean).join(' · '))}</p></details>`:''}</article>`;
  });
  html+=featuredHTML+exercises.join('');
  if(w.calories_kcal!=null||w.heart_rate_avg!=null||disputed)html+=`<details><summary>Medidas da sessão</summary><p>${w.calories_kcal!=null?'Gasto da sessão · '+num(w.calories_kcal)+' kcal':''}</p><p>${w.heart_rate_avg!=null?'Frequência cardíaca média · '+num(w.heart_rate_avg)+' bpm':''} ${disputed?'· possível erro de medição':''}</p></details>`;
  return html+button('legacyWorkout','Abrir ficha completa',w.source_record_id);
}
function metricDetail(m,store,period,open,week){
  const points=open?[m.today]:m.points;
  const refs=open&&m.key==='protein'?dailyReferences(store,localDay()):null;
  const target=refs?.targets?.protein_g;
  const extra=open?'Hoje, parcial'+(target>0?' · '+fmtNum(target,0)+' g por dia · '+refs.sources.protein_g.origin:''):range(week.bounds);
  const last=m.latest;
  const food=['energy','protein'].includes(m.key)
    ?(open?foodDay(store,week):points.filter(p=>p.mealPending||p.mealChoice||p.date===mealCorrectionDate()).map(p=>foodDay(store,week,p.date)).join('')):'';
  let help='';
  if(open&&m.key==='energy'){
    const net=energyBalance(store,week,dailyReferences(store,week.today));
    const issue=state.polarConnection?.diary?.status!=='ok'&&diaryStatus(state.polarConnection);
    const reason=net.spent==null?(net.conflict?'Há totais diferentes no Polar. Confira o dia antes de comparar.':
      'Saldo pendente. '+(issue?esc(issue):'O gasto diário ainda não está disponível.')):
      !net.confirmed?'O gasto do Polar já chegou. Confira o diário de refeições para calcular o saldo.':
      'Saldo parcial. Do que você comeu hoje, descontamos o gasto total informado pelo Polar'+(net.through?' até '+net.through:'')+'.';
    const sync=net.spent==null?'<p>Abra o app Polar Flow e sincronize o relógio. Em Atividade, confira se já aparece o gasto de hoje.</p>'+
      '<p>O Health tenta consultar o Polar a cada 30 minutos. Sem um gasto diário válido, o saldo continua pendente.</p>':'';
    help='<section class="netSteps"><h2>Saldo de hoje</h2><p>'+reason+'</p>'+sync+
      '<p>Usamos o gasto total do Polar, que inclui o basal e a atividade. Passos e treinos não são somados à parte. A meta de alimentação não muda.</p>'+
      '<button type="button" data-route="dados">Ver leituras do Polar ›</button></section>';
  }
  return back()+title(metrics[m.key][0],extra)+help+food+(open?'':periodSelect(period))+(m.key==='water'?(open?waterJournal(store,week):m.points.filter(p=>p.needsReview).map(p=>waterJournal(store,week,p.date,false)).join('')):'')+
    (m.key==='water'&&!open?waterReload(m):'')+
    (!open&&m.previous!=null?`<p>Média anterior · ${fmt(m.key,m.previous)} · ${range(m.previousBounds)}</p>`:'')+
    (m.key==='water'&&m.lastClosed?`<p>Último dia confirmado · ${fmtDate(m.lastClosed.date)} · ${fmt(m.key,m.lastClosed.value)}</p>`:'')+
    (last?`<p>Última leitura disponível · ${fmtDate(last.date)} · ${fmt(m.key,last.value)}${last.partial?' · parcial':''}</p>`:'')+
    `<div class="wkDays">${[...points].reverse().map(p=>`<div><b>${short(p.date)}</b><span>${p.ambiguous?'Leituras divergentes':p.value!=null?fmt(m.key,p.value):m.status==='ready'?'Sem registro no dia':empty(m.status,m.key)}</span><small>${esc(p.source?displaySource(p.source):'')}${p.partial&&p.value!=null?' · parcial':''}${p.updated?' · '+stamp(p.updated):''}</small>${!open&&['energy','protein','water'].includes(m.key)?`<button type="button" class="openDiaryDay" data-diary-open="${p.date}">Abrir e editar</button>`:''}</div>`).join('')}</div>`+
    (m.key==='water'?'<p>O Health e as fontes importadas nunca são somados automaticamente. Quando há sobreposição, escolha a fonte do total. A média de dias encerrados exclui divergências e registros parciais.</p>':'');
}
function consultation(store,week,t){
  const rows=store.data.body||[],latest=rows[0],b=latest&&rows.filter(x=>x.measured_at===latest.measured_at).length===1?latest:null,prev=b?.device&&rows.find(x=>x.measured_at<b.measured_at&&x.device===b.device&&x.source===b.source);
  const comparable=prev&&b.conditions&&typeof b.conditions==='object'&&Object.keys(b.conditions).length&&prev.conditions&&JSON.stringify(b.conditions)===JSON.stringify(prev.conditions);
  const labs=store.data.labs||[],date=labs[0]?.collection_date;
  return title('Visão para consulta',range(week.bounds))+'<h2>Última bioimpedância</h2>'+
    (b?`<p>${fmtDate(b.measured_at)} · ${esc(b.device||b.source||'Método não registrado')}</p>`+
    [['Peso','weight_kg'],['Massa muscular esquelética','skeletal_muscle_mass_kg'],['Massa de gordura','fat_mass_kg'],['Gordura corporal','body_fat_pct']].map(([name,k])=>`<div class="wkLine"><b>${name}</b><span>${b[k]!=null?num(b[k],1)+(k==='body_fat_pct'?'%':' kg'):'Sem registro'}${comparable&&prev[k]!=null?' · anterior '+num(prev[k],1)+(k==='body_fat_pct'?'%':' kg'):''}</span></div>`).join('')+
    (prev?`<p>Exame anterior no mesmo equipamento em ${fmtDate(prev.measured_at)}. ${comparable?'Mesmas condições registradas.':'Horário, hidratação e preparo equivalentes não foram confirmados.'}</p>${bioNote}`:''):'<p>'+(latest?'Mais de uma avaliação na última data. Consulte as fichas de composição.':empty(store.status.body))+'</p>')+
    '<h2>Médias do período</h2>'+['energy','protein','water','total','active','sleep'].map(k=>{const m=week.metrics[k];return `<div class="wkLine"><b>${metrics[k][0]}</b><span>${m.value!=null?fmt(k,m.value):empty(m.status,k)} · ${m.status==='ready'||m.count?m.count+' de '+week.bounds.days+' dias':'Cobertura pendente'}</span></div>`;}).join('')+
    `<p>${store.status.workouts==='ready'&&t.sessions.length?quantity(t.sessions.length,'sessão','sessões')+' · '+num(t.sessions.length*7/week.bounds.days,1)+' por semana · '+t.days+' de '+week.bounds.days+' dias com treino':empty(store.status.workouts)}</p>`+
    '<h2>Exames e referências do laudo</h2>'+(date?`<p>Coleta de ${fmtDate(date)} · ${esc(labs[0].laboratory||'')}</p>`+labs.filter(x=>x.collection_date===date).map(x=>`<div class="wkLine"><b>${esc(x.biomarker)}</b><span>${esc(labResultText(x))}<small>Referência · ${esc(x.reference_range||'não informada no laudo')}</small></span></div>`).join(''):'<p>'+empty(store.status.labs)+'</p>')+
    '<button data-route="saude">Histórico de exames ›</button>';
}
function dayNotes(store,week,refs){
  const readings=['energy','protein','water'].map(key=>{
    const m=week.metrics[key],point=m.today;
    const source=point.source?displaySource(point.source):empty(m.status);
    const note=point.mealMerged?'No mesmo tipo de refeição, vale o registro do LTS.':'';
    const target=refs.sources?.[metrics[key][3]||'water_ml']?.origin;
    return '<p><b>'+esc(metrics[key][0])+'</b> · '+esc(source)+(point.updated?' · '+stamp(point.updated):'')+(target?'<br>'+esc(target):'')+(note&&key==='energy'?'<br>'+note:'')+'</p>';
  });
  return readings.join('')+'<p>A meta de ingestão já considera o gasto médio e não aumenta com o treino. O saldo é o que você comeu menos o gasto total informado pelo Polar. Só aparece com os dois valores.</p>'+'<p>Hoje o saldo é parcial. Para os dias anteriores, aguardamos um gasto diário fechado. Um campo vazio não significa consumo zero.</p>';
}
export function renderWeek(){
  const store=state.week?.owner===state.session?.user?.id&&state.week||{data:{},status:{},readAt:{}};
  const pane=state.ui.weekPane||{},period=state.ui.weekPeriod||'7',today=localDay();
  const selected=pane.kind==='metric'||pane.kind==='sessions'||pane.kind==='consult'?period:'7';
  const week=readings(store,selected,today),t=training(store,week.bounds),dayBounds={start:today,end:today,days:1},day=training(store,dayBounds);
  let html='';
  if(!pane.kind&&state.ui.diaryDay&&state.ui.diaryDay<today){
    html=pastDay(store,state.ui.diaryDay,today,week);
  }else if(pane.kind==='group'){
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
    // Selection of a new emphasis requires comparable load, recovery and body evidence.
    // Report the available observations independently when any part is missing.
    const priorSleep=readingsForRecovery(store,fourBounds,today);
    const latestBody=(store.data.body||[])[0];
    const load=comparableLoad(store,fourBounds);
    const context4=(priorSleep.count?'<p>Sono médio · '+num(priorSleep.value,1)+' h em '+priorSleep.count+' de 28 dias</p>':'')+
      (load?'<p>Carga · '+esc(load.exercise)+' · '+short(load.previous.date)+' e '+short(load.latest.date)+'</p>':'')+
      (latestBody?'<p>Composição · '+fmtDate(latestBody.measured_at)+' · '+esc(displaySource(latestBody.device||latestBody.source||'Método não registrado'))+'</p>':'');
    const weights=(store.data.body||[]).filter(r=>Number(r.weight_kg)>0&&r.measured_at&&r.measured_at.slice(0,10)<=today);
    const weightToday=weights.find(r=>r.measured_at.slice(0,10)===today);
    const thisWeek=weights.filter(r=>r.measured_at.slice(0,10)>=week.bounds.start&&r.measured_at.slice(0,10)<=week.bounds.end);
    const bodyDays=new Set(thisWeek.map(r=>r.measured_at.slice(0,10))).size;
    const weightContext=thisWeek.length?num(thisWeek[0].weight_kg,1)+' kg · '+short(thisWeek[0].measured_at):empty(store.status.body);
    const refs=dailyReferences(store,today);
    const decision=dailyDecision(store,week,refs);
    const about=dayNotes(store,week,refs);
    const tasks=dailyTasks(store,week,refs,weights);
    const previous=latest&&latest.workout_date!==today?button('session','Última ficha ›',latest.source_record_id,'dayLastSession wkLink'):'';
    html='<div class="dayIntro">'+currentHeading(today,store)+'</div>'+daySelector(today,today)+dailyFocus(decision)+syncNotice(store)+
      '<section class="dayIntake wkToday">'+energyCard(store,week,refs,decision.key)+metricCard(week.metrics.protein,store,refs,decision.key)+
      mealActionButton(store)+waterJournal(store,week,today,true,refs)+'</section>'+
      dailyActivity(store,day,weightToday)+closingView(week,refs)+tasks.note+foodDay(store,week,today,true)+
      '<div class="dayWeek"><details data-disclosure="day-week"><summary><h2>Explorar histórico</h2></summary><h3>Últimos 7 dias encerrados</h3><span data-week-range>'+range(week.bounds)+'</span><div class="wkCards wkClosed">'+
      ['water','energy','protein'].map(k=>metricCard(week.metrics[k],store)).join('')+workoutsCard(t,store,week.bounds)+
      (store.status.body==='error'&&!thisWeek.length?'':button('consult',`<span>Último peso no período</span><strong>${weightContext}</strong><small>${bodyDays} de 7 dias com dados</small>`,'','wkCard wkWeight'))+'</div>'+
      previous+observationList(week,t,store)+
      (t.groups.length?'<details data-disclosure="wk-training"><summary>Treino da semana <small data-training-dates>'+range(week.bounds)+'</small></summary>'+groupList(t,store)+'</details>':'')+
      (last4.groups.length?'<details data-disclosure="wk-four"><summary>Frequência e séries nas últimas 4 semanas</summary><p>'+range(fourBounds)+'</p>'+groupList(last4,store)+context4+'</details>':'')+
      recoveryInsight(week)+insightOfDay(store,today)+'</details>'+button('legacy','Comparar ›')+'</div>'+
      '<div class="daySettings">'+tasks.picker+
      '<details data-disclosure="day-about" data-reading-about><summary>Sobre estes dados</summary>'+about+'</details></div>';
  }
  return `<section class="ltsHomeReference wkHome">${waterScope(location.search)!=='live'?'<p role="status" class="wkWaterStatus">Modo de teste de água · registros isolados do histórico real</p>':''}${html}</section>`;
}

