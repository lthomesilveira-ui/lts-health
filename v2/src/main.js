import {collectReadingNotes,revealSection} from './reading.js';
import {setupQuickWater,syncQuickWater,clearQuickWater} from './quick-water.js';
import {handleGoalAction,closeGoalEditor} from './progress-goal.js';
import {renderEvolutionOverview} from './evolution-overview.js';
import {dashboardChangeAction} from './dashboard-changes.js';
import {downloadCollectionReminder} from './lab-review.js';
import {handleProtocolRegistration} from './protocol-register.js';
import {shareWeeklyStory,printCalendarReport,updateCalendarReportSelection} from './calendar-report-view.js';
import {userFacingError} from './user-facing-errors.js';
import {bodyIntervalModel} from './body-interval-model.js';
import {downloadReferencePeriodSummary} from './home-reference-experience.js';
import {state,fixtureMode,signIn,signOut,restoreSession,subscribeAuth,uploadFile,setGlobalPeriod} from './core.js';
import {bindSessionEditor,closeSessionEditor} from './session-edit.js';
import {mealAction,closeMeal,syncMealSearch} from './native-meal.js';
import {renderTrends} from './trends.js';
import {ensureRouteData,refreshData,renderWithDiaries,diaryCommitted,watchDiaries} from './diary-history.js';
import {loadInitialData,isRouteReady,downloadStructuredBackup} from './data-layer.js';
import {renderBioHub} from './bio-screen.js';
import {renderTrainingScreen} from './training-screen.js';
import {renderEvolutionHub} from './evolution-screen.js';
import {renderAnalysisHub} from './analysis-screen.js';
import {renderTreatmentHub} from './treatment-screen.js';
import {renderHealthHub} from './health-screen.js';
import {renderNutritionHub} from './nutrition-screen.js';
import {renderProductNutrition} from './nutrition-product.js';
import {nutritionArchiveModel,nutritionArchiveSelection,nutritionTimelineSelection} from './nutrition-archive.js';
import {renderTodayHub} from './today-screen.js';
import {renderDataHub} from './data-screen.js';
import {renderTimelineHub} from './timeline-screen.js';
import {renderProductHomeReference} from './home-reference.js?v=real-hierarchy-20261014.57';
import {renderProductTraining} from './training-reference-v2.js';
import {renderProductComposition} from './composition-layout-v2.js';
import {renderProductLabs} from './labs-layout-v2.js';
import {renderRecoveryDepth} from './recovery-layout-v2.js';
import {mountEvidencePanels} from './evidence-priority.js';
import {openEntry,setupEntryController} from './entry.js';
import {closeProgressPhotos,setupProgressPhotos,syncProgressPhotosSession} from './progress-photos.js';
import {checkPolarConnection,actOnPolar,resetPolarConnection,checkDiary} from './polar-connection.js';
import {checkAutoExportConnection,actOnAutoExport,copyAutoExport,resetAutoExportConnection} from './health-auto-export-connection.js';
import {checkGoogleHealthConnection,actOnGoogleHealth,resetGoogleHealthConnection} from './google-health-connection.js';
import {downloadIntegratedSummary} from './integrated-review-view.js';
import {saveGoals,confirmReferences} from './personal-goals.js';
import {isConfirmedFleuryUpload} from './fleury-preview.js';
import {navigationState,canNavigateBack} from './navigation-history.js';

import {waterAction} from './native-water.js';
import {loadWeek,clearWeek,recheckWeekDiary} from './week-data.js';
import {renderWeek} from './week-view.js';
import {localDay,periods,shift} from './week-model.js';
import {bindInsightLinks} from './insight-protocol.js';

// Visible Home only. Read the existing status row, never request a provider
// sync from this timer. Ignore late results after logout or day navigation.
let checkingDaily=false,firstDayMs=null;
async function checkDailyResult(){
  const week=state.week,owner=state.session?.user?.id;
  const active=()=>owner&&week?.owner===owner&&week===state.week&&state.session?.user?.id===owner&&
    weeklyRoute()&&!state.ui.diaryDay&&!state.ui.weekPane&&!document.hidden;
  if(checkingDaily||!active())return;
  checkingDaily=true;
  try{
    if(week.diaryBounds?.end!==localDay()){await refreshWeek();return;}
    const latest=await checkDiary(owner);
    if(!active()||week.status.total==='loading')return;
    const last=state.polarConnection?.diary;
    const changed=latest?.checked_at&&(!last?.checked_at||Date.parse(latest.checked_at)>Date.parse(last.checked_at));
    if(changed&&state.polarConnection)state.polarConnection.diary=latest;
    if(changed||week.status.total==='error'||!week.readAt.total||
       Date.parse(latest?.checked_at)>Date.parse(week.readAt.total)||Date.now()-Date.parse(week.readAt.total)>30*60000){
      await recheckWeekDiary('total',owner);
    }
  }finally{checkingDaily=false;}
}
// Local navigation timing only. Do not send or persist any performance data.
function noteDayLoad(host){
  const initial=!location.hash||location.hash==='#hoje';
  const ready=()=>host.querySelector('.dayEnergy [data-net="intake"]')?.textContent?.match(/[0-9]/)&&
    ['nutrition','mealEntries','total'].every(k=>state.week?.status[k]==='ready');
  function show(){
    const target=host.querySelector('.daySettings');
    if(!target||firstDayMs==null||target.querySelector('[data-day-load]'))return;
    const footer=document.createElement('small');
    footer.className='areaDay';
    footer.dataset.dayLoad=firstDayMs;
    footer.textContent='Dados do dia na tela em '+firstDayMs.toLocaleString('pt-BR')+' ms';
    target.append(footer);
  }
  if(firstDayMs!=null){show();return;}
  if(!initial||!ready())return;
  requestAnimationFrame(()=>{
    if(firstDayMs!=null||!ready()||document.hidden)return;
    firstDayMs=Math.round(performance.now());
    show();
  });
}
function weeklyRoute(){return !fixtureMode&&state.route==='hoje'&&state.ui.weekPane?.kind!=='legacy';}
function refreshWeek(refresh=false){
  const redraw=()=>{if(weeklyRoute()){
    const statuses=Object.values(state.week?.status||{});
    setSync(statuses.includes('loading')?'Atualizando…':statuses.includes('error')?'Atualização parcial':'Atualizado');scheduleRender();
  }};
  return loadWeek(redraw,state.ui.weekPeriod||'7',{refresh,consult:state.ui.weekPane?.kind==='consult',session:state.ui.weekPane?.kind==='session'});
}
// The date belongs to this browser history entry. A fresh visit starts
// on the São Paulo day. Reload and Back keep a deliberately chosen date.
function validDiaryDay(day){
  return typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)&&day>='0001-01-01'&&day<=localDay()&&
    Number.isFinite(Date.parse(day))&&shift(day,0)===day;
}
function restoreDiaryDay(day){
  state.ui.diaryDay=validDiaryDay(day)&&day!==localDay()?day:null;
}
function selectDiaryDay(day){
  if(!validDiaryDay(day))return;
  if(state.route!=='hoje')setRoute('hoje',{replace:false});
  restoreDiaryDay(day);
  state.ui.weekPane=null;state.ui.weekPeriod='7';returnContext=null;
  history.replaceState({...history.state,week:{day:state.ui.diaryDay,pane:null,period:'7'}},'');
  void refreshWeek();
  resetRouteScroll();render();
}
function weekContext(){
  return {day:state.ui.diaryDay,pane:state.ui.weekPane||null,period:state.ui.weekPeriod||'7',top:$('screenHost').scrollTop,windowTop:window.scrollY,
    open:[...$('screenHost').querySelectorAll('details[open][data-disclosure]')].map(el=>el.dataset.disclosure)};
}
let returnContext=null,referenceDraft=null;
function restoreWeekPosition(){
  if(!returnContext)return;
  const c=returnContext,host=$('screenHost');
  for(const el of host.querySelectorAll('details[data-disclosure]'))if(c.open?.includes(el.dataset.disclosure))el.open=true;
  host.scrollTop=c.top||0;window.scrollTo(0,c.windowTop||0);
  if(host.scrollTop>=(c.top||0)-1&&window.scrollY>=(c.windowTop||0)-1)returnContext=null;
}
function openWeek(kind,id){
  const previous=weekContext();
  history.replaceState({...history.state,week:previous},'');
  if(kind==='legacyWorkout'){
    state.ui.openWorkout=id;state.ui.productTrainingView='exercises';state.ui.trainingReturnRoute='hoje';
    setRoute('treinos',{replace:false});return;
  }
  state.ui.weekPane={kind,id};returnContext=null;
  if(!['session','metric','sessions','consult'].includes(kind))state.ui.weekPeriod='7';
  const next={day:state.ui.diaryDay,pane:state.ui.weekPane,period:state.ui.weekPeriod,top:0,windowTop:0};
  history.pushState({...navigationState(history.state,location.pathname,'hoje',{replace:false}),week:next},'','#hoje');
  resetRouteScroll();render();void loadCurrentRoute();
}
let historyOwner=null,historyTask=null;
async function loadCurrentRoute(){
  if(weeklyRoute()){await refreshWeek();return;}
  const owner=state.session?.user?.id;if(!owner)return;
  if(historyOwner!==owner){
    historyOwner=owner;
    historyTask=loadInitialData(setSync);
  }
  await historyTask;
  if(state.session?.user?.id!==owner)return;
  await ensureRouteData(state.route,setSync);scheduleRender();
}
const legacyScreenRenderers={tendencias:renderTrends,bio:renderBioHub,treinos:renderTrainingScreen,evolucao:renderEvolutionHub,analise:renderAnalysisHub,tratamentos:renderTreatmentHub,saude:renderHealthHub,nutricao:renderNutritionHub,hoje:renderTodayHub,dados:renderDataHub,timeline:renderTimelineHub};
const screenRenderers=fixtureMode?legacyScreenRenderers:{...legacyScreenRenderers,evolucao:renderEvolutionOverview,bio:renderProductComposition,treinos:renderProductTraining,analise:renderRecoveryDepth,saude:renderProductLabs,nutricao:renderProductNutrition,hoje:renderProductHomeReference};
const routes=new Set(Object.keys(screenRenderers));
const $=id=>document.getElementById(id);
let authSubscription=null;
let renderQueued=false;
let loginBusy=false;
let renderedRoute=null;
let routeScrollRevision=0;
const mobileMoreRoutes=new Set(['timeline','bio','saude','tratamentos','dados','analise']);
const dataInstallHelp=$('dataInstallHelp');

