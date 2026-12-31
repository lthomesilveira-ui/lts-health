import {protectHealthRecords} from './native-diary-auth.mjs';
import {webkit} from 'playwright';
import {auditIntegratedDashboard} from './real-auth-dashboard-checks.mjs';

// Uses the existing one-time owner audit session against the public app.
// Authentication state and observations stay in memory. Only fixed case names,
// booleans and layout dimensions enter logs; screenshots use the encrypted path.
const ready={hoje:'[data-health-dashboard]',treinos:'.ltsTrainingV2',saude:'.ltsLabsV2',nutricao:'.ltsNutritionProduct',dados:'[data-health-auto-export]'};
const requireCheck=(ok,stage,checks)=>{if(!ok){const error=new Error('Owner browser flow failed; private observations withheld');error.auditCode=`owner-flow-${stage}`;error.flowChecks=checks;throw error;}};

async function geometry(page){
 const checks=await page.evaluate(()=>{
  const host=document.querySelector('#screenHost');
  const controls=[...document.querySelectorAll('.healthMetricValue strong,.healthMetricValue>span,.healthCoverage,.healthControls select,.ltsPointReadout p,.ltsRefSetTable')].filter(el=>el.getBoundingClientRect().width>0);
  const components={};
  for(const [name,selector]of Object.entries({labPage:'.ltsLabsV2',labMarker:'#productLabMarkerSelect',labCohort:'#productLabCohort',labPoint:'#productLabPoint',labTrend:'#productLabsTrend',labSourceLabel:'#productLabsTrend>.ltsSourceSelect',labChart:'#productLabsTrend>.ltsLabsChart',labMethod:'.ltsLabSeriesDetails',labMethodSummary:'.ltsLabSeriesDetails>summary',labAxis:'.ltsLabTrendPlot .ltsDepthAxis',labHeading:'#productLabsTrend .ltsSectionHead',labTitle:'#productLabsTrend h2',labDelta:'.ltsLabDelta',labNote:'#productLabsTrend>.ltsDepthNote',labHistory:'#productLabsHistory',labCollection:'#productLabsCollection',labContext:'.ltsLabSeriesContext',labHistoryRow:'.ltsLabsHistoryRow',labRail:'.ltsLabsMarkerRail',labPlot:'.ltsLabTrendPlot',labSvg:'.ltsLabTrendPlot .ltsDepthPlot svg',labPlotGrid:'.ltsLabTrendPlot .ltsDepthPlot',labEndpoints:'.ltsLabEndpoints',labLegend:'.ltsLabReferenceLegend',labLegendContent:'.ltsLabReferenceLegend>div',labReadout:'.ltsPointReadout'})){
   const nodes=[...document.querySelectorAll(selector)];
   components[name+'Width']=Math.max(0,...nodes.map(el=>el.getBoundingClientRect().width));
   components[name+'Right']=Math.max(0,...nodes.map(el=>el.getBoundingClientRect().right));
   components[name+'Scroll']=Math.max(0,...nodes.map(el=>el.scrollWidth));
  }
  // Diagnostic style probes never change pass/fail: each is removed before
  // measuring the original layout and before capturing any evidence.
  const probes={};
  if(host&&host.scrollWidth>host.clientWidth+1)for(const [name,css]of Object.entries({sourceDefiniteWidthProbe:'.ltsLabsV2 #productLabsTrend>.ltsSourceSelect{width:100%;min-width:0;max-width:100%;box-sizing:border-box}',nativeMenuAppearanceProbe:'.ltsLabsV2 #productLabCohort{appearance:none;-webkit-appearance:none}',nativeMenuBoundsProbe:'.ltsLabsV2 #productLabCohort{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',nativeMenuCombinedProbe:'.ltsLabsV2 #productLabCohort{appearance:none;-webkit-appearance:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',sourceLabelShrinkProbe:'.ltsLabsV2 #productLabsTrend>.ltsSourceSelect{min-width:0;max-width:100%}',chartShrinkProbe:'.ltsLabsV2 #productLabsTrend>.ltsLabsChart{min-width:0;max-width:100%;box-sizing:border-box}',closedMethodProbe:'.ltsLabsV2 .ltsLabSeriesDetails:not([open])>:not(summary){display:none}',headingShrinkProbe:'.ltsLabsV2 #productLabsTrend .ltsSectionHead>*{min-width:0;max-width:100%}.ltsLabsV2 #productLabsTrend h2{white-space:normal;overflow-wrap:anywhere}',legendShrinkProbe:'.ltsLabsV2 .ltsLabReferenceLegend>div{min-width:0}',svgShrinkProbe:'.ltsLabsV2 .ltsLabTrendPlot .ltsDepthPlot svg{min-width:0;max-width:100%;display:block}',readoutShrinkProbe:'.ltsLabsV2 .ltsPointReadout{min-width:0}',plotChildrenShrinkProbe:'.ltsLabsV2 .ltsLabTrendPlot>*{min-width:0;max-width:100%;overflow-wrap:anywhere}'})){
   const style=document.createElement('style');style.textContent=css;document.head.append(style);probes[name]=host.scrollWidth<=host.clientWidth+1;style.remove();
  }
  return {...components,...probes,sourceMaxWidthDeclared:getComputedStyle(document.querySelector('#productLabsTrend>.ltsSourceSelect')||document.body).maxWidth==='100%',documentFits:document.documentElement.scrollWidth<=innerWidth+1,hostFits:!host||host.scrollWidth<=host.clientWidth+1,
   fontsReadable:controls.every(el=>parseFloat(getComputedStyle(el).fontSize)>=10.5),minimumFont:controls.length?Math.min(...controls.map(el=>parseFloat(getComputedStyle(el).fontSize))):null,
   documentWidth:document.documentElement.scrollWidth,viewportWidth:innerWidth,hostWidth:host?.clientWidth??0,hostScrollWidth:host?.scrollWidth??0};
 });
 requireCheck(checks.documentFits&&checks.hostFits&&checks.fontsReadable,'geometry',checks);
}

