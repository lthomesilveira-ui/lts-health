import {state,fixtureMode,esc,fmtDate,fmtNum} from './core.js';
import {readings,localDay,shift} from './week-model.js';
import {dailyReferences} from './personal-goals.js';
import {waterScope,waterVolume} from './native-water-model.js';
import {waterAction,waterDay,waterUi,clearWaterReceipt} from './native-water.js';


let hooks,bar,panel,notice,owner,shortcut,invite,queuedWorkout,expiry,editRequested;
let observedTotal,visibility;
let message='',notificationHint='',lockUntil=0,hourCheck='';
const who=()=>state.session?.user?.id;
const onPage=()=>state.route==='hoje'||state.route==='nutricao';
const week=()=>state.week?.owner===who()?state.week:null;
const currentStore=()=>state.route==='nutricao'?{data:state.data,status:state.domainStatus}:week();
const ready=()=>currentStore()?.status?.waterEntries==='ready';
const ml=v=>fmtNum(v,0,1)+' mL';
const short=d=>fmtDate(d).slice(0,5);
const percent=(v,g)=>g>0&&v!=null?Math.max(0,Math.min(100,v/g*100)):0;
const clock=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'});

export function canAddQuickWater(){
  if(fixtureMode||!who()||!ready()||performance.now()<lockUntil)return false;
  const ui=waterUi();
  return !ui.pending&&!ui.busy;
}

// These checkpoints describe the user's daily target. They never change
// a target or write an observation, including when a source is missing.
export function waterPace(goal,value,hour,partial=false){
  const steps=goal>0?[12,16,20,24].map((h,i)=>({h,target:goal*(i+1)/4})):[];
  const due=steps.filter(s=>s.h<=hour).at(-1);
  const next=steps.find(s=>s.h>hour);
  const phase=!goal?'unset':partial?'partial':value==null?'missing':value>=goal?'done':
    !due?'early':value>=due.target?'on':'behind';
  return {steps,due,next,phase};
}

// The compact control always describes the diary. Projected volumes and
// times are separate, explicitly labelled in the detail sheet only.
export function waterStatus(water){
  const point=water.today;
  if(water.status==='error'&&!(point.value>0))return 'Indisponível';
  if(point.ambiguous)return 'Conciliar';
  if(water.status==='loading')return 'Atualizando';
  if(water.incomplete||point.incomplete)return point.value>0?'Total parcial':'Sem total';
  return point.value>0?ml(point.value):'Sem registro';
}

// Restrict the historical nutrition feed to the same eight dates as the
// live diary. Use its existing conflict resolver and never sum two sources.
function model(){
  const today=waterDay(),start=shift(today,-7);
  const {data,status}=currentStore()||{data:{},status:{}};
  const historic=state.route==='nutricao';
  const recent=(rows,key)=>(rows||[]).filter(r=>r[key]>=start&&r[key]<=today);
  const daily={
    water:recent(historic?data.sourceMetrics:data.water,'metric_date'),
    waterEntries:recent(data.waterEntries,'entry_date'),
    nutrition:recent(historic?data.weekNutrition||data.nutrition:data.nutrition,'nutrition_date')
  };
  const freshness={water:(historic?status.sourceMetrics:status.water)||'loading',
    waterEntries:status.waterEntries||'loading',nutrition:status.nutrition||'loading'};
  const water=readings({data:daily,status:freshness},'7',today).metrics.water;
  const refs=dailyReferences({data,status},today);
  const personal=refs.personal;
  const amount=Number(refs.targets?.water_ml);
  const goal=amount>0&&Number.isFinite(amount)?amount:null;
  const body=status.body==='ready'?(data.body||[]).filter(r=>Number(r.weight_kg)>0&&r.measured_at&&r.measured_at.slice(0,10)<=today)
    .sort((a,b)=>b.measured_at.localeCompare(a.measured_at))[0]:null;
  const hour=Number(clock.format(new Date()));
  const point=water.today,partial=water.incomplete||point.ambiguous||point.incomplete;
  const value=point.value>0?point.value:null;
  const pace=waterPace(goal,value,hour,partial);
  const statusText=waterStatus(water);
  const days=water.points.map(p=>{
    const date=p.date;
    const kind=p.ambiguous?'review':water.incomplete||p.partial?'partial':p.value==null?'none':'logged';
    const label=p.ambiguous?'Conciliar':p.value!=null?ml(p.value)+(kind==='partial'?' · parcial':''):
      kind==='partial'?'Sem total confirmado':'Sem registro';
    return {date,kind,label};
  });
  return {water,today,goal,personal,body,hour,pace,days,value,statusText,refs,point};
}