function setSync(text){const el=$('syncText'),rail=$('railSyncText');if(el)el.textContent=text;if(rail)rail.textContent=text;}
function completeStartup(){window.dispatchEvent(new Event('lts-health-ready'));}
function showLogin(message=''){clearQuickWater();closeGoalEditor();closeMeal();closeSessionEditor();clearWeek();returnContext=null;referenceDraft=null;historyOwner=null;historyTask=null;$('screenHost').replaceChildren();closeProgressPhotos();$('login').classList.remove('hidden');$('app').classList.add('hidden');$('moreSheet').classList.add('hidden');$('entryModal').classList.add('hidden');$('loginMsg').textContent=message;completeStartup();}
function showApp(){$('login').classList.add('hidden');$('app').classList.remove('hidden');completeStartup();}

function syncNav(){
  document.querySelectorAll('#primaryNav [data-route],#moreSheet [data-route]').forEach(button=>{const active=button.dataset.route===(state.route==='timeline'?'dados':state.route);button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
  document.querySelectorAll('#mobileNav [data-route]').forEach(button=>{const route=button.dataset.route;button.classList.toggle('active',route===state.route||(route==='mais'&&mobileMoreRoutes.has(state.route)));if(route===state.route)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
  const action=$('routeAction');
  if(state.route==='bio'){action.textContent='Registrar bio';action.dataset.entry='body';action.classList.remove('hidden');}
  else if(state.route==='treinos'){action.textContent='Registrar treino';action.dataset.entry='workout';action.classList.remove('hidden');}
  else{action.classList.add('hidden');action.dataset.entry='';}
}

function resetRouteScroll(){
  const host=$('screenHost');
  window.scrollTo({top:0,left:0,behavior:'auto'});
  host?.scrollTo({top:0,left:0,behavior:'auto'});
  if(host){host.scrollTop=0;host.scrollLeft=0;}
}

function settleRouteScroll(route){
  const revision=++routeScrollRevision;
  const current=()=>state.route===route&&revision===routeScrollRevision;
  const reset=()=>{if(current())resetRouteScroll();};
  reset();
  requestAnimationFrame(()=>{reset();requestAnimationFrame(reset);});
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(!current()||route!=='dados'||state.ui.sourceFocus!=='water')return;
    const heading=document.getElementById('health-auto-export-title');
    if(!heading)return;
    state.ui.sourceFocus=null;
    revealSection(heading);
    heading.closest('[data-health-auto-export]').scrollIntoView({block:'start',behavior:'auto'});
    heading.focus({preventScroll:true});
  }));
}

function setRoute(route,{replace=true}={}){
  if(route==='nutricao'&&location.hash==='#buscar-alimento'&&!fixtureMode)pendingFoodSearch=true;
  else if(route!=='nutricao')pendingFoodSearch=false;
  if(route==='mais'){$('moreDay').textContent='Hoje · '+localDay().split('-').reverse().join('/');$('moreSheet').classList.remove('hidden');return;}
  if(!routes.has(route))route='hoje';
  if(!fixtureMode&&route==='nutricao')state.ui.nutritionPeriod='7';
  if(route!=='dados')state.ui.sourceFocus=null;
  if(route!=='analise')state.ui.focusReport=false;
  if(route!=='bio')closeProgressPhotos();
  if(route!==state.route)closeSessionEditor();
  state.route=route;
  // pushState does not emit hashchange: apply route styling before rendering.
  if(!fixtureMode)document.body.dataset.productRoute=route;
  $('moreSheet').classList.add('hidden');
  try{localStorage.setItem('lts-health-v2-route',route);}catch{}
  if(route==='tendencias'&&replace&&linkedTrendPeriod())state.ui.trendPeriod=linkedTrendPeriod();
  const url=route==='tendencias'&&state.ui.trendPeriod&&state.ui.trendPeriod!=='7'?'#tendencias/'+state.ui.trendPeriod:`#${route}`,replaceEntry=replace||location.hash===url;
  const entry=navigationState(history.state,location.pathname,route,{replace:replaceEntry});
  if(!replace||route!=='hoje')delete entry.week;
  const day=route==='hoje'&&!fixtureMode&&linkedDiaryDay();
  if(day){
    restoreDiaryDay(day);
    state.ui.weekPane=null;state.ui.weekPeriod='7';returnContext=null;
    entry.week={day:state.ui.diaryDay,pane:null,period:'7'};
  }
  if(replaceEntry)history.replaceState(entry,'',url);else history.pushState(entry,'',url);
  syncNav();scheduleRender();
  if(state.session)void loadCurrentRoute();
  if(route==='dados'&&state.session)checkPolarConnection().then(scheduleRender);
  if(route==='dados'&&state.session)checkAutoExportConnection().then(scheduleRender);
  if(route==='dados')checkGoogleHealthConnection({initialRead:true})?.then(scheduleRender);
  if(!weeklyRoute()||!returnContext)settleRouteScroll(route);
}

let pendingFoodSearch=false;
function linkedDiaryDay(){
  const day=location.hash.startsWith('#hoje/')&&location.hash.slice(6);
  return validDiaryDay(day)?day:null;
}
function linkedTrendPeriod(){
  return /^#tendencias\/(7|28|1m|3m|6m|1y)$/.exec(location.hash)?.[1]||null;
}
function routeFromLocation(){
  if(linkedTrendPeriod())return 'tendencias';
  if(location.hash==='#buscar-alimento'&&!fixtureMode)return 'nutricao';
  if(linkedDiaryDay())return 'hoje';
  const hash=location.hash.replace(/^#/,'');if(routes.has(hash))return hash;
  try{const saved=localStorage.getItem('lts-health-v2-route');if(routes.has(saved))return saved;}catch{}
  return'hoje';
}

function loadingView(text='Carregando seus dados'){return`<div class="loadingState"><div class="spinner"></div><b>${text}</b><span>Aguarde um instante.</span></div>`;}

function disclosureKey(details){
  const explicit=details?.dataset?.disclosure;
  if(explicit)return explicit;
  const summary=details?.querySelector(':scope > summary');
  return String(summary?.querySelector('b')?.textContent||summary?.textContent||'').trim();
}

function renderFocusSelector(active){
  if(!active)return null;
  if(active.hasAttribute('data-water-draft'))return '[data-water-draft="'+CSS.escape(active.dataset.waterDraft)+'"]';
  if(active.id)return `#${CSS.escape(active.id)}`;
  if(active.matches('.ltsExecutiveCard'))return `.ltsExecutiveCard[data-route="${CSS.escape(active.dataset.route)}"]`;
  if(active.hasAttribute('data-home-consultation')&&active.closest('.ltsOverview'))return '.ltsOverview [data-home-consultation]';
  if(active.hasAttribute('data-home-consultation'))return active.closest('.ltsCockpitHeading')?'.ltsCockpitHeading [data-home-consultation]':'.ltsEvolutionNext [data-home-consultation]';
  for(const attribute of ['data-home-period','data-overview-body-metric','data-home-body-metric','data-home-consultation','data-home-insight-details']){
    if(active.hasAttribute(attribute))return `[${attribute}="${CSS.escape(active.getAttribute(attribute))}"]`;
  }
  if(active.matches('summary')&&active.parentElement?.dataset.disclosure)return `[data-disclosure="${CSS.escape(active.parentElement.dataset.disclosure)}"]>summary`;
  return null;
}

function captureRenderContext(host){
  const openDisclosures=[...host.querySelectorAll('details[open]')].map(disclosureKey).filter(Boolean);
  const active=host.contains(document.activeElement)?document.activeElement:null;
  const selector=renderFocusSelector(active);
  if(!selector)return{openDisclosures,focus:null};
  let selectionStart=null,selectionEnd=null;
  try{selectionStart=active.selectionStart;selectionEnd=active.selectionEnd;}catch{}
  return{openDisclosures,focus:{selector,selectionStart,selectionEnd}};
}

function restoreRenderContext(host,context){
  const open=new Set(context.openDisclosures||[]);
  for(const details of host.querySelectorAll('details'))if(open.has(disclosureKey(details)))details.open=true;
  if(!context.focus?.selector)return;
  const active=host.querySelector(context.focus.selector)||(context.focus.selector.includes('home-more-')?host.querySelector('[data-home-insight-details]'):null);if(!active)return;
  try{
    for(let parent=active.matches('summary')?active.parentElement?.parentElement:active.parentElement;parent&&parent!==host;parent=parent.parentElement)if(parent.matches('details'))parent.open=true;
    active.focus({preventScroll:true});
    if(context.focus.selectionStart!=null&&typeof active.setSelectionRange==='function')active.setSelectionRange(context.focus.selectionStart,context.focus.selectionEnd);
  }catch{}
}

function applyUploadFeedback(){
  const form=$('uploadForm');if(!form)return;
  const feedback=state.ui.uploadFeedback;if(!feedback)return;const busy=feedback.busy===true;
  form.setAttribute('aria-busy',String(busy));
  for(const control of form.querySelectorAll('input,select,button'))control.disabled=busy;
  const button=form.querySelector('button[type="submit"]');if(button)button.textContent=busy?'Enviando…':'Enviar arquivo';
  const message=$('uploadMsg');if(message)message.textContent=feedback?.message||'';
  let filename=form.querySelector('.uploadFeedbackFile');
  if(feedback?.filename){if(!filename){filename=document.createElement('span');filename.className='uploadFeedbackFile';form.querySelector('.uploadFeedback')?.prepend(filename);}filename.textContent=feedback.filename;}
  else filename?.remove();
}

function render(){
  renderQueued=false;if(!$('app')||$('app').classList.contains('hidden'))return;
  const host=$('screenHost');
  syncQuickWater();
  if(weeklyRoute()){
    const context=captureRenderContext(host);
    // Weekly domains complete independently; a background repaint must not
    // erase an amount the user is typing, even when the keyboard loses focus.
    const drafts=[...host.querySelectorAll('.wkWater input[data-water-draft]')].filter(input=>input.value!==input.defaultValue).map(input=>({key:input.dataset.waterDraft,value:input.value,base:input.defaultValue}));
    const editing=host.querySelector('.wkReferences[open] #confirmReferences');
    if(editing)referenceDraft={owner:state.session?.user?.id,day:editing.dataset.day,
      fields:[...editing.querySelectorAll('input')].map(input=>[input.id,input.value,input.defaultValue])};
    else if(host.querySelector('#confirmReferences'))referenceDraft=null;
    const pending=host.querySelector('#confirmReferences button:disabled');
    host.innerHTML=renderWeek();
    collectReadingNotes(host,'hoje');noteDayLoad(host);
    const form=host.querySelector('#confirmReferences');
    if(referenceDraft&&(referenceDraft.owner!==state.session?.user?.id||form&&referenceDraft.day!==form.dataset.day))referenceDraft=null;
    if(form&&referenceDraft)form.closest('details').open=true;
    for(const [id,value,base] of referenceDraft?.fields||[]){
      const field=host.querySelector('#'+id);
      if(field&&field.defaultValue===base)field.value=value;
    }
    if(pending&&host.querySelector('#confirmReferences button'))host.querySelector('#confirmReferences button').disabled=true;
    host.dataset.productLayoutRoute='hoje';
    for(const draft of drafts){
      const input=host.querySelector('[data-water-draft="'+CSS.escape(draft.key)+'"]');
      if(input&&input.defaultValue===draft.base)input.value=draft.value;
    }
    restoreRenderContext(host,context);restoreWeekPosition();syncNav();renderedRoute='hoje';return;
  }
  if(!state.loaded){host.innerHTML=loadingView();syncNav();return;}
  if(!isRouteReady(state.route)){
    // Keep an already displayed Sources form during its refresh. Replacing it
    // with a loader would discard a chosen File before submission.
    if(state.route==='dados'&&renderedRoute==='dados'&&$('uploadForm'))applyUploadFeedback();
    else host.innerHTML=loadingView('Carregando esta área');
    syncNav();return;
  }
  // Store the displayed default pair once, before either field is edited.
  // Refreshes must preserve that pair even when one date becomes ambiguous.
  if(state.route==='analise'&&state.ui.reviewView==='interval'&&!state.ui.bodyIntervalStart&&!state.ui.bodyIntervalEnd){
    const initial=bodyIntervalModel(state.data,state.domainStatus,state.ui);
    if(initial.available){state.ui.bodyIntervalStart=initial.selection.start;state.ui.bodyIntervalEnd=initial.selection.end;}
  }
  const renderer=screenRenderers[state.route]||screenRenderers.hoje;
  const routeChanged=renderedRoute!==state.route;
  const selectedFile=!routeChanged&&state.route==='dados'&&!state.ui.uploadFeedback&&state.ui.uploadFileOwner&&state.ui.uploadFileOwner===state.session?.user?.id?$('uploadFile'):null;
  // Depth controls can render the destination before a pending route render.
  // Preserve that live workspace, including a keyboard-selected tab's focus.
  const context=routeChanged&&host.dataset.productLayoutRoute!==state.route?{openDisclosures:[],focus:null}:captureRenderContext(host);
  const query=!routeChanged&&state.route==='nutricao'&&host.querySelector('[data-fast-search]');
  const draft=query?{text:query.value,focus:query===document.activeElement,pos:query.selectionStart}:null;
  try{
    host.innerHTML=renderWithDiaries(renderer);host.dataset.productLayoutRoute=state.route;
    if(state.route==='nutricao'&&!fixtureMode){
      syncMealSearch(host,draft);
      if(pendingFoodSearch&&state.session){
        const opener=host.querySelector('[data-meal-open]:enabled');
        if(opener){
          pendingFoodSearch=false;
          // Skip the photo-first variant of the Nutrition options button.
          opener.mealPick={};
          try{opener.click();}finally{delete opener.mealPick;}
        }
      }
    }
  }
  catch(error){console.error(error);host.innerHTML='<div class="errorState"><b>Não foi possível abrir esta área.</b><span>Os outros dados continuam disponíveis. Tente atualizar ou abra outra aba.</span></div>';}
  if(state.route==='dados'&&dataInstallHelp)host.append(dataInstallHelp);
  if(selectedFile?.files?.length)$('uploadFile')?.replaceWith(selectedFile);
  applyControlState();mountEvidencePanels();collectReadingNotes(host,state.route);restoreRenderContext(host,context);
  const feedback=state.ui.uploadFeedback;
  if(feedback?.focusResult){
    feedback.focusResult=false;
    const message=state.route==='dados'?$('uploadMsg'):null;
    if(message){revealSection(message);message.focus({preventScroll:true});message.scrollIntoView({block:'nearest'});}
  }
  if(routeChanged)settleRouteScroll(state.route);
  if(state.route==='analise'&&state.ui.focusReport){
    const review=host.querySelector('#reportIntegratedReview');
    if(review){
      state.ui.focusReport=false;revealSection(review);
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(!review.isConnected)return;
        review.scrollIntoView({block:'start'});review.tabIndex=-1;review.focus({preventScroll:true});
      }));
    }
  }
  syncNav();renderedRoute=state.route;
}