async function runSurface(page,{label,mobile,appUrl,evidenceDir,owner,expectedBuild}){
 const report=[],activate=locator=>mobile?locator.tap():locator.click();
 // Pinned Playwright polling does not await async predicates. Import once,
 // then poll the actual state and DOM synchronously.
 await page.evaluate(async()=>{
  const {state,fmtNum}=await import('./src/core.js'),{isRouteReady}=await import('./src/data-layer.js'),{healthDashboardModel}=await import('./src/health-dashboard-model.js');
  const {withMeals}=await import('./src/native-meal-model.js');
  const journalDashboard=(data,status,ui)=>healthDashboardModel(status.mealEntries==='ready'?withMeals(data):data,status,ui);
  window.__ownerBrowserAudit={state,fmtNum,isRouteReady,healthDashboardModel:journalDashboard};
 });
 const revealReading=async key=>{
  const details=page.locator('details[data-disclosure="'+key+'"]');
  await details.locator(':scope > summary').waitFor();
  if(!await details.evaluate(node=>node.open))await activate(details.locator(':scope > summary'));
 };
 const visit=async route=>{
  const nav=mobile?'#mobileNav':'#primaryNav',direct=page.locator(`${nav} [data-route="${route}"]`);
  if(await direct.count())await activate(direct);
  else{await activate(page.locator(`${nav} [data-route="mais"]`));await page.waitForSelector('#moreSheet:not(.hidden)');await activate(page.locator(`#moreSheet [data-route="${route}"]`));}
  if(route==='hoje')await activate(page.locator('[data-week-pane="legacy"]'));
  await page.waitForFunction(({route,selector})=>{
   const {state,isRouteReady}=window.__ownerBrowserAudit;
   return state.loaded&&isRouteReady(route)&&state.route===route&&location.hash===`#${route}`&&document.body.dataset.productRoute===route&&Boolean(document.querySelector(selector))&&!document.querySelector('#screenHost .loadingState');
  },{route,selector:ready[route]});
 };
 requireCheck(await page.evaluate(async expected=>{const {state,fixtureMode}=await import('./src/core.js');return !fixtureMode&&state.session?.user?.id===expected;},owner),'auth');

 const cases={
  home:async()=>{
   await visit('hoje');
   for(const period of ['30','90','30']){
    await activate(page.locator('[data-dashboard-mode="period"]'));
    await page.locator('#dashboard-period').selectOption(period);
    await page.waitForFunction(period=>{
     const {state,fmtNum,healthDashboardModel}=window.__ownerBrowserAudit;
     const model=healthDashboardModel(state.data,state.domainStatus,state.ui);
     return state.ui.dashboardPeriod===period&&model.mode==='period'&&document.querySelector('#dashboard-period')?.value===period&&
      model.metrics.every(metric=>{
       const card=document.querySelector(`[data-dashboard-card="${metric.key}"]`),chart=card?.querySelector('.healthSpark');
       const points=(metric.points||[]).filter(point=>point.value!=null&&typeof point.value!=='boolean'&&String(point.value).trim()!==''&&Number.isFinite(Number(point.value)));
       const plotted=[...card?.querySelectorAll('.healthSpark [data-dashboard-day]')||[]];
       const chartMatches=points.length?Boolean(chart&&chart.dataset.start===model.bounds.start&&chart.dataset.end===model.bounds.end&&plotted.length===points.length&&plotted.every((node,index)=>node.dataset.dashboardDay===points[index].date)&&[...chart.querySelectorAll('circle')].every(node=>Number.isFinite(Number(node.getAttribute('cx')))&&Number.isFinite(Number(node.getAttribute('cy')))&&Number(node.getAttribute('cx'))>=0&&Number(node.getAttribute('cx'))<=286&&Number(node.getAttribute('cy'))>=0&&Number(node.getAttribute('cy'))<=68)):!chart;
       return chartMatches&&card?.querySelector('.healthMetricValue strong')?.textContent===(metric.value==null?'—':fmtNum(metric.value,metric.key==='sleep'?1:0));
      });
    },period);
    await geometry(page);
    await page.screenshot({path:`${evidenceDir}/owner-${label}-home-${period}.png`,fullPage:true});
   }
   // The published import map routes Home to the integrated dashboard. Reuse
   // its established source/coverage audit, rather than the retired renderer.
   let phase='initial',reading={};
   try{await auditIntegratedDashboard(page,{expectedBuild,onPhase:value=>{phase=value;},onCheck:value=>{reading=value;}});}
   catch(error){requireCheck(false,'home',{...reading,...(error?.auditDiagnostics||{}),['dashboard_'+phase]:false});}

  },
  workout:async()=>{
   await visit('treinos');await activate(page.locator('.ltsRefTrainTabs [data-depth-training-view="history"]'));
   await activate(page.locator('[data-depth-clear="training"]'));
   const target=await page.evaluate(async()=>{
    const {state,sb,workoutRows,exercisesFor,setsFor}=await import('./src/core.js');
    const row=workoutRows().find(w=>exercisesFor(w).some(e=>setsFor(e).length));if(!row)return null;
    const [exercises,sets]=await Promise.all([
     sb.from('health_workout_exercises').select('source_record_id').eq('workout_source_record_id',row.source_record_id),
     sb.from('health_workout_sets').select('source_record_id').eq('workout_source_record_id',row.source_record_id)
    ]);
    if(exercises.error||sets.error)return null;
    const expectedExercises=exercisesFor(row),expectedSets=expectedExercises.flatMap(setsFor);
    if(exercises.data.length!==expectedExercises.length||sets.data.length!==expectedSets.length)return null;
    return{id:row.source_record_id,exercises:exercises.data.length,sets:sets.data.length};
   });
   requireCheck(target&&target.sets>0,'workout');
   let selected=page.locator(`[data-depth-workout=${JSON.stringify(target.id)}]`);
   for(let attempt=0;!(await selected.count())&&attempt<100;attempt++){
    const next=page.locator('[data-depth-page="productTrainingPage"]').last();if(await next.isDisabled())break;await activate(next);
   }
   requireCheck(await selected.count()===1,'workout');
   const before=await page.evaluate(async()=>{const {state}=await import('./src/core.js');return JSON.stringify([state.ui.productTrainingPage||1,state.ui.productTrainingYear||'all',state.ui.productTrainingQuery||'']);});
   await activate(selected);await page.waitForFunction(id=>document.querySelector('.ltsTrainingV2')?.dataset.workoutId===id,target.id);
   await activate(page.locator('.ltsRefTrainTabs [data-depth-training-view="exercises"]'));
   await page.waitForSelector('.ltsRefExerciseCard .ltsRefSetTable');
   requireCheck(await page.locator('.ltsRefExerciseCard').count()===target.exercises&&await page.locator('.ltsRefExerciseCard .ltsRefSetTable>div:not(.ltsRefSetEmpty)').count()===target.sets,'workout');
   await geometry(page);await page.screenshot({path:`${evidenceDir}/owner-${label}-workout-series.png`,fullPage:true});
   await activate(page.locator('.ltsRefTrainTabs [data-depth-training-view="history"]'));
   const returned=await page.evaluate(async before=>{
    const {state}=await import('./src/core.js');
    return state.route==='treinos'&&document.querySelector('.ltsTrainingV2')?.dataset.trainingView==='history'&&
     JSON.stringify([state.ui.productTrainingPage||1,state.ui.productTrainingYear||'all',state.ui.productTrainingQuery||''])===before;
   },before);
   requireCheck(returned,'workout-return');
   requireCheck(await page.locator(`[data-depth-workout=${JSON.stringify(target.id)}]`).count()===1,'workout-return');
  },
  labs:async()=>{
   await visit('saude');
   if(await page.locator('[data-lab-clear-asof]').count())await activate(page.locator('[data-lab-clear-asof]'));
   await page.locator('#productLabQuery').fill('');await activate(page.locator('[data-depth-period="productLabPeriod"][data-value="all"]'));
   const target=await page.evaluate(async()=>{
    const {state}=await import('./src/core.js');const {labGroups,labCohorts,labChartModel,labResultText}=await import('./src/labs-layout-v2.js');
    for(const group of labGroups(state.data.labs))for(const cohort of labCohorts(group)){
     const points=labChartModel(cohort).points;if(points.length<2)continue;
     return{marker:group.key,cohort:cohort.key,index:0,date:points[0].date,value:points[0].value,unit:cohort.unit,origin:cohort.origin||'Não informado',method:cohort.method||'Não informado',raw:labResultText(points[0].row)};
    }return null;
   });
   requireCheck(Boolean(target),'labs');await page.locator('#productLabMarkerSelect').selectOption(target.marker);
   await page.locator('#productLabCohort').selectOption(target.cohort);await page.locator('#productLabPoint').selectOption(String(target.index));
   await page.waitForFunction(expected=>document.querySelector('.ltsPointReadout p > b')?.textContent===expected,`${Number(target.value).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:20})} ${target.unit}`);
   const exact=await page.locator('.ltsPointReadout').evaluate((node,target)=>node.textContent.includes(target.date.split('-').reverse().join('/'))&&[...node.querySelectorAll('span')].some(span=>span.textContent===`Resultado original: ${target.raw}`),target);
   requireCheck(exact,'labs');
   requireCheck(await page.locator('#productLabCohort').evaluate(el=>getComputedStyle(el).backgroundImage.includes('linear-gradient')),'labs');await geometry(page);
   await page.screenshot({path:`${evidenceDir}/owner-${label}-lab-point.png`,fullPage:true});
   await activate(page.locator('#productLabMethodDetails>summary'));
   const contextMatches=await page.locator('#productLabSeriesContext').evaluate((node,target)=>{
    const values=[...node.querySelectorAll('dd')].map(el=>el.textContent);
    return node.closest('details')?.open&&JSON.stringify(values)===JSON.stringify([target.origin,target.unit||'Não informada',target.method]);
   },target);
   requireCheck(contextMatches,'labs');await geometry(page);
   await page.screenshot({path:`${evidenceDir}/owner-${label}-lab-method.png`,fullPage:true});
  },
  water:async()=>{
   await visit('nutricao');
   await revealReading('nutrition-about');
   await revealReading('nutrition-water-history');
   const history=page.getByRole('region',{name:'Histórico de água por origem',exact:true});
   await history.waitFor();
   const matches=await page.evaluate(async()=>{
    const {state,fmtDate,fmtNum}=await import('./src/core.js');
    const {originalMyFitnessPalWater,latestIPhoneWaterDate}=await import('./src/water-source-review.js');
    const {diaryReadings}=await import('./src/week-model.js');
    const rows=state.data.sourceMetrics||[],archive=rows.filter(originalMyFitnessPalWater);
    const last=archive.sort((a,b)=>b.metric_date.localeCompare(a.metric_date))[0],phone=latestIPhoneWaterDate(rows);
    const panel=document.querySelector('[aria-label="Histórico de água por origem"]');
    const summary=panel?.querySelector('.ltsWaterArchiveSummary')?.innerText;
    const water=diaryReadings(state.data,state.domainStatus).metrics.water.today;
    const today=document.querySelector('[data-nutrition-water] .nvWaterSummary strong')?.innerText;
    return {waterPanel:Boolean(panel),waterAvailable:state.domainStatus.sourceMetrics==='ready',waterHistory:Boolean(last&&summary),
     waterCaption:Boolean(last&&summary?.includes(fmtDate(last.metric_date))&&(!phone||panel.innerText.includes(fmtDate(phone)))),
     waterValue:Boolean(last&&summary?.includes(fmtNum(last.value,0)+' mL')),
     waterAbsence:!document.querySelector('[data-disclosure="nutrition-period"],[data-disclosure="nutrition-trends"]'),
     waterToday:Boolean(today&&(water.ambiguous?/Conciliar|Sem total confirmado/.test(today):water.value>0?today.includes(fmtNum(water.value,0)):/Sem registro|Sem total|indisponível/i.test(today)))};
   });
   requireCheck(Object.values(matches).every(value=>value===true),'water',matches);await geometry(page);
   await history.scrollIntoViewIfNeeded();
   await page.screenshot({path:`${evidenceDir}/owner-${label}-water-history.png`,fullPage:true});
  },
  receipts:async()=>{
   await visit('dados');
   await revealReading('accounts');
   await page.waitForSelector('[data-google-health][aria-busy="false"]');
   const response=page.waitForResponse(response=>response.url().endsWith('/functions/v1/health-auto-export-connection')&&response.request().method()==='POST'&&response.request().postDataJSON()?.action==='status');
   await activate(page.locator('[data-hae-check]'));const received=await response;
   requireCheck(received.ok(),'receipts');const status=await received.json();
   await page.waitForFunction(status=>{
    const {state}=window.__ownerBrowserAudit;const actual=state.autoExportConnection;
    return actual?.status==='ready'&&['configured','received','last_received_at','last_metric_date','last_metric_count','last_water_date'].every(key=>JSON.stringify(actual[key]??null)===JSON.stringify(status[key]??null))&&!document.querySelector('[data-hae-check]')?.disabled;
   },status);
   const matches=await page.evaluate(async status=>{
    const {sb,fmtDate}=await import('./src/core.js');
    const [{data:google,error:googleError},{data:polar,error:polarError}]=await Promise.all([
     sb.functions.invoke('health-google-connection',{body:{action:'status'}}),sb.functions.invoke('health-polar-connection',{body:{action:'status'}})
    ]);
    if(googleError||polarError||typeof google?.configured!=='boolean'||typeof google.connected!=='boolean'||typeof polar?.configured!=='boolean'||typeof polar.connected!=='boolean')return false;
    const card=document.querySelector('[data-health-auto-export]'),gap=status.configured&&status.received&&status.last_metric_date&&(!status.last_water_date||status.last_water_date<status.last_metric_date);
    const expected=gap?'Água sem atualização':status.configured&&status.received?'Histórico disponível':status.configured?'Aguardando primeiro envio':'Ativação no iPhone pendente';
    if(card?.querySelector('.pill')?.textContent!==expected)return false;
    if(status.received&&(!card.textContent.includes(new Date(status.last_received_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))||!card.textContent.includes(fmtDate(status.last_metric_date))))return false;
    if(status.last_water_date&&!card.textContent.includes(fmtDate(status.last_water_date)))return false;
    if(gap&&!card.querySelector('.healthSourceCaution'))return false;
    const googleLabel=google.last_error==='authorization_expired'?'Autorização expirada':google.connected?'Conta autorizada':google.configured?'Conta não conectada':'Integração indisponível';
    const polarLabel=polar.connected?'Conta conectada':polar.configured?'Pronta para conectar':'Configuração pendente';
    const cards=[...document.querySelectorAll('[data-connections] .sourceStatus')];
    const polarCard=cards.find(card=>card.querySelector('.sourceStatusTop b')?.textContent==='Polar Flow');
    const mfpCard=cards.find(card=>card.querySelector('.sourceStatusTop b')?.textContent==='MyFitnessPal');
    return document.querySelector('[data-google-health] .pill')?.textContent===googleLabel&&polarCard?.querySelector('.pill')?.textContent===polarLabel&&mfpCard?.querySelector('.pill')?.textContent==='Pelo Saúde do iPhone'&&
     !document.querySelector('[data-disclosure="health-auto-export-setup"]')?.open&&!document.querySelector('input[aria-label="Chave privada do Health Auto Export"]');
   },status);
   requireCheck(matches,'integrations');
   const polarResponse=page.waitForResponse(response=>response.url().endsWith('/functions/v1/health-polar-connection')&&response.request().method()==='POST'&&response.request().postDataJSON()?.action==='status');
   await activate(page.locator('[data-polar-check]'));const polarReceived=await polarResponse;
   requireCheck(polarReceived.ok(),'integrations');const polarStatus=await polarReceived.json();
   await page.waitForFunction(expected=>{
    const actual=window.__ownerBrowserAudit.state.polarConnection;
    return actual?.status==='ready'&&actual.activity_authorized===expected.activity_authorized&&JSON.stringify(actual.activity_observations||[])===JSON.stringify(expected.activity_observations||[])&&!document.querySelector('[data-polar-check]')?.disabled;
   },polarStatus);
   if(polarStatus.activity_authorized===true&&polarStatus.activity_observations?.length){
    if(!await page.locator('[data-polar-activity] details').evaluate(element=>element.open))await activate(page.locator('[data-polar-activity] summary'));
    const activityMatches=await page.evaluate(async expected=>{
     const {fmtDate}=await import('./src/core.js'),panel=document.querySelector('[data-polar-activity]'),items=[...panel.querySelectorAll('li')];
     return panel.querySelector('details')?.open===true&&items.length===expected.length&&panel.textContent.includes('não são somadas às do iPhone')&&panel.textContent.includes('não comprovam o total de um dia completo')&&expected.every((row,index)=>{
      const text=items[index].textContent;
      return row.unit==='count'&&Number.isSafeInteger(row.observed_steps)&&row.observed_steps>=0&&row.coverage_verified===false&&row.sample_count>0&&text.includes(fmtDate(row.date))&&text.includes(`${row.observed_steps.toLocaleString('pt-BR')} passos nas amostras`)&&text.includes(row.source_name)&&text.includes(`${row.sample_count} amostras`);
     });
    },polarStatus.activity_observations);
    requireCheck(activityMatches,'integrations');await geometry(page);
    await page.locator('[data-polar-activity]').scrollIntoViewIfNeeded();
    await page.screenshot({path:`${evidenceDir}/owner-${label}-polar-step-samples.png`,fullPage:true});
    console.log(`Authenticated Polar sample rendering verified on ${label}; no health observations logged.`);
   }
   await geometry(page);
   await page.locator('[data-health-auto-export]').scrollIntoViewIfNeeded();
   await page.screenshot({path:`${evidenceDir}/owner-${label}-receipt-states.png`,fullPage:true});
  }
 };
 for(const [name,operation]of Object.entries(cases)){
  try{await operation();report.push({surface:label,case:name,passed:true});}
  catch(error){
   const stage=/^owner-flow-(?:auth|home|workout|workout-return|labs|water|receipts|integrations|geometry)$/.test(error?.auditCode||'')?error.auditCode:`owner-flow-${name}`;
   try{await page.screenshot({path:`${evidenceDir}/owner-${label}-${name}-failure.png`,fullPage:true});}catch{}
   const allowed=['documentFits','hostFits','fontsReadable','minimumFont','documentWidth','viewportWidth','hostWidth','hostScrollWidth','waterPanel','waterAvailable','waterHistory','waterCaption','waterValue','waterAbsence','waterToday','sourceDefiniteWidthProbe','nativeMenuAppearanceProbe','nativeMenuBoundsProbe','nativeMenuCombinedProbe','sourceMaxWidthDeclared','sourceLabelShrinkProbe','chartShrinkProbe','closedMethodProbe','headingShrinkProbe','legendShrinkProbe','svgShrinkProbe','readoutShrinkProbe','plotChildrenShrinkProbe','dashboardTimeout','dashboardTypeError','dashboardSyntaxError','dashboardImportError','dashboardContextError','dashboardBuildMatched','dashboardLoaded','dashboardRoute','dashboardPresent','dashboardLoadingAbsent','dashboardCards','dashboardMatched','dashboardCoverage','dashboardNoOverflow','dashboardMissingWater','dashboardAmbiguousWater','dashboardHasOldWater'];
   const checks=error?.flowChecks&&Object.fromEntries(Object.entries(error.flowChecks).filter(([key,value])=>(allowed.includes(key)||/^lab(?:Page|Marker|Cohort|Point|Trend|SourceLabel|Chart|Method|MethodSummary|Axis|Heading|Title|Delta|Note|History|Collection|Context|HistoryRow|Rail|Plot|Svg|PlotGrid|Endpoints|Legend|LegendContent|Readout)(?:Width|Right|Scroll)$/.test(key)||/^dashboard_(?:initial|period_(?:7|30|60|90|6m|1y|all)|water_read|water_open|water_today|final)$/.test(key))&&(typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=100000||value===null)));
   report.push({surface:label,case:name,passed:false,stage,...(checks?{checks}:{})});
  }
 }
 return report;
}