function bottle(m){
  const level=25-18*percent(m.value,m.goal)/100;
  return `<svg width="20" height="28" viewBox="0 0 20 28" aria-hidden="true">
    <defs><clipPath id="qwSilhouette"><path d="M7 5h6v2l3 3v13q0 2-2 2H6q-2 0-2-2V10l3-3Z"/></clipPath></defs>
    <rect clip-path="url(#qwSilhouette)" x="4" y="${level}" width="12" height="${25-level}" fill="currentColor" opacity=".65"/>
    <path d="M7 2h6M7 5h6v2l3 3v13q0 2-2 2H6q-2 0-2-2V10l3-3Z" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.7"/>
  </svg>`;
}
function compact(m){
  const disabled=canAddQuickWater()?'':'disabled';
  const when=m.today===localDay()?'hoje':short(m.today);
  return `<button type="button" data-quick-add="700" aria-label="Registrar uma garrafa de 700 mL de água em ${esc(when)}" ${disabled}>${bottle(m)}<span class="qwName">${m.today===localDay()?'Água':esc(when)}</span>+700 mL</button>
    <button type="button" data-quick-open aria-haspopup="dialog" aria-controls="quickWaterPanel"
      aria-label="Água de ${esc(when)} · ${esc(m.statusText)}. Outro volume e detalhes">
      <span data-water-status>${esc(m.statusText)}</span>
      <span class="qwDots" aria-hidden="true"><b>Outro ›</b>${m.days.map(d=>`<i data-day-kind="${d.kind}"></i>`).join('')}</span>
    </button>`;
}

// Keep the editor outside the refreshed summaries. A late import or clock
// update must not recreate the input, clear its contents or dismiss iOS input.
function renderPanel(m){
  const {goal,value,point,personal,body,pace,water,days}=m;
  const total=water.status==='error'&&value==null?'Indisponível':point.ambiguous?'Conciliar fontes':value!=null?ml(value):
    water.status==='loading'?'Atualizando':water.incomplete?'Total indisponível':'Sem registro';
  const origin=m.refs.sources?.water_ml?.origin;
  const ratio=body?' ≈ '+fmtNum(goal/Number(body.weight_kg),0)+' mL/kg para '+fmtNum(body.weight_kg,1,2)+' kg':'';
  const hydration=goal?`<p class="qwGoal">${fmtNum(goal/1000,1,3)} L${ratio}</p>
    <p>${esc(origin)}${body?' · peso de '+fmtDate(body.measured_at):''}</p>`:
    '<p>Sem meta disponível para calcular o ritmo.</p>';
  // Do not turn a missing, partial or conflicting reading into a suggestion.
  const next=value>0&&!water.incomplete&&!point.incomplete&&!point.ambiguous&&water.status==='ready'
    ?pace.steps.find(step=>step.h>m.hour&&step.target>value):null;
  const hint=next?'<p data-water-next>'+(next.h===24?'Até o fim do dia':'Até '+next.h+'h')+' · mais '+ml(Math.ceil(next.target-value))+'</p>':'';
  const track=goal&&m.today===localDay()?`<h3 data-water-pace>Ritmo previsto</h3>${hint}<div class="qwSteps" data-pace="${pace.phase}">
    ${pace.steps.map(step=>{
      const done=value!=null&&!water.incomplete&&!point.ambiguous&&value>=step.target;
      return `<span data-quick-milestone="${step.h}" data-step="${done?'done':step.h<=m.hour?'due':'later'}">
        <small>${step.h===24?'Fim do dia':step.h+'h'}</small><i></i><b>${ml(Math.round(step.target))}</b></span>`;
    }).join('')}</div>`:'';
  const enabled=notifyEnabled();
  const supported=supportsNotifications();
  const blocked=supported&&Notification.permission==='denied';
  const wording=enabled?'Desativar avisos':supported&&!blocked?'Ativar avisos':'Avisos indisponíveis';
  panel.querySelector('[data-quick-save]').disabled=!canAddQuickWater();
  const date=panel.querySelector('[data-quick-date]')?.value;
  const day=m.today===localDay()?'hoje':short(m.today);
  panel.querySelector('#qwHeading').textContent=date&&date!==m.today?'Registrar água':'Água de '+day;
  panel.querySelector('.qwToday').hidden=!!date&&date!==m.today;
  panel.querySelector('[data-quick-details]').hidden=!!date&&date!==m.today;
  paint(panel.querySelector('.qwToday'),`<strong>${total}</strong>${value!=null&&!point.ambiguous?(water.incomplete||point.incomplete?'<span> · parcial</span>':goal?'<span> de '+ml(goal)+'</span>':''):''}`);
  paint(panel.querySelector('[data-quick-details]'),`${water.status==='error'?'<button type="button" data-reload-water>Recarregar água</button>':''}${track}
    <section>${hydration}<button type="button" data-quick-goal>${personal?.water_ml?'Editar meta':goal?'Revisar plano':'Ver metas'}</button></section>
    <section><h3>${m.today===localDay()?'Últimos 7 dias encerrados':'7 dias anteriores'}</h3>
      <div class="qwDays">${days.map(d=>`<span data-quick-day="${d.date}" title="${esc(d.label)}">
        <i data-day-kind="${d.kind}"></i><small>${short(d.date)}</small></span>`).join('')}</div>
      <details><summary>Ver volumes por dia</summary>${days.map(d=>`<p>${fmtDate(d.date)} · ${esc(d.label)}</p>`).join('')}
      <button type="button" data-quick-journal>Registros de ${esc(day)}</button></details>
    </section>
    <section><button type="button" data-quick-notify ${!enabled&&(!supported||blocked)?'disabled':''}>${wording}</button>
      <p role="status">${esc(notificationHint||(blocked?'A permissão está bloqueada neste dispositivo.':
        !supported?'Este navegador não oferece avisos aqui.':'Às 12h, 16h e 20h se faltar água registrada. Requer Hoje ou Nutrição em execução. O aviso abre o registro.'))}</p></section>`);
}