function scheduleRender(){if(renderQueued)return;renderQueued=true;requestAnimationFrame(render);}
function applyControlState(){
  const values={trainingPeriod:state.ui.trainingPeriod,analysisPeriod:state.ui.analysisPeriod,timelinePeriod:state.ui.timelinePeriod,timelineYear:state.ui.timelineYear,timelineMonth:state.ui.timelineMonth,timelineDate:state.ui.timelineDate,timelineDomain:state.ui.timelineDomain,nutritionPeriod:state.ui.nutritionPeriod,nutritionYear:state.ui.nutritionYear,compareA:state.ui.compareA,compareB:state.ui.compareB,segmentalCompareDate:state.ui.segmentalCompareDate,collectionSelect:state.ui.selectedCollection,dataUploadStatus:state.ui.dataUploadStatus,dataUploadSource:state.ui.dataUploadSource};
  for(const[id,value]of Object.entries(values)){const el=$(id);if(el&&value!=null)el.value=value;}
}

async function refresh(){
  if(weeklyRoute()){
    setSync('Atualizando…');await refreshWeek(true);
    setSync(Object.values(state.week?.status||{}).includes('error')?'Atualização parcial':'Atualizado');return;
  }
  if(state.loading)return;
  setSync('Atualizando…');scheduleRender();
  await Promise.all([refreshData(state.route,setSync),...(state.session?[checkPolarConnection(),checkAutoExportConnection()]:[]),...(state.route==='dados'?[checkGoogleHealthConnection()]:[])]);
  scheduleRender();
}
async function updatePolarOnOpen(){const updated=await checkPolarConnection({syncOnOpen:true});if(updated){if(weeklyRoute())await refreshWeek(true);else await refreshData(state.route,setSync);}scheduleRender();}

