import {collectReadingNotes,revealSection} from './reading.js';
import {renderWithDiaries} from './diary-history.js';
import {state,fixtureMode,setGlobalPeriod} from './core.js';
import {isRouteReady} from './data-layer.js';
import {renderProductTraining} from './training-reference-v2.js';
import {renderProductHomeReference} from './home-reference.js';
import {renderProductComposition} from './composition-layout-v2.js';
import {renderProductLabs} from './labs-layout-v2.js';
import {renderRecoveryDepth} from './recovery-layout-v2.js';
import {syncQuickWater} from './quick-water.js';
import {syncMealSearch} from './native-meal.js';
import {renderProductNutrition} from './nutrition-product.js';

if(!fixtureMode){
  const renderers={hoje:renderProductHomeReference,treinos:renderProductTraining,bio:renderProductComposition,saude:renderProductLabs,analise:renderRecoveryDepth,nutricao:renderProductNutrition};
  const markers={hoje:'.ltsHomeReference',treinos:'.ltsTrainingReference',bio:'.ltsCompositionV2',saude:'.ltsLabsV2',analise:'.ltsRecoveryV2',nutricao:'.ltsNutritionProduct'};
  let applying=false,pollTimer=null,pollStarted=0,lastData=null,lastRoute=null;
  const route=()=>location.hash.replace(/^#/,'').split('/')[0]||state.route||'hoje';
  const pageFields=new Set(['productTrainingPage','productLabPage','productCompositionPage','productExercisePage']);
  const textFields=new Set(['productTrainingQuery','productLabQuery','productExerciseQuery']);
  const selectFields=new Set(['productTrainingYear','productLabCollection','productLabCohort','productLabMarkerSelect','productCompositionSource','productCompositionYear','productCompareA','productCompareB','productExerciseUnit','productLabPoint','productCompositionPoint','productExercisePoint']);
  function ownRouteAction(key){
    const action=document.getElementById('routeAction');if(!renderers[key]||!action)return;
    action.classList.add('hidden');action.setAttribute('aria-hidden','true');action.tabIndex=-1;
  }
  function capture(host){
    const focused=host.contains(document.activeElement)?document.activeElement:null;
    let start=null,end=null;try{start=focused?.selectionStart;end=focused?.selectionEnd;}catch{}
    return{top:host.scrollTop,id:focused?.id,start,end,disclosures:[...host.querySelectorAll('details[open][data-disclosure]')].map(d=>d.dataset.disclosure)};
  }
  function restore(host,context){
    for(const d of host.querySelectorAll('details[data-disclosure]'))d.open=context.disclosures.includes(d.dataset.disclosure);
    host.scrollTop=context.top;
    const el=context.id?document.getElementById(context.id):null;
    if(el){el.focus({preventScroll:true});try{if(context.start!=null)el.setSelectionRange(context.start,context.end);}catch{}}
  }
  function dataInputs(key){return[key,...Object.entries(state.data).flatMap(([k,v])=>[k,v]),JSON.stringify(state.domainStatus),JSON.stringify(state.errors)];}
  function dataChanged(next){return !lastData||next.length!==lastData.length||next.some((v,i)=>v!==lastData[i]);}
  function syncRouteChrome(key){document.body.dataset.productRoute=key;ownRouteAction(key);}
  function renderIntoHost(key,{force=false,scroll='preserve'}={}){
    syncRouteChrome(key);
    if(key==='hoje'&&state.ui.weekPane?.kind!=='legacy')return true;
    const renderer=renderers[key];if(!renderer)return true;
    const host=document.getElementById('screenHost');if(!host||!state.loaded||!isRouteReady(key))return false;
    const next=dataInputs(key);
    const alreadyOwned=Boolean(host.querySelector(markers[key]));
    if(!force&&alreadyOwned&&!dataChanged(next))return true;
    // main.js can already have rendered the new route before this compatibility
    // controller observes it. The live route marker, not this controller's stale
    // lastRoute, owns focus/disclosure context. Do not close a user's workspace.
    const context=alreadyOwned?capture(host):{top:0,id:null,disclosures:[]};
    applying=true;
    try{
      const input=key==='nutricao'&&host.querySelector('[data-fast-search]');
      const draft=input?{text:input.value,focus:input===document.activeElement,pos:input.selectionStart}:null;
      host.innerHTML=renderWithDiaries(renderer);host.dataset.productLayout='v2';host.dataset.productLayoutRoute=key;syncRouteChrome(key);
      collectReadingNotes(host,key);
      lastData=next;lastRoute=key;restore(host,context);
      if(key==='nutricao'){
        syncMealSearch(host,draft);
        // A secondary redraw replaces the buttons and the observed water total.
        syncQuickWater();
      }
      if(scroll==='top'){
        host.scrollTo({top:0,left:0,behavior:'auto'});
        host.querySelector('h1[tabindex]')?.focus({preventScroll:true});
      }else if(scroll!=='preserve')revealSection(host.querySelector(scroll))?.scrollIntoView({block:'start',behavior:'auto'});
      return true;
    }catch(error){console.error('product-layout-v2 render failed',error?.name||'Error');return false;}
    finally{applying=false;}
  }
  const apply=()=>applying||!state.loaded?false:renderIntoHost(route());
  function settle(){
    const key=route();syncRouteChrome(key);
    if(pollTimer)clearInterval(pollTimer);pollStarted=Date.now();apply();
    pollTimer=setInterval(()=>{apply();if(Date.now()-pollStarted>30000){clearInterval(pollTimer);pollTimer=null;}},250);
  }
  const redraw=scroll=>renderIntoHost(route(),{force:true,scroll:scroll||'preserve'});
  function selectMarker(value){
    state.ui.productLabMarker=value||null;state.ui.productLabCohort=null;state.ui.productLabPage=1;state.ui.productLabPoint=null;
    if(!value){redraw('top');return;}
    // A collection card can select another marker while a search is active.
    const options=document.getElementById('productLabMarkerSelect')?.options||[];
    if(state.ui.productLabQuery&&![...options].some(option=>option.value===value))state.ui.productLabQuery='';
    if(redraw('.ltsLabsHero'))document.querySelector('#screenHost .ltsLabsHeroTop')?.focus({preventScroll:true});
  }
  function fieldChanged(target){
    const key=target.dataset.depthField;
    if(!textFields.has(key)&&!selectFields.has(key))return;
    const value=target.value;
    if(key==='productLabMarkerSelect'){selectMarker(value);return;}
    state.ui[key]=value;
    if(key==='productTrainingQuery'||key==='productTrainingYear')state.ui.productTrainingPage=1;
    if(key==='productCompositionYear')state.ui.productCompositionPage=1;
    if(key==='productLabCohort')state.ui.productLabPoint=null;
    if(key==='productCompositionSource'){state.ui.productCompositionPoint=null;state.ui.productCompareA=null;state.ui.productCompareB=null;}
    if(key==='productExerciseUnit')state.ui.productExercisePoint=null;
    redraw();
  }
  function boot(){
    const host=document.getElementById('screenHost');if(!host){setTimeout(boot,80);return;}
    // main.js owns canonical rendering. Depth controls redraw explicitly; no DOM rewrite observer.
    window.addEventListener('hashchange',settle);window.addEventListener('online',settle);
    document.addEventListener('keydown',event=>{
      const tab=event.target.closest('[role="tab"][data-depth-training-view]');
      if(!tab||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      const tabs=[...tab.closest('[role="tablist"]').querySelectorAll('[role="tab"]')],index=tabs.indexOf(tab);
      const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      event.preventDefault();tabs[next].click();
    });
    document.addEventListener('input',event=>{if(textFields.has(event.target.dataset?.depthField))fieldChanged(event.target);});
    document.addEventListener('change',event=>{
      const target=event.target;
      if(route()==='nutricao'&&target.hasAttribute('data-nutrition-plan-period')&&['7','30','60','90','6m','1y'].includes(target.value)){state.ui.nutritionPlanPeriod=target.value;redraw();return;}
      if(route()==='treinos'&&target.dataset?.trainingPlanControl){
        const key={week:'trainingPlanWeek',template:'trainingPlanTemplate',workout:'trainingPlanWorkout'}[target.dataset.trainingPlanControl];
        if(key){state.ui[key]=target.value;state.ui.trainingPlanLinks={};redraw();}return;
      }
      if(route()==='treinos'&&target.dataset?.trainingPlanMap){state.ui.trainingPlanLinks={...(state.ui.trainingPlanLinks||{}),[target.dataset.trainingPlanMap]:target.value};redraw();return;}
      if(selectFields.has(target.dataset?.depthField))fieldChanged(target);
    });
    document.addEventListener('click',event=>{
      const target=event.target instanceof Element?event.target:null;if(!target)return;
      const jump=target.closest('[data-ux-scroll]');if(jump&&['productCompositionHistory','productCompositionTrend','productLabsTrend','productLabsHistory','productLabsCollection','productLabsMarkers'].includes(jump.dataset.uxScroll)){const el=document.getElementById(jump.dataset.uxScroll);if(el){if(jump.matches('summary')&&jump.parentElement.open)return;event.preventDefault();revealSection(el);el.scrollIntoView({block:'start'});const heading=jump.dataset.uxScroll==='productLabsMarkers'?el.querySelector('input'):el.querySelector('h2');if(heading){if(heading.matches('h2'))heading.tabIndex=-1;heading.focus({preventScroll:true});}}return;}
      const metric=target.closest('[data-composition-metric]');
      if(metric&&route()==='bio'){state.ui.productCompositionMetric=metric.dataset.compositionMetric;state.ui.productCompositionPoint=null;redraw();return;}
      if(route()==='saude'&&target.closest('[data-lab-dismiss]')){selectMarker('');return;}
      const marker=target.closest('[data-lab-marker],[data-lab-summary-marker]');if(marker&&route()==='saude'){selectMarker(marker.dataset.labMarker||marker.dataset.labSummaryMarker);return;}
      const view=target.closest('[data-depth-training-view]');
      if(view){state.ui.productTrainingView=view.dataset.depthTrainingView;if(state.ui.productTrainingView==='summary')state.ui.openWorkout=null;redraw('top');if(view.getAttribute('role')==='tab')document.getElementById(view.id)?.focus({preventScroll:true});return;}
      const workout=target.closest('[data-depth-workout]');
      if(workout){state.ui.openWorkout=workout.dataset.depthWorkout;state.ui.productTrainingView='session';redraw('top');return;}
      const exercise=target.closest('[data-depth-exercise]');
      if(exercise){state.ui.productExerciseId=exercise.dataset.depthExercise;state.ui.productExerciseUnit=null;state.ui.productExercisePage=1;state.ui.productExercisePoint=null;state.ui.productTrainingView='exercise';redraw('top');return;}
      const record=target.closest('[data-depth-composition-record]');
      if(record){state.ui.productCompositionRecord=record.dataset.depthCompositionRecord;redraw('top');return;}
      if(target.closest('[data-depth-composition-back]')){state.ui.productCompositionRecord=null;redraw('#productCompositionHistory');return;}
      const page=target.closest('[data-depth-page]');
      if(page&&pageFields.has(page.dataset.depthPage)&&!page.disabled){state.ui[page.dataset.depthPage]=Math.max(1,Number(page.dataset.page)||1);redraw();return;}
      const period=target.closest('[data-depth-period]');
      if(period&&['productLabPeriod','productCompositionPeriod'].includes(period.dataset.depthPeriod)&&['30','90','365','all'].includes(period.dataset.value)){
        const key=period.dataset.depthPeriod;if(key==='productLabPeriod')state.ui.productLabAsOf=null;state.ui[key]=period.dataset.value;state.ui[key.replace('Period','Point')]=null;redraw();return;
      }
      if(target.closest('[data-depth-clear="training"]')){state.ui.productTrainingQuery='';state.ui.productTrainingYear='all';state.ui.productTrainingPage=1;redraw();return;}
      const nav=target.closest('[data-route]');
      if(nav?.dataset.route==='bio')state.ui.productCompositionRecord=null;
      if(target.closest('[data-workout],[data-route],[data-entry],[data-timeline-jump],#refreshBtn'))settle();
    });
    settle();
  }
  boot();
}