const preference=()=>`lts-quick-water:${who()}`;
function supportsNotifications(){
  return !!(window.isSecureContext&&'Notification' in window&&'serviceWorker' in navigator&&
    globalThis.ServiceWorkerRegistration?.prototype?.showNotification&&waterScope(location.search)==='live');
}
function notifyEnabled(){
  try{return !!who()&&localStorage.getItem(preference())==='on';}catch{return false;}
}
async function toggleNotifications(){
  const id=who();
  if(!id)return;
  const key=preference();
  let hint='';
  try{
    if(notifyEnabled()){
      localStorage.removeItem(key);
      const reg=await navigator.serviceWorker?.getRegistration();
      const list=await reg?.getNotifications?.({tag:'lts-water-reminder'});
      list?.forEach(n=>n.close());
    }else if(supportsNotifications()){
      // Only this explicit button requests a permission. There is no
      // subscription, upload, repeating background job or push provider.
      const consent=await Notification.requestPermission();
      if(id!==who())return;
      if(consent!=='granted')hint='Avisos não autorizados.';
      else if(!await navigator.serviceWorker.getRegistration())hint='O app ainda está iniciando. Tente de novo.';
      else if(id===who())localStorage.setItem(key,'on');
    }
  }catch{hint='Não foi possível configurar avisos neste dispositivo.';}
  if(who()!==id)return;
  notificationHint=hint;
  if(panel.open)renderPanel(model());
}

async function checkReminder(m){
  if(m.today!==localDay()||!supportsNotifications()||!notifyEnabled()||Notification.permission!=='granted'||!m.pace.due||
     m.hour!==m.pace.due.h||!['behind','missing'].includes(m.pace.phase)||waterUi().pending||!ready())return;
  const key=preference()+':last',stamp=m.today+'-'+m.hour;
  if(hourCheck===stamp)return;
  hourCheck=stamp;
  const id=who();
  try{
    if(localStorage.getItem(key)===stamp)return;
    const reg=await navigator.serviceWorker.getRegistration();
    if(!reg||id!==who()||!notifyEnabled()||waterUi().pending)return;
    const opts={body:'Bebeu água?',tag:'lts-water-reminder'};
    // Some platforms display the notification but ignore its actions.
    if(Notification.maxActions!==0)opts.actions=[{action:'open-water',title:'Abrir registro'}];
    await reg.showNotification('LTS Health',opts);
    localStorage.setItem(key,stamp);
  }catch{notificationHint='Não foi possível exibir o aviso neste dispositivo.';}
}