export function uploadOutcomeMessage(result){
  const inspected=uploadStatusMessage(result?.upload_status,result?.source_type,result?.preview?.detected_format);
  if(inspected)return inspected;
  if(result?.processing==='review_required')return'Arquivo recebido e preservado. A leitura automática não terminou; ficou aguardando leitura segura.';
  if(result?.processing==='status_unknown')return'Arquivo recebido e preservado. Não foi possível atualizar o resultado da leitura agora; confira em Arquivos & fontes antes de reenviar.';
  return'Arquivo recebido. A leitura foi iniciada.';
}

export function uploadOutcomeMessageFromState(result){
  const id=String(result?.id||'');
  if(!id)return uploadOutcomeMessage(result);
  const upload=state.domainStatus.uploads==='error'?null:(state.data.uploads||[]).find(row=>String(row.id)===id);
  const previews=state.domainStatus.previews==='error'?[]:(state.data.previews||[]).filter(row=>String(row.upload_id)===id),preview=previews.length===1?previews[0]:null;
  const status=String(upload?.status||'').toLowerCase(),source=String(upload?.source_type||result?.source_type||'').toLowerCase();
  const message=isConfirmedFleuryUpload(upload,preview)?'Laudo recebido e conferido. Os resultados já estão no histórico; nenhum exame foi duplicado ou alterado.':uploadStatusMessage(status,source,preview?.detected_format||result?.preview?.detected_format)||uploadOutcomeMessage(result);
  return state.domainStatus.uploads==='error'||state.domainStatus.previews==='error'?`${message} O histórico de arquivos não pôde ser atualizado agora.`:message;
}

function uploadStatusMessage(status,source,detectedFormat){
  if(status==='imported'){
    if(source==='apple_health')return'Arquivo incorporado ao histórico. Dados com regra segura entraram; sono e outras métricas sem regra segura continuam separados aguardando conferência.';
    return'Arquivo incorporado ao histórico.';
  }
  if(status==='review_required'){
    const format=detectedFormat?` (${String(detectedFormat).toUpperCase()})`:'';
    return`Arquivo recebido e guardado${format}. Ainda não entrou nas análises e você não precisa revisar linha por linha.`;
  }
  if(status==='processed'&&source==='fleury'&&detectedFormat==='pdf')return'Arquivo recebido e guardado. A prévia do laudo está disponível no histórico de arquivos. Nenhum exame foi duplicado ou alterado.';
  if(status==='processed')return'Arquivo processado e guardado. O histórico de arquivos já registra a conclusão.';
  if(status==='rejected'||status==='failed')return'O arquivo foi guardado, mas não foi possível concluir o processamento. Para tentar novamente, envie outra versão do arquivo.';
  if(status==='uploaded'||status==='processing')return'Arquivo recebido e guardado. A leitura ainda está em andamento.';
  return null;
}

async function doLogin(){
  if(loginBusy)return;
  const button=$('loginBtn'),email=$('email').value.trim(),password=$('password').value;
  loginBusy=true;if(button){button.disabled=true;button.setAttribute('aria-busy','true');}$('loginMsg').textContent='Entrando…';
  try{await signIn(email,password);$('loginMsg').textContent='';showApp();setRoute(routeFromLocation());await loadCurrentRoute();scheduleRender();void updatePolarOnOpen();}
  catch(error){console.error(error);$('loginMsg').textContent='Não foi possível entrar. Confira e tente novamente.';}
  finally{loginBusy=false;if(button){button.disabled=false;button.removeAttribute('aria-busy');}}
}

function openTimelineTarget(button){
  const route=button.dataset.timelineRoute,kind=button.dataset.timelineKind,ref=button.dataset.timelineRef||'',date=button.dataset.timelineDate||'';
  if(kind==='workout'){setGlobalPeriod('all');state.ui.openWorkout=ref;state.ui.productTrainingView='session';}
  else if(kind==='body'){state.ui.selectedBodyDate=ref||date;}
  else if(kind==='nutrition'){
    setGlobalPeriod('all');
    const selection=nutritionTimelineSelection(state.data,state.domainStatus,button.dataset.timelineSource,date,ref);
    if(selection)Object.assign(state.ui,selection);
    else Object.assign(state.ui,{nutritionDate:date,nutritionYear:String(date).slice(0,4),nutritionMonth:String(date).slice(0,7),homeNutritionSource:'__unavailable_timeline_origin__',reportNutritionSource:'__unavailable_timeline_origin__'});
  }
  else if(kind==='labs'){state.ui.selectedCollection=ref;state.ui.labQuery='';}
  if(route)setRoute(route,{replace:false});
}