// Summarize fixed categories only. Never publish message text, query strings or identifiers.
export function observeRuntime(page){
 const counts={};
 const record=label=>{counts[label]=(counts[label]||0)+1;};
 const target=raw=>{
  try{
   const url=new URL(raw);
   const route=url.pathname;
   if(url.hostname==='plztdqyuqcjohiimudnr.supabase.co'){
    const known=['health-polar-connection','health-google-connection','health-auto-export-connection','health-google-read'];
    const endpoint=route.split('/').at(-1);
    return known.includes(endpoint)?endpoint:route.startsWith('/rest/')?'database':route.startsWith('/auth/')?'authentication':'health-service';
   }
   if(url.hostname==='lthomesilveira-ui.github.io'){
     return route.includes('/release/')?'release':route.includes('/src/')?'source-module':'app';
   }
   return 'other-origin';
  }catch{return 'browser';}
 };
 page.on('pageerror',()=>record('page-error'));
 page.on('response',response=>{if(response.status()>=400)record('http-'+response.status()+'-'+target(response.url()));});
 page.on('console',message=>{
   if(message.type()!=='error')return;
   const text=message.text();
   const patterns=[['network',/failed to load|load resource|fetch|networkerror/i],['module',/module|import map/i],
    ['permission',/denied|permission|forbidden/i],['auth',/auth|token|lock/i],['render',/render/i],
    ['policy',/security policy|refused|cors/i],['cors',/access.control/i],['preload',/preload/i],
    ['cancelled',/abort|cancel/i],['parse',/syntax|unexpected/i],['timeout',/timeout|timed out/i],['extension',/extension/i]];
   const category=patterns.find(([,pattern])=>pattern.test(text))?.[0]||'other';
   record('console-'+category+'-'+target(message.location().url));
 });
 return counts;
}