function paint(node,html){
  if(node._quickMarkup===html)return;
  const focus=node.contains(document.activeElement)?[...node.querySelectorAll('button')].indexOf(document.activeElement):-1;
  const expanded=node.querySelector('details[open]');
  node.innerHTML=html;node._quickMarkup=html;
  if(expanded&&node.querySelector('details'))node.querySelector('details').open=true;
  if(focus>=0)node.querySelectorAll('button')[focus]?.focus({preventScroll:true});
}

function renderNotice(){
  clearTimeout(expiry);
  const ui=waterUi();
  if(invite&&(performance.now()>=invite.until||invite.route!==state.route))invite=null;
  let html='';
  if(ui.pending&&!ui.busy&&onPage()){
    html=`<span role="status">Registro pendente</span><button data-quick-retry>Tentar novamente</button>`;
  }else if(ui.undo&&!ui.busy){
    html=`<span role="status">${ml(ui.undo.op.volume_ml)} registrados${ui.undo.op.entry_date===localDay()?'':' em '+short(ui.undo.op.entry_date)}</span><button data-quick-undo>Desfazer</button>`;
    expiry=setTimeout(renderNotice,Math.max(1,ui.undo.until-performance.now()+1));
  }else if(invite&&!ui.busy){
    const disabled=canAddQuickWater()?'':'disabled';
    html=`<div data-quick-prompt><span>Bebeu água?</span>
      <button type="button" data-quick-add="700" aria-label="Registrar uma garrafa de 700 mL" ${disabled}>+700</button>
      <button type="button" data-quick-add="250" aria-label="Registrar 250 mL" ${disabled}>+250</button>
      <button type="button" data-quick-add="500" aria-label="Registrar 500 mL" ${disabled}>+500</button>
      <button type="button" data-quick-dismiss aria-label="Agora não">×</button></div>`;
    expiry=setTimeout(renderNotice,Math.max(1,invite.until-performance.now()+1));
  }else if(message){
    html='<span role="status">'+esc(message)+'</span>';
    expiry=setTimeout(()=>{message='';renderNotice();},2600);
  }
  notice.hidden=!html;
  paint(notice,html);
}

function showPrompt(){
  if(!who()||fixtureMode)return;
  invite={route:state.route,until:performance.now()+30000};
  renderNotice();
  if(!ready()&&!onPage())void hooks.refreshWeek(false).then(syncQuickWater).catch(()=>{});
}
function focusAction(){
  if(!onPage()){
    showPrompt();
    return;
  }
  const add=bar.querySelector('[data-quick-add]');
  if(add&&!add.disabled){
    add.focus({preventScroll:true});shortcut=false;
  }else shortcut=true;
}

// Keep the existing weekly owner/lock and the Nutrition history invalidation
// together. Loading the imported total must not block a healthy native diary.
async function write(button,custom){
  const id=who(),ui=waterUi();
  if(!id||ui.busy||button.disabled)return;
  const action=button.hasAttribute('data-quick-undo')?'undo':button.hasAttribute('data-quick-retry')?'retry':'add';
  if(action==='undo'&&!ui.undo||action==='add'&&!canAddQuickWater())return;
  const raw=action==='undo'?{id:ui.undo.id}:custom??button.dataset.quickAdd??button.dataset.cardWater;
  if(action==='add'&&custom===undefined&&!['700','250','500'].includes(raw))return;
  invite=null;message='';
  lockUntil=performance.now()+600;
  setTimeout(()=>{if(id===who())state.route==='hoje'?hooks.scheduleRender():syncQuickWater();},610);
  const refresh=async op=>{
    await hooks.refreshWater(op);
    if(id===who())syncQuickWater();
  };
  const redraw=()=>{
    if(id!==who())return;
    if(state.route==='hoje')hooks.render();
    else syncQuickWater();
  };
  const saved=await waterAction(action,raw,redraw,refresh);
  if(who()!==id)return;
  if(!saved)message=waterUi().notice;
  else if(action==='undo')message='Registro desfeito';
  renderNotice();
}