function bindStaticEvents(){
  bindSessionEditor({render:scheduleRender,onSaved:()=>{if(weeklyRoute())void refreshWeek(true);}});
  bindInsightLinks(state,localDay,render);
  // After receipt focus, WebKit may deliver the click to a non-interactive
  // wrapper inside the scroll host. Only recover stationary presses on the
  // two read-only file disclosures. Never forward taps on another control.
  let inventoryPress=null;
  document.addEventListener('pointerdown',event=>{
    const button=event.target.closest('#inventoryToggle, [data-disclosure="history-files"] > summary');
    inventoryPress=button&&event.isPrimary&&event.button===0
      ?{button,x:event.clientX,y:event.clientY,time:event.timeStamp}:null;
  },true);
  document.addEventListener('pointercancel',()=>{inventoryPress=null;},true);
  document.addEventListener('pointermove',event=>{
    if(inventoryPress&&Math.hypot(event.clientX-inventoryPress.x,event.clientY-inventoryPress.y)>8)inventoryPress=null;
  },true);
  document.addEventListener('click',async event=>{
    const dateAction=event.target.closest('[data-diary-step],[data-diary-open],[data-diary-today]');
    if(dateAction&&!fixtureMode){
      event.preventDefault();
      selectDiaryDay(dateAction.dataset.diaryOpen||(dateAction.hasAttribute('data-diary-today')?localDay():
        shift(state.ui.diaryDay||localDay(),Number(dateAction.dataset.diaryStep))));
      return;
    }
    if(handleGoalAction(event,render))return;
    if(event.target.closest('[data-guide-meal]')){document.querySelector('.dayIntake [data-meal-open]')?.click();return;}
    if(event.target.closest('[data-guide-water]')){document.querySelector('.wkWater [data-water-value="250"]')?.click();return;}
    if(event.target.closest('[data-open-training-plan]')){state.ui.productTrainingView='summary';setRoute('treinos',{replace:false});return;}
    const press=inventoryPress;inventoryPress=null;
    const retargeted=press?.button.isConnected&&event.timeStamp-press.time<800&&
      Math.hypot(event.clientX-press.x,event.clientY-press.y)<=8&&
      $('screenHost').contains(event.target)&&event.target.matches('div,section,details,main')&&
      !event.target.closest('button,a,input,textarea,label,select,summary,[role="button"],[contenteditable]');
    if(retargeted&&press.button.matches('summary')){
      // Keep native details keyboard behavior and recover only a lost tap on
      // the new outer archive row after the upload receipt loses focus.
      press.button.click();
      return;
    }
    const inventoryToggle=retargeted?press.button:event.target.closest('#inventoryToggle');
    if(inventoryToggle){
      const rows=$('inventoryRows');if(!rows)return;
      state.ui.inventoryVisible=rows.hidden;
      rows.hidden=!state.ui.inventoryVisible;
      inventoryToggle.setAttribute('aria-expanded',String(state.ui.inventoryVisible));
      return;
    }
    const mealButton=event.target.closest('[data-meal-edit],[data-meal-restore],[data-scan-meal],[data-snap-meal],[data-meal-open],[data-meal-add],[data-meal-choice],[data-meal-undo]');
    if(mealButton&&!fixtureMode){
      event.preventDefault();
      await mealAction(mealButton,entry=>diaryCommitted('mealEntries',entry,scheduleRender),render);
      return;
    }
    const waterButton=event.target.closest('[data-water-action]');
    if(waterButton&&weeklyRoute()){
      event.preventDefault();
      let action=waterButton.dataset.waterAction,raw=waterButton.dataset.waterValue;
      const edit=waterButton.closest('.wkWaterEdit'),input=edit?.querySelector('input[type=number]'),day=edit?.querySelector('[data-water-day]');
      if(day&&action!=='undo'&&!day.reportValidity())return;
      if(action==='custom'){action='add';raw={value:input.value,date:day.value};}
      else if(action==='add')raw={value:raw,date:waterButton.closest('[data-water-journal]')?.dataset.waterJournal};
      else if(action==='correct'||action==='undo')raw={id:waterButton.dataset.waterId,value:input?.value,date:day?.value};
      else if(action==='use_manual'||action==='use_imported')raw=waterButton.dataset.waterDate;
      // The operation now owns both fields. Reset only this draft before
      // rendering again, so unrelated edits are preserved and not replayed.
      const amount=Number(raw?.value);
      if(input&&(action==='undo'||Number.isInteger(amount)&&amount>0&&amount<=100000)){
        input.value=input.defaultValue;
        if(day)day.value=day.defaultValue;
      }
      await waterAction(action,raw,render,refreshWater);return;
    }
    const pane=event.target.closest('[data-week-pane]');
    if(pane){openWeek(pane.dataset.weekPane,pane.dataset.weekId);return;}
    if(event.target.closest('[data-week-back]')){
      if(canNavigateBack(history.state,location.pathname,'hoje'))history.back();
      else{state.ui.weekPane=null;state.ui.weekPeriod='7';render();void loadCurrentRoute();}
      return;
    }
    if(event.target.closest('[data-route-back]')){
      event.preventDefault();
      if(canNavigateBack(history.state,location.pathname,state.route))history.back();
      else setRoute(state.route==='timeline'?'dados':'hoje');
      return;
    }
    const overviewMetric=event.target.closest('[data-evolution-overview-metric]');if(overviewMetric){state.ui.evolutionOverviewMetric=overviewMetric.dataset.evolutionOverviewMetric;state.ui.evolutionOverviewPoint=null;render();return;}
    const overviewPeriod=event.target.closest('[data-evolution-period]');if(overviewPeriod){state.ui.evolutionOverviewPeriod=overviewPeriod.dataset.evolutionPeriod;state.ui.evolutionOverviewPoint=null;render();return;}
    const overviewPoint=event.target.closest('[data-evolution-point]');if(overviewPoint){event.preventDefault();state.ui.evolutionOverviewPoint=overviewPoint.dataset.evolutionPoint;render();return;}
    const overviewBody=event.target.closest('[data-evolution-body]');if(overviewBody){state.ui.productCompositionRecord=overviewBody.dataset.evolutionBody;setRoute('bio',{replace:false});return;}
    const overviewExercise=event.target.closest('[data-evolution-exercise]');if(overviewExercise){state.ui.productExerciseId=overviewExercise.dataset.evolutionExercise;state.ui.productExercisePage=1;state.ui.productExerciseUnit=null;state.ui.productTrainingView='exercise';setRoute('treinos',{replace:false});return;}
    if(event.target.closest('[data-evolution-training]')){state.ui.productTrainingView='progress';setRoute('treinos',{replace:false});return;}
    const calendarSourceJump=event.target.closest('[data-calendar-source-jump]');
    if(calendarSourceJump&&['energy','protein','carbs','fat','fiber'].includes(calendarSourceJump.dataset.calendarSourceJump)){
      const picker=document.getElementById(`calendar-source-${calendarSourceJump.dataset.calendarSourceJump}`);
      if(picker){for(let parent=picker.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;picker.scrollIntoView({block:'center'});picker.focus({preventScroll:true});}
      return;
    }
    const registration=event.target.closest('button[data-register-protocol]');
    if(registration){event.preventDefault();await handleProtocolRegistration(registration,refresh,scheduleRender);return;}
    const reminder=event.target.closest('[data-collection-reminder]');
    if(reminder){event.preventDefault();downloadCollectionReminder(reminder);return;}
    const storyShare=event.target.closest('[data-story-share]');
    if(storyShare){event.preventDefault();void shareWeeklyStory(storyShare);return;}
    const calendarPrint=event.target.closest('[data-calendar-print]');if(calendarPrint){renderWithDiaries(()=>printCalendarReport(state.data,state.domainStatus,state.ui,undefined,{summary:calendarPrint.dataset.calendarPrint==='summary',story:calendarPrint.dataset.calendarPrint==='story'}));return;}
    const calendarChart=event.target.closest('[data-calendar-chart]');if(calendarChart&&['energy','protein','carbs','fat','fiber'].includes(calendarChart.dataset.calendarChart)){state.ui.calendarReportChart=calendarChart.dataset.calendarChart;render();return;}
    const calendarMode=event.target.closest('[data-calendar-mode]');if(calendarMode){const patch=updateCalendarReportSelection(state.ui,'mode',calendarMode.dataset.calendarMode);if(patch)Object.assign(state.ui,patch);render();return;}
    const calendarStep=event.target.closest('[data-calendar-step]');if(calendarStep&&!calendarStep.disabled){const patch=updateCalendarReportSelection(state.ui,'step',calendarStep.dataset.calendarStep);if(patch)Object.assign(state.ui,patch);render();return;}
    const archiveOpen=event.target.closest('[data-nutrition-archive-open]');
    if(archiveOpen){
      const archive=renderWithDiaries(()=>nutritionArchiveModel(state.data,state.domainStatus,state.ui)),key=archiveOpen.dataset.nutritionArchiveOpen,date=archiveOpen.dataset.nutritionArchiveDate,source=archive.sources.find(item=>item.key===key);
      if(source?.dates.includes(date)){
        Object.assign(state.ui,nutritionArchiveSelection(archive,'source',key),nutritionArchiveSelection(archive,'date',date));
        if(archiveOpen.dataset.nutritionArchiveRoute==='nutricao'){setRoute('nutricao',{replace:false});return;}
      }
      render();return;
    }

    const planRetrospective=event.target.closest('[data-plan-retrospective]');
    if(planRetrospective){state.ui.nutritionPlanRetrospective=planRetrospective.dataset.planRetrospective==='true';render();return;}
    const dashboardMode=event.target.closest('[data-dashboard-mode]');
    if(dashboardMode){state.ui.dashboardMode=dashboardMode.dataset.dashboardMode;render();return;}
    const dashboardChart=event.target.closest('[data-dashboard-chart]');
    if(dashboardChart){const box=dashboardChart.getBoundingClientRect(),start=dashboardChart.dataset.start,end=dashboardChart.dataset.end;const span=Math.round((Date.parse(end)-Date.parse(start))/86400000),fraction=Math.min(1,Math.max(0,((event.clientX-box.left)/box.width*286-5)/276));state.ui.dashboardMode='day';state.ui.dashboardDate=event.detail===0?dashboardChart.dataset.last:new Date(Date.parse(start)+Math.round(fraction*span)*86400000).toISOString().slice(0,10);render();document.getElementById('dashboard-date')?.focus({preventScroll:true});resetRouteScroll();return;}
    const dashboardDay=event.target.closest('[data-dashboard-day]');
    if(dashboardDay){state.ui.dashboardMode='day';state.ui.dashboardDate=dashboardDay.dataset.dashboardDay;render();document.getElementById('dashboard-date')?.focus({preventScroll:true});resetRouteScroll();return;}
    const dashboardChange=event.target.closest('[data-dashboard-change]');
    if(dashboardChange){
      const action=dashboardChangeAction(dashboardChange.dataset.dashboardChange,state.data,state.domainStatus,state.ui);
      if(action){Object.assign(state.ui,action.ui);setRoute(action.route,{replace:false});}else render();
      return;
    }
    if(event.target.closest('[data-lab-clear-asof]')){state.ui.productLabAsOf=null;render();return;}
    const dashboardLab=event.target.closest('[data-dashboard-lab]');
    if(dashboardLab){try{state.ui.productLabAsOf=null;Object.assign(state.ui,JSON.parse(dashboardLab.dataset.dashboardLab));}catch{event.preventDefault();return;}}
    const haeCheck=event.target.closest('[data-hae-check]');
    if(haeCheck){haeCheck.disabled=true;await checkAutoExportConnection();if(state.autoExportConnection?.received)await refreshData(state.route,setSync);scheduleRender();return;}
    const haeAction=event.target.closest('[data-hae-action]');
    if(haeAction){haeAction.disabled=true;await actOnAutoExport(haeAction.dataset.haeAction);scheduleRender();return;}
    const haeCopy=event.target.closest('[data-hae-copy]');
    if(haeCopy){await copyAutoExport(haeCopy.dataset.haeCopy);scheduleRender();return;}
    const googleHealthAction=event.target.closest('[data-google-health-action]');
    if(googleHealthAction){
      const card=googleHealthAction.closest('[data-google-health]');
      const period=['read-period','inspect-methods-period'].includes(googleHealthAction.dataset.googleHealthAction)?{
        from:card.querySelector('[data-google-health-from]')?.value,
        lastDay:card.querySelector('[data-google-health-through]')?.value
      }:undefined;
      const action=actOnGoogleHealth(googleHealthAction.dataset.googleHealthAction,period);
      scheduleRender();await action;scheduleRender();return;
    }
    const polarCheck=event.target.closest('[data-polar-check]');
    if(polarCheck){polarCheck.disabled=true;await checkPolarConnection();scheduleRender();return;}
    const polarAction=event.target.closest('[data-polar-action]');
    if(polarAction){polarAction.disabled=true;const updated=await actOnPolar(polarAction.dataset.polarAction);if(updated){if(weeklyRoute())await refreshWeek(true);else await refreshData(state.route,setSync);}scheduleRender();return;}
    if(event.target.closest('[data-reference-export]')){downloadReferencePeriodSummary();return;}
    if(event.target.closest('[data-home-refresh]:not(#refreshBtn)')){refresh();return;}
    const homeInsight=event.target.closest('[data-home-insight-details]');
    if(homeInsight){setGlobalPeriod(state.ui.homePeriod||'90');state.ui.reportLoadPage=1;const start=homeInsight.dataset.bodyStart,end=homeInsight.dataset.bodyEnd;if(start&&end&&start<end){state.ui.bodyIntervalStart=start;state.ui.bodyIntervalEnd=end;state.ui.reviewView='interval';}else{state.ui.reviewView='overview';}state.ui.focusReport=true;setRoute('analise',{replace:false});return;}
    if(event.target.closest('[data-home-consultation]')){setGlobalPeriod(state.ui.homePeriod||'90');state.ui.reviewView='consultation';state.ui.focusReport=true;setRoute('analise',{replace:false});return;}
    if(event.target.closest('[data-home-goals]')){const details=document.querySelector('.ltsGoalSettings');if(details){details.open=true;details.scrollIntoView({block:'start',behavior:'auto'});details.querySelector('input')?.focus({preventScroll:true});}return;}
    const homeWorkout=event.target.closest('[data-home-workout]');
    if(homeWorkout){
      state.ui.openWorkout=homeWorkout.dataset.homeWorkout;
      state.ui.productTrainingView=homeWorkout.hasAttribute('data-home-exercises')?'exercises':'session';
      state.ui.trainingReturnRoute='hoje';
      setRoute('treinos',{replace:false});
      return;
    }
    const homeLab=event.target.closest('[data-home-lab-marker]');
    if(homeLab){state.ui.reportLabMarker=homeLab.dataset.homeLabMarker;render();const detail=document.querySelector('.ltsEvolutionLabDetail');if(detail){detail.open=true;detail.scrollIntoView({block:'nearest'});}return;}
    const bodyMetric=event.target.closest('[data-home-body-metric],[data-overview-body-metric]');
    if(bodyMetric&&['fat_mass_kg','skeletal_muscle_mass_kg','weight_kg','body_fat_pct'].includes(bodyMetric.dataset.homeBodyMetric||bodyMetric.dataset.overviewBodyMetric)){state.ui.homeBodyMetric=bodyMetric.dataset.homeBodyMetric||bodyMetric.dataset.overviewBodyMetric;render();return;}
    const reportPage=event.target.closest('[data-report-page]');
    if(reportPage&&['reportLabPage','reportPolarPage','reportLoadPage','reviewDayPage'].includes(reportPage.dataset.reportPage)&&!reportPage.disabled){state.ui[reportPage.dataset.reportPage]=Math.max(1,Number(reportPage.dataset.page)||1);scheduleRender();return;}
    const reviewView=event.target.closest('[data-review-view]');
    if(reviewView&&['interval','overview','day','consultation'].includes(reviewView.dataset.reviewView)){state.ui.reviewView=reviewView.dataset.reviewView;scheduleRender();return;}
    const reviewDate=event.target.closest('[data-review-date]');
    if(reviewDate&&!reviewDate.disabled&&reviewDate.dataset.reviewDate){state.ui.reviewDate=reviewDate.dataset.reviewDate;state.ui.healthContextDate=state.ui.reviewDate;scheduleRender();return;}
    if(event.target.closest('[data-review-export]')){renderWithDiaries(downloadIntegratedSummary);return;}
    const sectionLink=event.target.closest('[data-report-section]');
    if(sectionLink){event.preventDefault();const section=document.getElementById(sectionLink.dataset.reportSection);if(section){for(let ancestor=section.parentElement;ancestor;ancestor=ancestor.parentElement){if(ancestor.tagName==='DETAILS')ancestor.open=true;}section.scrollIntoView({block:'start',behavior:'auto'});if(section.tagName!=='SUMMARY')section.tabIndex=-1;section.focus({preventScroll:true});}return;}
    const reportExercise=event.target.closest('[data-report-exercise]');
    if(reportExercise){state.ui.productExerciseId=reportExercise.dataset.reportExercise;state.ui.productExerciseUnit=reportExercise.dataset.reportLoadUnit;state.ui.productExercisePage=1;state.ui.productExercisePoint=null;state.ui.productTrainingView='exercise';setRoute('treinos');return;}
    const reportMarker=event.target.closest('[data-report-marker]');
    if(reportMarker){state.ui.reportLabMarker=reportMarker.dataset.reportMarker;state.ui.reportLabPoint=null;scheduleRender();return;}
    const backupButton=event.target.closest('#backupExportBtn');
    if(backupButton){
      const msg=$('backupExportMsg');backupButton.disabled=true;if(msg)msg.textContent='Preparando backup…';
      try{const result=await downloadStructuredBackup(text=>{if(msg)msg.textContent=text;setSync(text);});if(msg)msg.textContent=`Backup criado: ${result.filename}`;setSync('Atualizado');}
      catch(error){console.error(error);if(msg)msg.textContent='Não foi possível criar o backup agora.';setSync('Não foi possível criar o backup');}
      finally{backupButton.disabled=false;}
      return;
    }
    const sourceButton=event.target.closest('[data-source-upload]');
    if(sourceButton){if(state.ui.uploadFeedback?.busy)return;state.ui.uploadSource=sourceButton.dataset.sourceUpload;const select=$('uploadType');if(select)select.value=state.ui.uploadSource;revealSection($('uploadFile'))?.focus();return;}
    const timelineMore=event.target.closest('[data-timeline-more]');if(timelineMore){state.ui.timelineLimit=Number(state.ui.timelineLimit||50)+50;scheduleRender();return;}
    const timelineJump=event.target.closest('[data-timeline-jump]');if(timelineJump){openTimelineTarget(timelineJump);return;}
    const entryButton=event.target.closest('[data-entry]');if(entryButton?.dataset.entry){openEntry(entryButton.dataset.entry,entryButton.dataset.workoutPlanId);return;}
    const evidenceButton=event.target.closest('[data-evidence-route]');if(evidenceButton){event.preventDefault();setRoute(evidenceButton.dataset.evidenceRoute,{replace:false});return;}
    const trendPeriod=event.target.closest('button[data-trend-period]');
    if(trendPeriod&&state.route==='tendencias'){
      state.ui.trendPeriod=trendPeriod.dataset.trendPeriod;
      history.replaceState(history.state,'',state.ui.trendPeriod==='7'?'#tendencias':'#tendencias/'+state.ui.trendPeriod);
      render();
      document.getElementById('trendPeriod'+state.ui.trendPeriod)?.focus({preventScroll:true});
      return;
    }
    const homePeriod=event.target.closest('button[data-home-period]');if(homePeriod){event.preventDefault();setGlobalPeriod(homePeriod.dataset.homePeriod);render();return;}
    const periodButton=event.target.closest('button[data-period]');if(periodButton){
      event.preventDefault();
      if(periodButton.hasAttribute('data-nutrition-window'))state.ui.nutritionPeriod=periodButton.dataset.period;
      else setGlobalPeriod(periodButton.dataset.period);
      scheduleRender();return;
    }
    const homeMetric=event.target.closest('[data-home-metric]');if(homeMetric){event.preventDefault();state.ui.homeMetric=homeMetric.dataset.homeMetric;render();return;}
    const healthDate=event.target.closest('[data-health-date]');if(healthDate){event.preventDefault();state.ui.healthContextDate=healthDate.dataset.healthDate;scheduleRender();return;}
    if(event.target.closest('[data-current-meals]')){
      const journal=$('screenHost').querySelector('[data-meal-diary]');
      if(journal){
        journal.tabIndex=-1;
        journal.scrollIntoView({block:'start',behavior:'instant'});
        journal.focus({preventScroll:true});
      }
      return;
    }
    const routeButton=event.target.closest('[data-route]');
    if(routeButton){
      event.preventDefault();
      if(routeButton.dataset.route==='saude'&&!dashboardLab&&!routeButton.hasAttribute('data-study-lab-context')){
        Object.assign(state.ui,{productLabMarker:null,productLabCohort:null,productLabPoint:null,productLabQuery:'',
          productLabCollection:null,productLabPage:1,productLabAsOf:null,productLabPeriod:'all'});
      }
      if(weeklyRoute())history.replaceState({...history.state,week:weekContext()},'');if(routeButton.dataset.route==='hoje'){restoreDiaryDay(null);state.ui.weekPane=null;state.ui.weekPeriod='7';returnContext=null;}
      const destination=routeButton.dataset.route;
      if(destination==='tendencias'&&routeButton.dataset.trendsWindow)state.ui.trendPeriod=routeButton.dataset.trendsWindow;
      if(destination==='treinos'&&routeButton.closest('#primaryNav,#mobileNav')){
        state.ui.productTrainingView='summary';state.ui.openWorkout=null;
      }
      state.ui.sourceFocus=destination==='dados'&&routeButton.dataset.sourceFocus==='water'?'water':null;if(destination==='treinos')state.ui.trainingReturnRoute=routeButton.dataset.returnRoute==='analise'?'analise':null;if(routeButton.hasAttribute('data-consume-training-return'))state.ui.trainingReturnRoute=null;setRoute(destination,{replace:false});return;}
    const metricButton=event.target.closest('[data-bio-metric]');if(metricButton){state.ui.bioMetric=metricButton.dataset.bioMetric;scheduleRender();return;}
    const bodyDate=event.target.closest('[data-body-date]');if(bodyDate){state.ui.selectedBodyDate=bodyDate.dataset.bodyDate;scheduleRender();return;}
    const evolutionMetric=event.target.closest('[data-evolution-metric]');if(evolutionMetric){state.ui.evolutionMetric=evolutionMetric.dataset.evolutionMetric;scheduleRender();return;}
    const segmentDate=event.target.closest('[data-segmental-date]');if(segmentDate){state.ui.segmentalDate=segmentDate.dataset.segmentalDate;scheduleRender();return;}
    const nutritionDate=event.target.closest('[data-nutrition-date]');if(nutritionDate){state.ui.nutritionDate=nutritionDate.dataset.nutritionDate;scheduleRender();return;}
    const nutritionYear=event.target.closest('[data-nutrition-year]');if(nutritionYear){setGlobalPeriod('all');state.ui.nutritionYear=nutritionYear.dataset.nutritionYear;state.ui.nutritionDate=null;scheduleRender();return;}
    const workoutButton=event.target.closest('[data-workout]');if(workoutButton){const id=workoutButton.dataset.workout;state.ui.openWorkout=state.ui.openWorkout===id?null:id;scheduleRender();return;}
    const exerciseButton=event.target.closest('[data-exercise]');if(exerciseButton){state.ui.selectedExercise=exerciseButton.dataset.exercise;scheduleRender();return;}
    const markerButton=event.target.closest('[data-marker]');if(markerButton){state.ui.selectedBiomarker=markerButton.dataset.marker;scheduleRender();return;}
  });

  document.addEventListener('keydown',event=>{if((event.key==='Enter'||event.key===' ')&&event.target.matches('[data-dashboard-chart]')){event.preventDefault();event.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));}});
  document.addEventListener('input',event=>{
    if(event.target.matches('[data-report-search]')){state.ui.reportLabQuery=event.target.value;state.ui.reportLabPage=1;scheduleRender();}
    if(event.target.id==='trainingQuery'){state.ui.trainingQuery=event.target.value;scheduleRender();}
    if(event.target.id==='exerciseQuery'){state.ui.exerciseQuery=event.target.value;scheduleRender();}
    if(event.target.id==='timelineQuery'){state.ui.timelineQuery=event.target.value;state.ui.timelineLimit=50;scheduleRender();}
    if(event.target.id==='labQuery'){state.ui.labQuery=event.target.value;scheduleRender();}
    if(event.target.id==='treatmentQuery'){state.ui.treatmentQuery=event.target.value;scheduleRender();}
  });

  document.addEventListener('change',event=>{
    if(event.target.hasAttribute('data-diary-date')){
      if(validDiaryDay(event.target.value))selectDiaryDay(event.target.value);
      else event.target.value=state.ui.diaryDay||localDay();
      return;
    }
    if(event.target.id==='uploadType'){if(!state.ui.uploadFeedback?.busy)state.ui.uploadSource=event.target.value;return;}
    if(event.target.id==='uploadFile'){
      if(!state.ui.uploadFeedback?.busy){state.ui.uploadFeedback=null;state.ui.uploadFileOwner=state.session?.user?.id||null;const message=$('uploadMsg');if(message)message.textContent='';document.querySelector('.uploadFeedbackFile')?.remove();}return;
    }
    if(event.target.hasAttribute('data-evolution-point-select')){state.ui.evolutionOverviewPoint=event.target.value;render();return;}
    if(event.target.hasAttribute('data-calendar-control')){const patch=updateCalendarReportSelection(state.ui,event.target.dataset.calendarControl,event.target.value);if(patch){Object.assign(state.ui,patch);render();}return;}
    if(event.target.hasAttribute('data-calendar-source')){state.ui.calendarReportSources={...(state.ui.calendarReportSources||{}),[event.target.dataset.calendarSource]:event.target.value};render();return;}
    if(event.target.hasAttribute('data-nutrition-archive-field')){
      const archive=renderWithDiaries(()=>nutritionArchiveModel(state.data,state.domainStatus,state.ui)),selection=nutritionArchiveSelection(archive,event.target.dataset.nutritionArchiveField,event.target.value);
      if(selection)Object.assign(state.ui,selection);
      render();return;
    }

    if(event.target.hasAttribute('data-week-period')&&Object.hasOwn(periods,event.target.value)){
      state.ui.weekPeriod=event.target.value;history.replaceState({...history.state,week:weekContext()},'');
      void refreshWeek();return;
    }
    if(event.target.hasAttribute('data-plan-food-source')){state.ui.nutritionPlanFoodSource=event.target.value;render();return;}
    if(event.target.hasAttribute('data-dashboard-period')){state.ui.dashboardPeriod=event.target.value;state.ui.dashboardMode='period';if(['30','90','all'].includes(event.target.value))setGlobalPeriod(event.target.value);render();return;}
    if(event.target.hasAttribute('data-dashboard-date')){const v=event.target.value;if(/^\d{4}-\d{2}-\d{2}$/.test(v)){state.ui.dashboardDate=v;state.ui.dashboardMode='day';render();}return;}
    if(event.target.hasAttribute('data-dashboard-source')){state.ui.dashboardSources={...(state.ui.dashboardSources||{}),[event.target.dataset.dashboardSource]:event.target.value};render();return;}
    if(event.target.hasAttribute('data-home-lab-select')){state.ui.homeLabKey=event.target.value;render();return;}
    if(event.target.hasAttribute('data-home-period-select')){setGlobalPeriod(event.target.value);render();return;}
    if(event.target.hasAttribute('data-overview-body-date')){state.ui.overviewBodyDate=event.target.value;render();return;}
    if(event.target.id==='nutritionDateProduct'){state.ui.nutritionDate=event.target.value;render();return;}
    if(['reportBodySource','reportNutritionSource','reviewWaterSource','reviewSleepSource','reportLabMarker','homeTrainingContext'].includes(event.target.dataset?.homeField)){state.ui[event.target.dataset.homeField]=event.target.value;if(event.target.dataset.homeField==='reportNutritionSource')state.ui.homeNutritionSource=event.target.value;render();return;}
    if(['bodyIntervalStart','bodyIntervalEnd'].includes(event.target.id)){state.ui[event.target.id]=event.target.value;render();return;}
    const reportFields=new Set(['reportBodySource','reportSegmentSource','reportRegion','reportSegmentMetric','reportLabMarker','reportLabPoint','reportRecoverySource','reportNutritionSource','reviewWaterSource','reviewSleepSource','reviewDate']);
    if(reportFields.has(event.target.dataset?.reportField)){state.ui[event.target.dataset.reportField]=event.target.value;if(event.target.dataset.reportField==='reportNutritionSource')state.ui.homeNutritionSource=event.target.value;if(event.target.dataset.reportField==='reportLabMarker')state.ui.reportLabPoint=null;if(event.target.dataset.reportField==='reviewDate')state.ui.healthContextDate=event.target.value;scheduleRender();return;}
    if(event.target.id==='healthContextDate'){state.ui.healthContextDate=event.target.value;state.ui.reviewDate=event.target.value;scheduleRender();}
    if(event.target.id==='homeLabMarker'){state.ui.homeLabMarker=event.target.value;scheduleRender();}
    if(event.target.id==='trainingPeriod'){setGlobalPeriod(event.target.value);scheduleRender();}
    if(event.target.id==='analysisPeriod'){setGlobalPeriod(event.target.value);state.ui.reportLabPage=1;state.ui.reportLoadPage=1;state.ui.reviewDayPage=1;state.ui.reportLabPoint=null;scheduleRender();}
    if(event.target.id==='timelinePeriod'){
      state.ui.timelinePeriod=event.target.value;state.ui.timelineLimit=50;state.ui.timelineMonth=null;state.ui.timelineDate=null;
      if(event.target.value!=='all')state.ui.timelineYear=null;
      scheduleRender();
    }
    if(event.target.id==='timelineYear'){state.ui.timelineYear=event.target.value;state.ui.timelineMonth='all';state.ui.timelineDate=null;state.ui.timelineLimit=50;scheduleRender();}
    if(event.target.id==='timelineMonth'){state.ui.timelineMonth=event.target.value;state.ui.timelineDate=null;state.ui.timelineLimit=50;scheduleRender();}
    if(event.target.id==='timelineDate'){state.ui.timelineDate=event.target.value||null;state.ui.timelineLimit=50;scheduleRender();}
    if(event.target.id==='timelineDomain'){state.ui.timelineDomain=event.target.value;state.ui.timelineLimit=50;scheduleRender();}
    if(event.target.id==='nutritionPeriod'){setGlobalPeriod(event.target.value);state.ui.nutritionDate=null;scheduleRender();}
    if(event.target.id==='nutritionYear'){state.ui.nutritionYear=event.target.value;state.ui.nutritionDate=null;scheduleRender();}
    if(event.target.id==='compareA'){state.ui.compareA=event.target.value;scheduleRender();}
    if(event.target.id==='compareB'){state.ui.compareB=event.target.value;scheduleRender();}
    if(event.target.id==='segmentalCompareDate'){state.ui.segmentalCompareDate=event.target.value;scheduleRender();}
    if(event.target.id==='collectionSelect'){state.ui.selectedCollection=event.target.value;scheduleRender();}
    if(event.target.id==='dataUploadStatus'){state.ui.dataUploadStatus=event.target.value;scheduleRender();}
    if(event.target.id==='dataUploadSource'){state.ui.dataUploadSource=event.target.value;scheduleRender();}
  });

  document.addEventListener('submit',async event=>{
    if(event.target.id==='confirmReferences'){
      event.preventDefault();
      const form=event.target,button=form.querySelector('button');
      if(button.disabled)return;
      button.disabled=true;
      form.querySelector('small').textContent='';
      try{
        if(await confirmReferences(form)){referenceDraft=null;form.closest('details').open=false;render();}
      }catch(error){
        const message=$('confirmReferences')?.querySelector('small');
        if(message)message.textContent=userFacingError(error,'Não foi possível confirmar. Atualize a tela e confira os valores.');
      }finally{
        const submit=$('confirmReferences')?.querySelector('button');
        if(submit)submit.disabled=false;
      }
      return;
    }
    if(event.target.id==='personalGoalsForm'){
      event.preventDefault();const form=event.target,button=form.querySelector('[type="submit"]'),msg=form.querySelector('#personalGoalsMessage');button.disabled=true;msg.textContent='Salvando metas…';
      try{await saveGoals(form);state.ui.personalGoalsMessage='Metas salvas. As comparações usam a versão vigente em cada data.';render();const details=document.querySelector('.ltsGoalSettings');if(details)details.open=true;}
      catch(error){console.error(error);msg.textContent=userFacingError(error,'Não foi possível salvar suas metas agora. Tente novamente.');button.disabled=false;}return;
    }
    if(event.target.id!=='uploadForm')return;event.preventDefault();
    if(state.ui.uploadFeedback?.busy)return;
    const file=$('uploadFile')?.files?.[0],type=$('uploadType')?.value||'other',userId=state.session?.user?.id;
    const feedback={busy:true,message:'Enviando…',filename:file?.name||'',source:type,focusResult:false};
    state.ui.uploadFeedback=feedback;scheduleRender();
    const current=()=>state.ui.uploadFeedback===feedback&&state.session?.user?.id===userId;
    let result;
    try{
      result=await uploadFile(file,type);
      if(!current())return;
      feedback.message=`${uploadOutcomeMessage(result)} Atualizando o histórico de arquivos…`;scheduleRender();
    }catch(error){
      console.error(error);if(!current())return;
      feedback.busy=false;feedback.focusResult=state.route==='dados';
      feedback.message=error?.originalPreserved===true?'Arquivo recebido e guardado. Não foi possível registrar sua leitura agora. O original foi preservado.':'Não foi possível enviar este arquivo agora. Selecione o arquivo para tentar novamente.';
      scheduleRender();return;
    }
    try{
      await refresh();
      if(current())feedback.message=uploadOutcomeMessageFromState(result);
    }catch(error){
      console.warn('upload_refresh_failed',error);
      if(current())feedback.message=`${uploadOutcomeMessage(result)} A tela não pôde ser atualizada agora.`;
    }finally{if(current()){feedback.busy=false;feedback.focusResult=state.route==='dados';scheduleRender();}}
  });

  $('refreshBtn').addEventListener('click',refresh);
  $('logoutBtn').addEventListener('click',async()=>{state.ui.uploadFeedback=null;state.ui.uploadFileOwner=null;const original=$('uploadFile');if(original)original.value='';await signOut();resetPolarConnection();resetAutoExportConnection();resetGoogleHealthConnection();state.loaded=false;state.data={};state.domainStatus={};showLogin();});
  $('closeMore').addEventListener('click',()=>$('moreSheet').classList.add('hidden'));
  $('moreSheet').addEventListener('click',e=>{if(e.target===$('moreSheet'))$('moreSheet').classList.add('hidden');});
  window.addEventListener('popstate',()=>{
    const c=history.state?.week;
    if(routeFromLocation()==='hoje'){
      restoreDiaryDay(c?.day);state.ui.weekPane=c?.pane||null;state.ui.weekPeriod=c?.period||'7';returnContext=c||null;++routeScrollRevision;
    }
    setRoute(routeFromLocation());
  });
  window.addEventListener('hashchange',()=>{const route=routeFromLocation();if(route!==state.route||linkedTrendPeriod()||linkedDiaryDay()||location.hash==='#buscar-alimento')setRoute(route);});
  window.addEventListener('online',()=>setSync(state.loaded?'Online':'Conectado'));
  window.addEventListener('offline',()=>setSync('Sem conexão'));
  window.matchMedia('(max-width:840px)').addEventListener('change',()=>{
    if(!fixtureMode&&state.route==='hoje')scheduleRender();
  });
}