export async function verifyOwnerBrowserFlows(page,{appUrl,evidenceDir,expectedBuild}){
 const owner=await page.evaluate(async()=>{const {state}=await import('./src/core.js');return state.session?.user?.id;});
 requireCheck(Boolean(owner),'auth');
 await page.setViewportSize({width:1440,height:1000});
 const report=await runSurface(page,{label:'desktop-chromium',mobile:false,appUrl,evidenceDir,owner,expectedBuild});
 let browser;
 try{
  browser=await webkit.launch({headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,storageState:await page.context().storageState()});
  await protectHealthRecords(context);
  const mobile=await context.newPage();const counts=observeRuntime(mobile);let errors=0;
  mobile.on('pageerror',()=>errors++);mobile.on('console',message=>{if(message.type()==='error')errors++;});
  await mobile.goto(appUrl,{waitUntil:'domcontentloaded'});await mobile.waitForSelector('#app:not(.hidden)',{timeout:30000});
  report.push(...await runSurface(mobile,{label:'mobile-webkit-touch',mobile:true,appUrl,evidenceDir,owner,expectedBuild}));
  if(errors)console.log('Mobile runtime categories: '+JSON.stringify(counts));
  requireCheck(errors===0,'runtime');await context.close();
 }catch(error){report.push({surface:'mobile-webkit-touch',case:'environment',passed:false,stage:/^owner-flow-(?:auth|runtime)$/.test(error?.auditCode||'')?error.auditCode:'owner-flow-auth'});}
 finally{if(browser)await browser.close();}
 console.log('Authenticated owner browser flow outcomes: '+JSON.stringify(report));
 const failure=report.find(item=>!item.passed);if(failure){const error=new Error('Owner browser verification failed; private details withheld');error.auditCode=failure.stage;throw error;}
}