function openEditor(journal=false){
  const snapshot=model(),preview=!snapshot.personal?.water_ml&&!!snapshot.goal;
  panel.close();
  const route=journal||preview?'hoje':'nutricao';
  editRequested={route,journal,until:performance.now()+15000};
  if(route==='hoje')state.ui.weekPane=null;
  if(state.route!==route)hooks.setRoute(route,{replace:false});
  else hooks.scheduleRender();
}
function locateEditor(){
  if(!editRequested||!who())return;
  const {route,journal,until}=editRequested;
  if(route!==state.route||performance.now()>until){editRequested=null;return;}
  const target=document.querySelector(journal?'.wkWater details':route==='hoje'?'#confirmReferences':'#personalGoalsForm');
  if(!target){
    if(!journal&&route==='hoje'&&week()?.status.goals==='ready'&&week()?.status.nutritionPlans!=='loading'){
      editRequested.route='nutricao';hooks.setRoute('nutricao',{replace:false});
    }
    return;
  }
  editRequested=null;
  const holder=target.closest('details');
  if(holder)holder.open=true;
  const field=journal?target.querySelector('summary'):target.querySelector('[name="water_ml"]');
  field?.scrollIntoView({block:'center'});field?.focus({preventScroll:true});
}
// The pinned control carries the amount only while the main reading is
// off screen. Observe the number, not the whole card or its action row.
function watchTotal(node){
  if(node===observedTotal)return;
  visibility?.disconnect();
  observedTotal=node;
  bar.toggleAttribute('data-in-view',!!node);
  if(!node||!window.IntersectionObserver)return;
  visibility??=new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.target===observedTotal)
      bar.toggleAttribute('data-in-view',entry.isIntersecting);
  });
  visibility.observe(node);
}
export function syncQuickWater(){
  if(!hooks||fixtureMode||!who())return;
  if(owner&&owner!==who())clearQuickWater();
  owner=who();
  const active=onPage();
  bar.hidden=!active||state.route==='nutricao';
  bar.parentElement.classList.toggle('qwActive',!bar.hidden);
  if(!active&&panel.open)panel.close();
  // The shell calls this before replacing the route's DOM.
  queueMicrotask(()=>{
    if(!who()||who()!==owner||!onPage())return watchTotal(null);
    watchTotal(document.querySelector('#screenHost .dayIntake .wkWaterHead strong, #screenHost .nvWaterSummary strong'));
    const enabled=canAddQuickWater();
    for(const b of document.querySelectorAll('[data-nutrition-water] [data-card-water]')){
      if(['700','250','500'].includes(b.dataset.cardWater))b.disabled=!enabled;
    }
  });
  if(active){
    const m=model();
    paint(bar,compact(m));
    if(panel.open)renderPanel(m);
    if(shortcut&&ready())focusAction();
    void checkReminder(m);
  }
  if(editRequested)requestAnimationFrame(locateEditor);
  renderNotice();
}
export function clearQuickWater(){
  if(!hooks)return;
  watchTotal(null);
  owner=null;invite=null;queuedWorkout=null;editRequested=null;
  hourCheck='';message='';lockUntil=0;notificationHint='';
  clearTimeout(expiry);clearWaterReceipt();
  panel.close();bar.parentElement.classList.remove('qwActive');
  panel.querySelector('form')?.reset();
  for(const node of [bar,notice,panel.querySelector('.qwToday'),panel.querySelector('[data-quick-details]')])paint(node,'');
  bar.hidden=notice.hidden=true;
}