const refreshWater=op=>diaryCommitted('waterEntries',op,scheduleRender);
async function boot(){
  watchDiaries(scheduleRender);
  if(!fixtureMode){
    setInterval(checkDailyResult,60000);
    document.addEventListener('visibilitychange',checkDailyResult);
    window.addEventListener('pageshow',checkDailyResult);
  }
  setupQuickWater({refreshWeek,refreshWater,render,scheduleRender,ensureRouteData,setRoute});
  bindStaticEvents();setupEntryController({onSaved:async()=>{
    // A new workout can affect the active day, Treinos and Tendências.
    // Drop the opposite projection so it cannot mask a confirmed save.
    if(weeklyRoute()){historyOwner=null;historyTask=null;}
    else clearWeek();
    await refresh();
  }});setupProgressPhotos();state.route=routeFromLocation();
  if(!fixtureMode){setGlobalPeriod('90');restoreDiaryDay(history.state?.week?.day);state.ui.weekPeriod=history.state?.week?.period||'7';state.ui.weekPane=history.state?.week?.pane||null;}
  try{const session=await restoreSession();if(!session){showLogin();}else{showApp();setRoute(state.route);void loadCurrentRoute().then(scheduleRender);void updatePolarOnOpen();}}
  catch(error){console.error(error);showLogin('Não foi possível restaurar sua sessão.');}
  $('loginBtn').addEventListener('click',doLogin);
  $('password').addEventListener('keydown',e=>{if(e.key==='Enter')doLogin();});
  window.dispatchEvent(new Event('lts-login-bound'));
  authSubscription=subscribeAuth(session=>{state.session=session;syncProgressPhotosSession();if(!session){state.ui.uploadFeedback=null;resetPolarConnection();resetAutoExportConnection();resetGoogleHealthConnection();state.loaded=false;state.data={};state.domainStatus={};showLogin();}});
}

window.addEventListener('beforeunload',()=>authSubscription?.unsubscribe?.());
boot();