export function setupQuickWater(options){
  if(hooks||fixtureMode)return;
  const actions=document.querySelector('#app .topbar .topActions');
  if(!actions)return;
  hooks=options;
  bar=document.createElement('div');bar.id='quickWater';bar.hidden=true;
  actions.before(bar);
  notice=document.createElement('div');notice.id='quickWaterNotice';notice.hidden=true;
  panel=document.createElement('dialog');panel.id='quickWaterPanel';
  panel.setAttribute('aria-labelledby','qwHeading');
  panel.innerHTML=`<header><h2 id="qwHeading">Água de hoje</h2><button type="button" data-quick-close aria-label="Fechar">×</button></header>
    <div class="qwToday"></div>
    <form data-quick-form novalidate>
      <label class="wkWaterDate">Data do registro<input id="qwDate" type="date" data-quick-date aria-label="Data do registro de água" required></label>
      <label for="qwVolume">Outro volume</label>
      <div><input id="qwVolume" data-quick-volume type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done" placeholder="Ex. 700" aria-label="Outro volume em mL" aria-describedby="qwFeedback" autofocus>
        <span>mL</span><button type="submit" data-quick-save>Registrar</button></div>
      <p id="qwFeedback" role="alert"></p>
    </form>
    <div data-quick-details></div>`;
  document.body.append(notice,panel);
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-reload-water]');
    if(!button||button.disabled||!who()||who()!==owner||!onPage())return;
    event.preventDefault();
    const id=who();
    button.disabled=true;
    if(state.route==='nutricao'){
      // Only re-read failed inputs. A read retry never replays a pending write.
      for(const key of ['waterEntries','sourceMetrics','nutrition']){
        if(state.domainStatus[key]==='error')delete state.domainStatus[key];
      }
      const loading=hooks.ensureRouteData(state.route);
      hooks.scheduleRender();
      await loading;
    }else await hooks.refreshWeek(true);
    if(id===who())hooks.scheduleRender();
  });
  const form=panel.querySelector('form'),input=form.querySelector('[data-quick-volume]'),day=form.querySelector('[data-quick-date]');
  day.addEventListener('change',()=>{feedback.textContent='';renderPanel(model());});
  const feedback=form.querySelector('[role=alert]'),save=form.querySelector('[data-quick-save]');
  // Remove the closed editor so the PWA's unsaved-work guard won't
  // mistake a submitted or cancelled volume for an unfinished draft.
  panel.addEventListener('close',()=>{
    if(panel.open)return;
    form.reset();feedback.textContent='';form.remove();
  });
  input.addEventListener('input',()=>{feedback.textContent='';});
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if(!panel.open||!onPage()||who()!==owner||!canAddQuickWater()||save.disabled)return;
    if(!day.reportValidity())return;
    const date=day.value;
    const raw=input.value.trim();
    let volume;
    try{volume=waterVolume(/^\d+$/.test(raw)?raw:'');}
    catch{
      feedback.textContent='Digite um volume inteiro de 1 a 100.000 mL.';
      input.focus();return;
    }
    panel.close();
    form.reset();
    void write(save,{value:volume,date});
  });
  // Open synchronously inside the tap. Focusing after a timer can leave the
  // numeric keyboard hidden on iPhone. The card keeps its journal and undo.
  document.addEventListener('click',event=>{
    const summary=event.target.closest('.dayIntake .wkWater > details > summary');
    if(!summary||summary.parentElement.open||event.defaultPrevented||!who())return;
    const amount=summary.parentElement.querySelector('input[data-water-draft^="new-"]');
    if(!amount)return;
    event.preventDefault();
    summary.parentElement.open=true;
    amount.focus();
    amount.scrollIntoView({block:'center',behavior:'instant'});
  });
  document.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||!event.target.matches('.wkWater input[data-water-draft^="new-"]'))return;
    event.preventDefault();
    if(!event.repeat)event.target.closest('.wkWaterEdit').querySelector('[data-water-action="custom"]')?.click();
  });
  shortcut=new URLSearchParams(location.search).get('quick')==='water';
  const editVolume=()=>{
    panel.querySelector('.qwToday').after(form);
    form.reset();feedback.textContent='';
    day.max=localDay();day.value=waterDay();
    renderPanel(model());panel.showModal();panel.scrollTop=0;input.focus();
  };
  document.addEventListener('click',event=>{
    const b=event.target.closest('#screenHost [data-nutrition-water] [data-card-water]');
    if(!b||b.disabled||state.route!=='nutricao'||!who()||who()!==owner)return;
    event.preventDefault();
    if(b.dataset.cardWater==='other')editVolume();
    else if(b.dataset.cardWater==='journal')openEditor(true);
    else void write(b);
  });
  for(const node of [bar,panel,notice])node.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if(!b||b.disabled||!who()||b===save)return;
    event.preventDefault();
    if(b.hasAttribute('data-quick-open'))editVolume();
    else if(b.hasAttribute('data-quick-close'))panel.close();
    else if(b.hasAttribute('data-quick-dismiss')){invite=null;renderNotice();}
    else if(b.hasAttribute('data-quick-goal'))openEditor();
    else if(b.hasAttribute('data-quick-journal'))openEditor(true);
    else if(b.hasAttribute('data-quick-notify'))void toggleNotifications();
    else if(b.matches('[data-quick-add],[data-quick-undo],[data-quick-retry]'))void write(b);
  });
  document.addEventListener('lts-water-invite',event=>{
    if(event.detail==='meal')showPrompt();
    if(event.detail==='workout')queuedWorkout=who();
  });
  document.addEventListener('lts-health-entry-closed',()=>{
    if(queuedWorkout&&queuedWorkout===who())showPrompt();
    queuedWorkout=null;
  });
  navigator.serviceWorker?.addEventListener('message',event=>{
    if(event.data?.type==='lts-water-open'&&who()&&!document.querySelector('dialog[open],#entryModal:not(.hidden)'))focusAction();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncQuickWater();});
  setInterval(()=>{if(who()&&onPage())syncQuickWater();},60000);
}
