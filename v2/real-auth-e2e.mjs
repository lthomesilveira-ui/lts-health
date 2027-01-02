import {checkWeeklyAgreement,checkVerdicts} from './weekly-surface-check.mjs';
import {protectHealthRecords,verifyNativeDiaryMobile,checkTodayFrame,checkWorkComparisons} from './native-diary-auth.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
import { chromium, webkit, devices } from 'playwright';
import {runDepthChecks} from './real-auth-depth-checks.mjs';
import {auditIntegratedDashboard,auditIntegratedEvolution} from './real-auth-dashboard-checks.mjs';
import {verifyDocumentedPlanFlows} from './real-auth-plan-checks.mjs';
import {verifyLaboratoryOriginalFlow} from './real-auth-lab-original-checks.mjs';
import {verifyRecordedLoadSourceProjection} from './real-auth-training-load-checks.mjs';
import {verifyOriginalPolarHistory,verifyTrainingDeviceRecords} from './real-auth-polar-history-checks.mjs';
import {verifyReviewedLaboratoryPresentation} from './real-auth-lab-documentary-checks.mjs';
import {observeRuntime,verifyOwnerBrowserFlows} from './real-auth-owner-flows.mjs';
import {deployedRuntimeAssets} from './deployed-runtime-assets.mjs';
import {observePublicFailures} from './public-entry-diagnostics.mjs';

const tokenHash=readFileSync('/tmp/lts-health-token-hash','utf8').trim();
if(!tokenHash)throw new Error('authenticated token hash missing');
const coreSource=readFileSync(new URL('./src/core.js',import.meta.url),'utf8');
const supabaseUrl=/url:\s*'([^']+)'/.exec(coreSource)?.[1];
const supabaseKey=/key:\s*'([^']+)'/.exec(coreSource)?.[1];
if(!supabaseUrl||!supabaseKey)throw new Error('public Supabase configuration not resolved');

const appUrl='https://lthomesilveira-ui.github.io/lts-health/v2/';
const evidenceDir='v2/real-auth-evidence';
mkdirSync(evidenceDir,{recursive:true});
let runtimeErrorCount=0;
const runtimeErrorKinds={console:0,page:0};
let verificationStage='authentication';
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
await protectHealthRecords(context);
const page=await context.newPage();
const runtimeCategories=observeRuntime(page);
page.on('pageerror',()=>{runtimeErrorCount++;runtimeErrorKinds.page++;});
page.on('console',m=>{if(m.type()==='error'){runtimeErrorCount++;runtimeErrorKinds.console++;}});
// Reuse the reviewed public-asset allowlist. Backend/private URLs, queries,
// console text, error messages and response bodies never enter diagnostics.
const diskRoot=new URL('./',import.meta.url),html=readFileSync(new URL('index.html',diskRoot),'utf8');
const allowedResources=new Set(['','index.html','favicon.ico',...deployedRuntimeAssets(html,url=>readFileSync(url,'utf8'),diskRoot).map(asset=>asset.file)]);
const networkFailures=observePublicFailures(page,appUrl,allowedResources);

const routeReadySelectors=Object.freeze({
  hoje:'.ltsHomeReference',
  timeline:'.timelineSummary',
  treinos:'.ltsTrainingReference',
  tendencias:'.ltsTrends',
  bio:'.ltsCompositionV2',
  nutricao:'.ltsNutritionProduct',
  saude:'.ltsLabsV2',
  analise:'[data-period-summary]',
  tratamentos:'[data-protocol-verdict]',
  dados:'[data-freshness]',
  evolucao:'.ltsEvolutionOverview,.evolutionChangeTable'
});

async function checkWeeklySurface(target,label){
    verificationStage='weekly-period';
    const showWeek=async()=>{
      const disclosure=target.locator('[data-disclosure="day-week"]');
      await disclosure.waitFor();
      if(!await disclosure.evaluate(el=>el.open))await disclosure.locator(':scope > summary').click();
    };
    await showWeek();
    await target.locator('.wkCard[data-week-id="energy"]').waitFor();
    await target.locator('.wkCard[data-week-id="energy"]').click();
    await target.locator('[data-week-period]').selectOption('30');
    await target.locator('.wkDays').waitFor();
    await target.locator('[data-week-back]').click();
    await showWeek();
    await target.getByRole('heading',{name:'Últimos 7 dias encerrados'}).waitFor();
    verificationStage='weekly-session';
    const session=target.locator('[data-week-pane="session"]').first();
    if(label.includes('iPhone'))await session.tap();else await session.click();
    await target.locator('.wkExercise').first().waitFor();
    if(label.includes('iPhone')){
      await checkWorkComparisons(target);
      console.log('One tap opened the published workout sheet; first comparison in view, pair or reason for every exercise.');
    }
    await target.locator('[data-week-back]').click();
    await showWeek();
    await target.getByRole('heading',{name:'Últimos 7 dias encerrados'}).waitFor();
    verificationStage='weekly-refresh';
    await target.locator('[data-home-refresh]').click();
    await showWeek();
    await target.locator('.wkCards [data-week-id="closed"] strong').filter({hasText:/sess(ão|ões)/i}).waitFor();
    console.log('Published weekly readings, period change, structured session, return and refresh passed on '+label+'.');
}

async function waitForRoute(route){
  verificationStage=route;
  const readySelector=routeReadySelectors[route];
  if(!readySelector)throw new Error(`no authenticated ready selector registered for ${route}`);
  const mobile=(await page.viewportSize()).width<=840;
  const direct=`#${mobile?'mobileNav':'primaryNav'} [data-route="${route}"]`;
  if(route==='timeline'){
    await waitForRoute('dados');
    verificationStage=route;
    await page.locator('#screenHost [data-all-records]').click();
  }else if(await page.locator(direct).count()){
    await page.locator(direct).click();
  }else{
    const more=`#${mobile?'mobileNav':'primaryNav'} [data-route="mais"]`;
    await page.locator(more).click();
    await page.waitForSelector('#moreSheet:not(.hidden)',{timeout:30000});
    await page.locator(`#moreSheet [data-route="${route}"]`).click();
  }
  await page.waitForFunction(({value,readySelector})=>{
    const routeAction=document.querySelector('#routeAction');
    const mobileButtons=[...document.querySelectorAll('#mobileNav button')].filter(button=>{
      const rect=button.getBoundingClientRect(),style=getComputedStyle(button);
      return style.display!=='none'&&style.visibility!=='hidden'&&rect.width>=44&&rect.left>=-1&&rect.right<=window.innerWidth+1;
    });
    const expectedMobileRoute=['hoje','nutricao','treinos','tendencias','evolucao'].includes(value)?value:'mais';
    const mobileActive=mobileButtons.filter(button=>button.classList.contains('active'));
    const mobileShellReady=window.innerWidth>840||(mobileButtons.length===6&&mobileActive.length===1&&mobileActive[0].dataset.route===expectedMobileRoute);
    return location.hash===`#${value}`
      &&document.body.dataset.productRoute===value
      &&Boolean(document.querySelector('#screenHost h1'))
      &&Boolean(document.querySelector(readySelector))
      &&!document.querySelector('#screenHost .loadingState')
      &&(!routeAction||getComputedStyle(routeAction).display==='none')
      &&mobileShellReady;
  },{value:route,readySelector},{timeout:30000});
  if(route==='hoje'){
    await checkWeeklySurface(page,'Chromium');
    // Continue the existing historical-dashboard checks on their current entry point.
    verificationStage='weekly-to-history';
    await page.locator('[data-week-pane="legacy"]').click();
    await page.locator('[data-health-dashboard]').waitFor({timeout:90000});
    await page.evaluate(async()=>{const {isRouteReady}=await import('./src/data-layer.js');window.__historyHomeReady=()=>isRouteReady('hoje');});
    await page.waitForFunction(()=>window.__historyHomeReady(),null,{timeout:90000});
  }
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(150);
}
async function assertNoHorizontalOverflow(){
  const ok=await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
  if(!ok)throw new Error('real-data route overflow detected');
}
async function assertStableMobileShell(label){
  const result=await page.evaluate(()=>{
    if(window.innerWidth>840)return{desktop:true};
    const visible=element=>{const rect=element?.getBoundingClientRect(),style=element?getComputedStyle(element):null;return Boolean(element&&style.display!=='none'&&style.visibility!=='hidden'&&rect.width>0&&rect.height>0);};
    const buttons=[...document.querySelectorAll('#mobileNav button')].filter(visible).map(button=>{const rect=button.getBoundingClientRect();return{route:button.dataset.route,text:button.textContent.trim(),left:rect.left,right:rect.right,width:rect.width,active:button.classList.contains('active')};});
    const brand=[document.querySelector('.studyBrand'),document.querySelector('.refMobileBrand'),document.querySelector('.ltsOverview .ltsHomeMobileBrand'),document.querySelector('.topbar .brand b'),document.querySelector('.ltsEvolutionEyebrow')].find(visible);
    // At phone widths the water shortcut shares the bar with the brand
    // mark. Verify the actual icon, its name and its separation from the action.
    const mark=document.querySelector('.topbar.qwActive .brand[role="img"] .brandMark svg');
    const water=document.querySelector('#quickWater [data-quick-add]');
    const compact=innerWidth<=490&&['hoje','nutricao'].includes(document.body.dataset.productRoute)&&
      visible(mark)&&visible(water)&&mark.getBoundingClientRect().width>=24&&
      mark.getBoundingClientRect().left>=0&&mark.getBoundingClientRect().right<=water.getBoundingClientRect().left;
    const routeAction=document.querySelector('#routeAction');
    return{desktop:false,route:document.body.dataset.productRoute||'',viewportWidth:window.innerWidth,buttons,brand:compact?mark.closest('.brand').getAttribute('aria-label')||'':brand?.textContent?.trim()||'',routeActionVisible:visible(routeAction)};
  });
  if(result.desktop)return;
  if(result.buttons.map(button=>button.route).join(',')!=='hoje,nutricao,treinos,tendencias,evolucao,mais'||result.buttons.length!==6||result.buttons.some(button=>button.width<44||button.left< -1||button.right>result.viewportWidth+1))throw new Error(`${label}: mobile navigation is not fully settled ${JSON.stringify(result.buttons)}`);
  const expected=['hoje','nutricao','treinos','tendencias','evolucao'].includes(result.route)?result.route:'mais';
  const active=result.buttons.filter(button=>button.active);
  if(active.length!==1||active[0].route!==expected)throw new Error(`${label}: mobile navigation has competing or incorrect active destinations ${JSON.stringify({route:result.route,expected,active})}`);
  if(!result.brand.includes('LTS Health'))throw new Error(`${label}: mobile brand is not visible`);
  if(result.routeActionVisible)throw new Error(`${label}: stale contextual action remains visible`);
}
async function assertMinimumReadableType(selector,minimum,label){
  const result=await page.evaluate(selector=>{
    const samples=[...document.querySelectorAll(selector)].filter(el=>{
      const rect=el.getBoundingClientRect(),style=getComputedStyle(el);
      return style.display!=='none'&&style.visibility!=='hidden'&&(rect.width>0||rect.height>0);
    }).map(el=>parseFloat(getComputedStyle(el).fontSize)).filter(Number.isFinite);
    return{count:samples.length,minimum:samples.length?Math.min(...samples):null};
  },selector);
  if(!result.count)throw new Error(`${label}: audited typography is missing`);
  if(result.minimum<minimum)throw new Error(`${label}: supporting type is too small (${result.minimum}px)`);
}
async function auditReferenceHome(label,expectedBuild){
 if(await page.locator('[data-health-dashboard]').count()){const stage=verificationStage;
   await auditIntegratedDashboard(page,{expectedBuild,onPhase:phase=>{verificationStage=stage+'-'+phase;}});
   verificationStage=stage;return;}
 const result=await page.evaluate(()=>{
  const top=s=>document.querySelector(s)?.getBoundingClientRect().top??99999;
  const visible=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0;};
  const compact=innerWidth<=840,reading=document.querySelector('.refReading'),body=document.querySelector('.refPanel.body');
  const order=compact?['.refHeading','.refReading','.refSignals','.refPanel.body']:['.refHeading','.refSignals','.refReading','.refPanel.body'];
  const meaning=reading?.getBoundingClientRect(),nav=document.querySelector('#mobileNav')?.getBoundingClientRect();
  const sizes=[...document.querySelectorAll('.refLegend,.refBodyDate small,.refFootnote')].filter(visible).map(el=>parseFloat(getComputedStyle(el).fontSize));
  return {build:document.querySelector('meta[name="lts-build"]')?.content,signals:[...document.querySelectorAll('.refSignal')].filter(visible).length,panels:[...document.querySelectorAll('.refPanel:not(.mobileWorkout)')].filter(visible).length,top:order.map(top),compact,domOrder:Boolean(reading&&body&&(reading.compareDocumentPosition(body)&Node.DOCUMENT_POSITION_FOLLOWING)),primaryFindingVisible:Boolean(meaning&&meaning.top>=0&&meaning.bottom<=Math.min(innerHeight,nav?.top||innerHeight)),minFont:Math.min(...sizes)};
 });
 if(!expectedBuild||result.build!==expectedBuild)throw new Error(`${label}: wrong published build`);
 if(result.signals!==5||result.panels!==6)throw new Error(`${label}: reference hierarchy missing`);
 if(result.top.some((v,i)=>i&&v<=result.top[i-1])||!result.domOrder)throw new Error(`${label}: responsive visual or DOM hierarchy incorrect`);
 if(result.compact&&!result.primaryFindingVisible)throw new Error(`${label}: primary finding is missing from the initial viewport`);
 if(result.minFont<(result.compact?11:10))throw new Error(`${label}: supporting text too small`);
}
async function auditExerciseGeometry(label){
  const result=await page.evaluate(()=>{
    const card=document.querySelector('.ltsRefExerciseCard'),header=card?.querySelector(':scope > header'),copy=header?.querySelector(':scope > div:nth-child(2)'),title=copy?.querySelector('b'),sets=card?.querySelector('.ltsRefSetTable'),action=card?.querySelector('.ltsRefExerciseHistory');
    const rect=el=>el?.getBoundingClientRect()||null,c=rect(card),h=rect(header),x=rect(copy),t=rect(title),s=rect(sets),a=rect(action);
    return{display:card?getComputedStyle(card).display:'missing',cardWidth:c?.width||0,headerWidth:h?.width||0,copyWidth:x?.width||0,titleWidth:t?.width||0,setsBelow:Boolean(h&&s&&s.top>=h.bottom-1),actionWidth:a?.width||0,actionHeight:a?.height||0,actionInHeader:Boolean(header&&action&&header.contains(action)),actionContained:Boolean(h&&a&&a.left>=h.left-1&&a.right<=h.right+1&&a.top>=h.top-1&&a.bottom<=h.bottom+1),actionLabel:action?.getAttribute('aria-label')||''};
  });
  if(result.display!=='block'||result.headerWidth<result.cardWidth*.85||result.copyWidth<110||result.titleWidth<110||!result.setsBelow||result.actionWidth<43.5||result.actionHeight<43.5||!result.actionInHeader||!result.actionContained||result.actionLabel!=='Histórico deste exercício')throw new Error(`${label}: real Training exercise geometry is broken ${JSON.stringify(result)}`);
}
async function assertLightReadableCards(selector,label){
  const result=await page.evaluate(selector=>{
    const parse=color=>{const match=String(color).match(/rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/);return match?[Number(match[1]),Number(match[2]),Number(match[3])]:null;};
    const luminance=rgb=>rgb?(0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2])/255:null;
    return[...document.querySelectorAll(selector)].slice(0,8).map(card=>({bg:luminance(parse(getComputedStyle(card).backgroundColor)),text:luminance(parse(getComputedStyle(card).color))}));
  },selector);
  if(!result.length)throw new Error(`${label}: audited cards are missing`);
  if(result.some(sample=>sample.bg==null||sample.text==null||sample.bg<.78||sample.text>.45))throw new Error(`${label}: dark-on-dark or low-clarity card remains`);
}
async function readIntegritySnapshot(){
  return page.evaluate(async ({url,key})=>{
    const client=window.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
    const {data:sessionData,error:sessionError}=await client.auth.getSession();
    if(sessionError||!sessionData?.session?.user)return{error:'authenticated data session unavailable'};
    async function fetchAll(table,select,family=null){
      const rows=[],pageSize=1000;
      for(let from=0;;from+=pageSize){
        let query=client.from(table).select(select);
        if(family)query=query.eq('source_family',family);
        const {data,error}=await query.range(from,from+pageSize-1);
        if(error)return{error:`${table}: ${error.message}`};
        const chunk=data||[];rows.push(...chunk);if(chunk.length<pageSize)break;
      }
      return{rows};
    }
    const specs=[
      ['workouts','health_workouts',[
        'source_record_id,workout_date,is_canonical,record_status,source_file,raw_exercises',
        'reported_issue:source_payload->measurement_issue_reported',
        'reported_polar_issue:source_payload->polar_measurement_issue_reported',
        'reported_reliability:source_payload->>polar_reliability'
      ].join(',')],
      ['exercises','health_workout_exercises','source_record_id,workout_source_record_id'],
      ['sets','health_workout_sets','source_record_id,workout_source_record_id,exercise_source_record_id,phase'],
      ['evidence','health_workout_source_evidence','source_record_id,workout_source_record_id,evidence_kind,evidence_status,field_names'],
      ['sourceMetrics','health_source_daily_metrics','source_record_id,metric_date,metric_type,source_family,source_name,canonical_status,confidence,unit,value'],
      ['takeoutWater','health_source_daily_metrics','source_record_id,metric_date,metric_type,value,unit,source_name,source_family,canonical_status,confidence,source_payload','google_health_takeout'],
      ['quality','health_data_quality_issues','source_record_id,status'],
      ['uploads','health_uploads','id,status']
    ];
    const results=await Promise.all(specs.map(([,table,select,family])=>fetchAll(table,select,family)));
    const failure=results.find(r=>r.error);if(failure)return{error:failure.error};
    const data=Object.fromEntries(specs.map(([name],i)=>[name,results[i].rows]));
    const workoutIds=new Set(data.workouts.map(r=>r.source_record_id).filter(Boolean));
    const exerciseIds=new Set(data.exercises.map(r=>r.source_record_id).filter(Boolean));
    const visibleWorkouts=data.workouts.filter(r=>r.is_canonical===true&&String(r.record_status||'').toLowerCase()!=='quarantined')
      .sort((a,b)=>String(b.workout_date||'').localeCompare(String(a.workout_date||''))||String(a.source_record_id||'').localeCompare(String(b.source_record_id||'')));
    const latest=visibleWorkouts[0]||null;
    const latestSetRows=latest?data.sets.filter(r=>r.workout_source_record_id===latest.source_record_id):[];
    const extensionRows=latestSetRows.filter(r=>['drop','rest_pause'].includes(r.phase));
    const reportedInWorkout=latest?.reported_issue===true || latest?.reported_polar_issue===true ||
      ['user_disputed','user_reported_inaccurate'].includes(latest?.reported_reliability);
    const confirmedInEvidence=latest && data.evidence.some(row=>
      row.workout_source_record_id===latest.source_record_id && row.evidence_kind==='telemetry' &&
      row.evidence_status==='confirmed' && (row.field_names||[]).includes('measurement_issue_reported'));
    const allowedCanonical=new Set(['apple_activity_summary|active_energy_kcal','apple_activity_summary|exercise_minutes','apple_activity_summary|stand_hours']);
    const bridgeTypes={dietary_energy_kcal:['kcal',20000],dietary_protein_g:['g',2000],dietary_carbs_g:['g',5000],dietary_fat_g:['g',2000],dietary_fiber_g:['g',1000],dietary_water_ml:['mL',100000]};
    const validBridge=r=>r.source_family==='health_auto_export'&&r.confidence==='authenticated_auto_export'&&String(r.source_record_id||'').startsWith('health_auto_export:')&&bridgeTypes[r.metric_type]?.[0]===r.unit&&Number.isFinite(Number(r.value))&&Number(r.value)>=0&&Number(r.value)<=bridgeTypes[r.metric_type][1];
    const validOriginalWater=r=>r.source_family==='myfitnesspal'&&r.source_name==='MyFitnessPal'&&r.metric_type==='dietary_water_ml'&&r.unit==='mL'&&Number(r.value)>0&&Number(r.value)<=100000&&['user_confirmed','account_authenticated_export'].includes(r.confidence);
    const takeoutProof=new Map(data.takeoutWater.map(r=>[r.source_record_id,r]));
    const validTakeoutWater=(r,p)=>r.source_family==='google_health_takeout'&&r.source_name==='MyFitnessPal · Google Health'&&r.confidence==='authenticated_google_takeout'&&/^google_health_takeout:water:[a-f0-9]{64}$/.test(String(r.source_record_id||''))&&r.metric_type==='dietary_water_ml'&&r.unit==='mL'&&Number.isFinite(Number(r.value))&&Number(r.value)>0&&Number(r.value)<=100000&&p?.canonical_status==='canonical'&&p?.source_record_id===r.source_record_id&&p?.metric_date===r.metric_date&&Number(p?.value)===Number(r.value)&&p?.source_payload?.entry_method==='google_health_takeout_water_v1'&&String(p?.source_payload?.export_version)==='1'&&/^[a-f0-9]{64}$/.test(String(p?.source_payload?.archive_sha256||''))&&p?.source_payload?.original_unit==='MILLILITER'&&p?.source_payload?.original_source==='MyFitnessPal Fitbit 3P Web API'&&p?.source_payload?.aggregation==='day'&&p?.source_payload?.local_date===r.metric_date;


    return{
      orphanExercises:data.exercises.filter(r=>!r.workout_source_record_id||!workoutIds.has(r.workout_source_record_id)).length,
      orphanSetsByWorkout:data.sets.filter(r=>!r.workout_source_record_id||!workoutIds.has(r.workout_source_record_id)).length,
      orphanSetsByExercise:data.sets.filter(r=>r.exercise_source_record_id&&!exerciseIds.has(r.exercise_source_record_id)).length,
      orphanEvidence:data.evidence.filter(r=>!r.workout_source_record_id||!workoutIds.has(r.workout_source_record_id)).length,
      legacyWorkoutsMissingSource:visibleWorkouts.filter(r=>String(r.source_file||'').includes('SEED_TREINOS')&&!String(r.raw_exercises||'').trim()).length,
      canonicalBoundaryViolations:data.sourceMetrics.filter(r=>String(r.canonical_status||'').toLowerCase()==='canonical'&&!allowedCanonical.has(`${String(r.source_family||'').toLowerCase()}|${String(r.metric_type||'').toLowerCase()}`)&&!validBridge(r)&&!validOriginalWater(r)&&!validTakeoutWater(r,takeoutProof.get(r.source_record_id))).length,
      latestWorkoutId:latest?.source_record_id||null,
      latestWorkoutDate:latest?.workout_date||null,
      latestExpectedExercises:latest?data.exercises.filter(r=>r.workout_source_record_id===latest.source_record_id).length:0,
      latestExpectedSets:latestSetRows.length,
      latestExpectedPrimarySets:latestSetRows.length-extensionRows.length,
      latestExpectedExtensions:extensionRows.length,
      latestMeasurementIssue:Boolean(reportedInWorkout || confirmedInEvidence),
      internalQualityCount:data.quality.filter(r=>['open','in_progress'].includes(String(r.status||'').toLowerCase())).length,
      uploadActionCount:data.uploads.filter(r=>['rejected','failed'].includes(String(r.status||'').toLowerCase())).length
    };
  },{url:supabaseUrl,key:supabaseKey});
}

try{
  const expectedBuild=/name="lts-build" content="([^"]+)"/.exec(readFileSync('v2/index.html','utf8'))?.[1];
  if(!expectedBuild)throw new Error('Release build is not identified');
  let published=false;
  for(let attempt=0;attempt<45;attempt++){
    try{const response=await fetch(`${appUrl}?release-check=${Date.now()}`,{signal:AbortSignal.timeout(15000)});if(response.ok&&(await response.text()).includes(`name="lts-build" content="${expectedBuild}"`)){published=true;break;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,4000));
  }
  if(!published)throw new Error('Public deployment did not reach the exact build within the release window');
  await page.goto(`${appUrl}#hoje`,{waitUntil:'domcontentloaded',timeout:45000});
  await page.waitForFunction(()=>Boolean(window.supabase?.createClient),null,{timeout:20000});
  const sessionResult=await page.evaluate(async ({url,key,tokenHash})=>{
    const client=window.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
    const {data,error}=await client.auth.verifyOtp({token_hash:tokenHash,type:'email'});
    return{ok:!error&&Boolean(data?.session?.user)};
  },{url:supabaseUrl,key:supabaseKey,tokenHash});
  if(!sessionResult.ok)throw new Error('real authenticated session could not be established');
  await page.reload({waitUntil:'domcontentloaded',timeout:45000});
  await page.waitForSelector('#app:not(.hidden)',{timeout:30000});
  if(await page.locator('#login:not(.hidden)').count())throw new Error('real authenticated app returned to login');
  if(page.url().includes('fixture'))throw new Error('fixture mode is not allowed in real authenticated E2E');

  // Read only the availability contract. No photo, secret, name or account
  // identifier can reach the runner logs and no provider request is made.
  verificationStage='meal-photo-availability';
  const statusVerified=await page.evaluate(async({url,key})=>{
    const client=window.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
    const {data,error}=await client.functions.invoke('health-meal-vision',{body:{action:'status',provider:'groq-free'},signal:AbortSignal.timeout(10000)});
    const owner=(await client.auth.getSession()).data?.session?.user?.id;
    return !!owner&&!error&&typeof data?.configured==='boolean'&&data.provider==='groq-free'&&typeof data.invalidKey==='boolean'&&
      data.secretName==='LTS_MEAL_GROQ_FREE_'+owner.toLowerCase().replaceAll('-','')&&!(data.configured&&data.invalidKey)&&
      /^LTS_MEAL_GROQ_FREE_[a-f0-9]{32}$/.test(data.secretName)&&Object.keys(data).length===4;
  },{url:supabaseUrl,key:supabaseKey});
  if(!statusVerified)throw Error('Meal photo availability did not return the expected status');
  console.log('Authenticated meal-photo status verified without image or model calls.');
  verificationStage='weekly-webkit';
  const mobileBrowser=await webkit.launch();
  try{
    const context=await mobileBrowser.newContext({...devices['iPhone 13'],timezoneId:'America/Sao_Paulo',storageState:await page.context().storageState()});
    await protectHealthRecords(context);
    await verifyNativeDiaryMobile(context,appUrl,expectedBuild);
    const mobilePage=await context.newPage();
    const started=Date.now();
    await mobilePage.goto(appUrl+'#hoje',{waitUntil:'domcontentloaded'});
    await mobilePage.locator('[data-today-verdict]').waitFor();
    await mobilePage.waitForFunction(()=>!document.querySelector('.wkSync')&&
      document.querySelectorAll('.wkGap').length===3&&document.querySelector('[data-meal-add]:enabled'));
    const daily=await mobilePage.locator('.wkHome').evaluate(root=>{
      const history=root.querySelector('[data-disclosure="day-week"]');
      return history&&!history.open&&!!root.querySelector('[data-current-weight]')&&
        !/últimos 7 dias encerrados|4 semanas|confiança baixa|[0-9]\/7 dias/i.test(root.innerText)&&
        root.querySelectorAll('[data-meal-add]').length===4;
    });
    if(!daily)throw Error('Today must open with the current diary and a closed history.');
    await checkTodayFrame(mobilePage,expectedBuild);
    // Verify the exact deployed spend and net without writing or logging any
    // health values. A workout alone, even today, must never stand in for spend.
    const dailyNet=await mobilePage.evaluate(async()=>{
      const {state}=await import('./src/core.js');
      const {localDay,dailyPoints,readings}=await import('./src/week-model.js');
      const today=localDay(),store=state.week;
      if(store?.status.total!=='ready')return false;
      const total=store.data.total.filter(r=>r.metric_date===today&&Number(r.value)>0&&
        (['polar','polar_flow'].includes(r.source_family)||(!r.source_family&&/^Polar(?: Flow)?(?:$| · )/i.test(r.source_name))));
      const source=dailyPoints('total',{data:{total}},today).get(today);
      const cell=k=>document.querySelector('[data-kcal="'+k+'"] :is(strong,b)')?.textContent;
      const number=k=>Number(cell(k)?.replace(/[~.]/g,'').replace('−','-'));
      if(!(source?.value>0))return !cell('spent')&&!cell('balance')&&!!document.querySelector('.dayEnergy .netHelp');
      if(number('spent')!==Math.round(source.value))return false;
      if(total.some(r=>r.source_record_id===source.id&&r.known_partial===true)&&
        !document.querySelector('.dayKcalNote')?.innerText.includes('parcial'))return false;
      const {energy}=readings(store,'7',today).metrics;
      if(energy.today.value==null||energy.status!=='ready'||energy.incomplete||energy.today.mealPending||energy.today.ambiguous)
        return cell('balance')==='Pendente';
      return number('intake')===Math.round(energy.today.value)&&number('intake')-number('spent')===number('balance');
    });
    if(!dailyNet)throw Error('Daily Polar total or net differs from the deployed diary.');
    console.log('Authenticated WebKit: daily Polar source and balance state verified.');
    console.log('Authenticated WebKit iPhone 13: daily readings and four meal actions verified. History initially closed.');
    await checkWeeklySurface(mobilePage,'WebKit iPhone');
    verificationStage='weekly-agreement';
    await checkWeeklyAgreement(mobilePage);
    verificationStage='mobile-verdicts';
    await checkVerdicts(mobilePage,expectedBuild);
    verificationStage='progress-mobile';
    // Evidence remains in the existing encrypted, read-only flow. Never
    // log a health value and never touch a goal or a diary action here.
    for(const [route,selector,slug] of [
      ['hoje','[data-today-verdict]','hoje'],['nutricao','[data-nutrition-verdict]','nutricao'],
      ['treinos','[data-coach-next]','treinos'],['evolucao','[data-progress-summary]','progresso']
    ]){
      verificationStage='progress-mobile-'+slug;
      // The earlier test visits the exercise directory. The user-facing
      // tab returns to the summary, while a history URL restores detail.
      await mobilePage.locator('#mobileNav [data-route="'+route+'"]').tap();
      await mobilePage.locator(selector).first().waitFor({timeout:60000});
      if(route==='hoje'||route==='nutricao'){
        await mobilePage.locator(route==='hoje'?'#quickWater [data-quick-add="700"]:enabled':'[data-card-water="700"]:enabled').waitFor();
        await mobilePage.waitForFunction(()=>document.querySelector('[data-meal-add]:enabled'));
        const grouped=await mobilePage.evaluate(async route=>{
          const {state}=await import('./src/core.js');
          const data=route==='hoje'?state.week.data:state.data;
          const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
          const diary=document.querySelector('[data-meal-diary]');
          const slots=['breakfast','lunch','dinner','snack'];
          const groups=[...diary.querySelectorAll('[data-meal-block]')];
          if(!slots.every((slot,i)=>groups[i]?.dataset.mealBlock===slot&&groups[i]?.querySelector('[data-meal-add="'+slot+'"]:enabled')))return false;
          // Independent readback, including every confirmed item. Overlaps are tested in the disposable journal.
          const entries=(data.mealEntries||[]).filter(r=>r.entry_date===today);
          const undone=new Set(entries.filter(r=>r.kind==='undo').map(r=>r.reverses));
          const native=entries.filter(r=>r.kind==='meal'&&!undone.has(r.entry_id));
          if(!native.length||native.some(r=>!slots.includes(r.meal_slot))||entries.some(r=>r.kind==='use_imported')||
            (data.nutrition||[]).some(r=>r.nutrition_date===today)||(data.meals||[]).some(r=>r.meal_date===today))return true;
          const kcal=rows=>rows.flatMap(r=>r.items).reduce((sum,item)=>sum+Number(item.kcal),0);
          return slots.every((slot,i)=>{
            const rows=native.filter(r=>r.meal_slot===slot);
            const group=groups[i];
            if(rows.length!==group.querySelectorAll('[data-meal-row]').length)return false;
            const total=group.querySelector('[data-subtotal]');
            return rows.length?total&&Math.abs(Number(total.dataset.subtotal)-kcal(rows))<0.01:!total;
          })&&Math.abs(Number(diary.dataset.mealKcal??diary.querySelector('[data-meal-kcal]')?.dataset.mealKcal)-kcal(native))<0.01;
        },route);
        if(!grouped)throw Error('Journal grouping failed');
        if(route==='nutricao'){
          // Verify setup from the live entry point without selecting an image.
          // Only the two-field configuration request can reach the proxy.
          verificationStage='groq-setup-read-only';
          const guard=/\/functions\/v1\/health-meal-vision(?:[?#]|$)/;
          const onlyStatus=async route=>{
            const r=route.request();
            if(r.method()==='OPTIONS')return route.fallback();
            const value=r.postDataJSON();
            return value?.action==='status'&&value.provider==='groq-free'&&Object.keys(value).length===2?
              route.fallback():route.abort();
          };
          await mobilePage.route(guard,onlyStatus);
          try{
            const dialog=mobilePage.locator('dialog.ltsMealPilot');
            await mobilePage.locator('[data-meal-capture]:enabled').first().tap();
            await dialog.locator('[data-configure]').tap();
            await mobilePage.waitForFunction(()=>{
              const dlg=document.querySelector('dialog.ltsMealPilot');
              if(!dlg||dlg.querySelector('[data-preview] img')||dlg.querySelector('[data-analyze]').getClientRects().length)return false;
              const code=dlg.querySelector('[data-key] code')?.textContent;
              return /^LTS_MEAL_GROQ_FREE_[a-f0-9]{32}$/.test(code)&&
                (!!dlg.querySelector('[data-copy-name]').getClientRects().length||dlg.querySelector('[data-check]').textContent.includes('Chave encontrada'));
            },null,{timeout:16000});
            await dialog.locator('[data-close]').tap();
            await dialog.waitFor({state:'detached'});
            console.log('WebKit 390: published Groq Free setup verified without photo or diary submission.');
          }finally{await mobilePage.unroute(guard,onlyStatus);}
          verificationStage='progress-mobile-'+slug;
        }
        console.log('Authenticated WebKit 390: meal controls and diary consistency passed on '+slug+'.');
        if(route==='hoje'){
          await mobilePage.waitForFunction(()=>document.querySelectorAll('.wkGap').length===3&&!document.querySelector('.wkSync'));
          verificationStage='daily-history-closed';
          await mobilePage.waitForFunction(()=>{
            const history=document.querySelector('[data-disclosure="day-week"]');
            return history&&!history.open&&[...document.querySelectorAll('[data-daily-insight]')].every(el=>
              history.contains(el)&&!el.querySelector('summary')?.getClientRects().length);
          },null,{timeout:5000});
        }
      }
      if(route==='evolucao'){
        await mobilePage.locator('[data-insight-section]').waitFor({timeout:60000});
        await mobilePage.locator('section[data-insight-invitations]').waitFor({timeout:60000});
      }
      await mobilePage.evaluate(async()=>{await document.fonts.ready;document.querySelector('#screenHost').scrollTo(0,0);window.scrollTo(0,0);});
      await mobilePage.waitForTimeout(420);
      const valid=await mobilePage.evaluate(({route,selector})=>{
        const host=document.querySelector('#screenHost'),node=document.querySelector(selector);
        const bottom=document.querySelector('#mobileNav').getBoundingClientRect().top;
        if(innerWidth!==390||host.scrollWidth>host.clientWidth+1||node.getBoundingClientRect().top>=bottom)return false;
        if(route==='evolucao'){
          const answers=[...host.querySelectorAll('[data-answer]')];
          const first=host.querySelector('[data-next-movement] strong');
          return (!first||first.textContent===host.querySelector('[data-answer=next] summary b').textContent)&&
            !host.querySelector('.pgPeriod')&&!!host.querySelector('[data-trends-window]')&&answers.length===5&&answers.every(a=>!a.open&&a.querySelector('summary b')?.innerText.trim())&&
            answers.at(-1).getBoundingClientRect().top<host.querySelector('.ltsEvolutionBody').getBoundingClientRect().top;
        }
        if(route==='treinos')return node.getBoundingClientRect().top<host.querySelector('[data-coach-verdict]').getBoundingClientRect().top;
        if(route==='nutricao'){
          const add=host.querySelector('[data-card-water="700"]:enabled'),box=add?.getBoundingClientRect();
          return document.querySelector('#quickWater')?.hidden&&box?.width>=44&&box.height>=44&&
            add.innerText.includes('700 mL')&&host.querySelectorAll('[data-meal-diary]').length===1&&
            !host.querySelector('#nutritionArchiveDiary [data-current-meals] ~ .ltsNutritionMeals');
        }
        const b=document.querySelector('#quickWater [data-quick-add="700"]:enabled'),r=b?.getBoundingClientRect();
        if(!r||r.width<44||r.height<44||r.top<0||r.left<0||r.right>innerWidth+1||r.bottom>bottom||
          r.bottom>host.getBoundingClientRect().top+1||b.scrollWidth>b.clientWidth+1||b.scrollHeight>b.clientHeight+1||
          !/Água\s*\+700\s*mL/.test(b.innerText)||!b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))return false;
        if(route==='hoje'){
          const history=host.querySelector('[data-disclosure="day-week"]');
          return !!history&&!history.open&&!!node.innerText.trim()&&node.getBoundingClientRect().bottom<=bottom+1&&
            !/Últimos 7 dias encerrados|4 semanas|confiança baixa/i.test(host.innerText);
        }
        return true;
      },{route,selector});
      if(!valid)throw new Error('Mobile layout validation failed in '+route);
      await mobilePage.screenshot({path:evidenceDir+'/fase1-390-'+slug+'.png',scale:'css'});
      if(route==='evolucao'){
        verificationStage='insights-390';
        const section=mobilePage.locator('[data-insight-section]');
        // Scroll only. Leave every disclosure closed, including association
        // controls. Keep all text, measurements and records inside the page.
        await section.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
        const fits=await section.evaluate(async el=>{
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const host=document.querySelector('#screenHost'),bottom=document.querySelector('#mobileNav').getBoundingClientRect().top;
          const cards=[...el.querySelectorAll('[data-primary-insights] > details[data-insight]')];
          if(innerWidth!==390||host.scrollWidth>host.clientWidth+1||cards.length>3||cards.some(c=>/confiança baixa/i.test(c.innerText)||['low','baixa'].includes(c.dataset.confidence)))return false;
          return cards.every((card,i)=>{
            const summary=card.querySelector(':scope > summary'),box=summary?.getBoundingClientRect();
            if(card.open||!summary?.innerText.trim()||!box.width||!box.height||box.left<0||box.right>innerWidth+1||
              summary.scrollWidth>summary.clientWidth+1||summary.scrollHeight>summary.clientHeight+1)return false;
            if(i===0&&(box.top<0||box.bottom>bottom+1||
              !summary.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2))))return false;
            return true;
          });
        });
        if(!fits)throw Error('Progress insights failed the 390 px layout check.');
        await mobilePage.screenshot({path:evidenceDir+'/insights-390-progresso.png',scale:'css'});
        verificationStage='insight-invitations-390';
        const invitations=mobilePage.locator('section[data-insight-invitations]');
        await invitations.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
        const exposed=await invitations.evaluate(async el=>{
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const rows=[...el.querySelectorAll('.ixInvitation')],heading=el.querySelector('h2,h3,h4');
          const visible=node=>{
            const rect=node?.getBoundingClientRect();
            return !!rect?.width&&rect.height>0&&rect.left>=-1&&rect.right<=innerWidth+1&&
              !!node.innerText.trim()&&!node.closest('details,[hidden],[aria-hidden="true"]')&&
              getComputedStyle(node).visibility==='visible'&&node.scrollWidth<=node.clientWidth+1&&node.scrollHeight<=node.clientHeight+1;
          };
          return innerWidth===390&&visible(heading)&&heading.innerText.trim()==='O que vale registrar'&&
            heading.getBoundingClientRect().bottom<=document.querySelector('#mobileNav').getBoundingClientRect().top&&
            rows.length===4&&rows.every(row=>visible(row.querySelector('b,strong,h3,h4'))&&visible(row.querySelector('p'))&&
              visible(row.querySelector('button:is([data-route],[data-entry]):enabled')));
        });
        if(!exposed)throw Error('Progress invitations must be readable without opening a disclosure.');
        await mobilePage.screenshot({path:evidenceDir+'/insights-390-convites.png',scale:'css'});
      }
      if(route==='hoje'){
        await mobilePage.locator('#quickWater [data-quick-open]').tap();
        await mobilePage.locator('#quickWaterPanel[open]').waitFor();
        if(await mobilePage.locator('#quickWaterPanel [data-quick-day]').count()!==7)throw Error('Water history length');
        await mobilePage.screenshot({path:evidenceDir+'/fase1-390-agua.png',scale:'css'});
        await mobilePage.locator('[data-quick-close]').tap();
      }
    }
    for(const [route,selector] of Object.entries({saude:'.lrOverview',tratamentos:'[data-protocol-verdict]',analise:'[data-period-summary]',dados:'[data-freshness]'})){
      verificationStage='phase2-390-'+route;
      await mobilePage.locator('#mobileNav [data-route="mais"]').tap();
      await mobilePage.locator('#moreSheet [data-route="'+route+'"]').tap();
      await mobilePage.locator(selector).first().waitFor({timeout:45000});
      await mobilePage.evaluate(async()=>{await document.fonts.ready;document.querySelector('#screenHost').scrollTo(0,0);window.scrollTo(0,0);});
      await mobilePage.waitForTimeout(550);
      const ok=await mobilePage.evaluate(route=>{
        const host=document.querySelector('#screenHost'),one=q=>host.querySelector(q),all=q=>[...host.querySelectorAll(q)];
        if(innerWidth!==390||host.scrollWidth>host.clientWidth+1)return false;
        if(route==='saude'){
          const groups=all('[data-tier] summary b'),head=one('[data-lab-total]');
          return !!head&&groups.length===3&&groups.reduce((n,b)=>n+Number(b.textContent),0)===Number(head.dataset.labTotal)&&
            Number(one('[data-tier=outside] summary b').textContent)===Number(head.dataset.labOutside)&&
            Number(one('[data-tier=within] summary b').textContent)===Number(head.dataset.labClassified)-Number(head.dataset.labOutside)&&
            Number(one('[data-tier=unknown] summary b').textContent)===Number(head.dataset.labTotal)-Number(head.dataset.labClassified)&&
            !one('[data-depth-period="productLabPeriod"][data-value="30"],[data-depth-period="productLabPeriod"][data-value="90"]')&&!!one('[data-collection-reminder]');
        }
        if(route==='analise')return all('[data-report-kpi]').length===0&&all('[data-report-coverage]').length===3&&!!one('[data-trends-window]')&&one('[data-disclosure="report-reading-depth"]')?.open===false&&all('[data-story-line]').length===5&&!!one('[data-story-share]')&&!!one('[data-calendar-print="story"]');
        if(route==='tratamentos')return !one('a[href^="tel:"],a[href*="wa.me"]')&&!!one('[data-protocol-adherence]');
        return !!one('[data-review-inbox]')&&all('[data-freshness]').length>1;
      },route);
      if(!ok)throw Error('Phase 2 phone check failed for '+route);
      await mobilePage.screenshot({path:evidenceDir+'/fase2-390-'+route+'.png',scale:'css'});
    }
    console.log('WebKit 390: current diary leads, history closed, Progress shows four invitations without expansion, unclipped summaries and 44 px water actions verified.');
    console.log('Phase 2 authenticated WebKit 390: Labs, Protocols, Reports and Sources. Private captures ready for sealing.');
    console.log('Phase 1 authenticated WebKit 390: Hoje, water panel, Nutrition, Training and five Progress answers before the chart. Private captures ready for sealing.');
  }finally{await mobileBrowser.close();}

  verificationStage='review-390';
  const review=await context.newPage();
  try{
    await review.goto(appUrl+'revisao.html',{waitUntil:'domcontentloaded',timeout:45000});
    const frame=review.frameLocator('#preview iframe');
    await frame.locator('[data-progress-summary]').waitFor({timeout:45000});
    const valid=await frame.locator('[data-progress-summary]').evaluate(el=>
      innerWidth===390&&innerHeight===844&&el.querySelectorAll('[data-answer]>summary').length===5);
    if(!valid)throw new Error('The review frame must render the five answers at phone size');
    await review.locator('nav a[href="./#hoje"]').click();
    await frame.locator('[data-today-verdict]').waitFor({timeout:30000});
    console.log('Signed-in desktop review: 390 x 844 frame, five answers and navigation back to Today passed.');
  }finally{await review.close();}

  const integrity=await readIntegritySnapshot();
  if(integrity.error)throw new Error(`real-data integrity snapshot failed: ${integrity.error}`);
  const linkageFailures=integrity.orphanExercises+integrity.orphanSetsByWorkout+integrity.orphanSetsByExercise+integrity.orphanEvidence;
  if(linkageFailures)throw new Error(`real-data linkage integrity failed: ${JSON.stringify({orphanExercises:integrity.orphanExercises,orphanSetsByWorkout:integrity.orphanSetsByWorkout,orphanSetsByExercise:integrity.orphanSetsByExercise,orphanEvidence:integrity.orphanEvidence,canonicalBoundaryViolations:integrity.canonicalBoundaryViolations})}`);
  if(integrity.canonicalBoundaryViolations)throw new Error(`real-data canonical boundary failed: ${integrity.canonicalBoundaryViolations}`);
  if(integrity.legacyWorkoutsMissingSource)throw new Error('Original legacy workout details are missing');
  if(!integrity.latestWorkoutId||integrity.latestExpectedExercises<1||integrity.latestExpectedSets<1)throw new Error('latest canonical workout has no structured linkage');

  await waitForRoute('hoje');
  await page.waitForSelector('.ltsHomeReference',{timeout:30000});
  verificationStage='polar-original-history';
  await verifyOriginalPolarHistory(page);
  if(!await page.locator('[data-health-dashboard]').count()&&(await page.locator('.refSignal').count()!==5||await page.locator('.refPanel:not(.mobileWorkout)').count()!==6))throw new Error('executive Home modules missing');
  if(await page.locator('#routeAction').isVisible())throw new Error('desktop Home duplicates the water import action in the top bar');
  verificationStage='historical-dashboard';
  await auditReferenceHome('desktop Home',expectedBuild);
  await assertNoHorizontalOverflow();
  await page.screenshot({path:`${evidenceDir}/desktop-home.png`,fullPage:true});

  await waitForRoute('treinos');
  await page.waitForSelector('.ltsTrainingV2[data-training-view="summary"]',{timeout:30000});
  await verifyRecordedLoadSourceProjection(page);
  const trainingSummary=await page.evaluate(()=>({
    text:document.querySelector('.ltsTrainingV2')?.innerText||'',
    summaryExercises:document.querySelector('.ltsRefOverviewGrid div:first-child b')?.textContent?.trim()||'',
    summarySets:document.querySelector('.ltsRefOverviewGrid div:nth-child(2) b')?.textContent?.trim()||'',
    extensionCount:Number((document.querySelector('.ltsRefExtensionNote')?.textContent||'').match(/^(\d+) prolongamento/)?.[1]||0),
    measurementIssue:Boolean(document.querySelector('.ltsRefMeasurementNote'))
  }));
  if(Number(trainingSummary.summaryExercises)!==integrity.latestExpectedExercises||Number(trainingSummary.summarySets)!==integrity.latestExpectedPrimarySets){
    throw new Error(`latest workout summary mismatch: ui=${trainingSummary.summaryExercises}/${trainingSummary.summarySets} data=${integrity.latestExpectedExercises}/${integrity.latestExpectedPrimarySets}`);
  }
  if(trainingSummary.extensionCount!==integrity.latestExpectedExtensions)throw new Error('latest workout extension count does not match recorded drop/rest-pause steps');
  if(trainingSummary.measurementIssue!==integrity.latestMeasurementIssue)throw new Error('reported sensor limitation is not scoped to the latest session evidence');
  if(integrity.latestWorkoutDate&&!trainingSummary.text.includes(String(integrity.latestWorkoutDate).split('-').reverse().join('/')))throw new Error('latest workout date missing from structural Training');
  await page.screenshot({path:`${evidenceDir}/desktop-training-summary.png`,fullPage:true});
  await page.locator('.ltsRefTrainTabs [data-depth-training-view="exercises"]').click();
  await page.waitForFunction(()=>document.querySelector('.ltsTrainingV2')?.dataset.trainingView==='exercises',{timeout:30000});
  await page.waitForSelector('.ltsRefExerciseCard',{timeout:30000});
  const trainingDetail=await page.evaluate(()=>({
    exercises:document.querySelectorAll('.ltsRefExerciseCard').length,
    sets:document.querySelectorAll('.ltsRefExerciseCard .ltsRefSetTable>div:not(.ltsRefSetEmpty)').length
  }));
  if(trainingDetail.exercises!==integrity.latestExpectedExercises||trainingDetail.sets!==integrity.latestExpectedSets){
    throw new Error(`latest real workout linkage mismatch after opening Exercises: ui=${trainingDetail.exercises}/${trainingDetail.sets} data=${integrity.latestExpectedExercises}/${integrity.latestExpectedSets}`);
  }
  const consistent=await page.evaluate(async()=>{
    const {state}=await import('./src/core.js');
    const {recordedWeight}=await import('./src/training-working-sets.js');
    const {formatReps}=await import('./src/training-session.js');
    const view=document.querySelector('.ltsTrainingV2');
    const id=view.dataset.workoutId;
    const session=state.data.workouts.find(w=>w.source_record_id===id);
    if(!session)return false;
    if(session.location&&!view.querySelector('.sessionInfo')?.textContent.includes(session.location))return false;
    if(!id.startsWith('manual-structured:'))return true;
    const drops=state.data.sets.filter(s=>s.workout_source_record_id===id&&s.phase==='drop');
    const shown=[...view.querySelectorAll('[data-edit-drop]')];
    return drops.length===shown.length&&drops.every(s=>{
      const button=shown.find(b=>b.dataset.editDrop===s.source_record_id);
      return button&&button.dataset.editSession===id&&button.innerText.trim()==='Drop '+(recordedWeight(s)||'—')+' × '+(formatReps(s.reps_raw??s.reps_numeric)||'—');
    });
  });
  if(!consistent)throw Error('Session detail differs from the loaded record');
  console.log('Authenticated workout location and drop readback verified.');
  await auditExerciseGeometry('desktop Training');
  await page.screenshot({path:`${evidenceDir}/desktop-training-exercises.png`,fullPage:true});
  const firstExerciseHistory=page.locator('.ltsRefExerciseCard [data-depth-exercise]').first();
  if(await firstExerciseHistory.count()){
    await firstExerciseHistory.click();
    await page.waitForFunction(()=>document.querySelector('.ltsTrainingV2')?.dataset.trainingView==='exercise',{timeout:30000});
    if(await page.locator('.ltsRefExerciseNav').count()<1)throw new Error('exercise history did not expose return navigation');
    await page.locator('.ltsRefExerciseNav [data-depth-training-view="exercises"]').click();
    await page.waitForFunction(()=>document.querySelector('.ltsTrainingV2')?.dataset.trainingView==='exercises',{timeout:30000});
  }
  await assertNoHorizontalOverflow();

  await waitForRoute('bio');
  await page.waitForSelector('.ltsCompositionV2',{timeout:30000});
  const compositionState=await page.evaluate(()=>({
    title:document.querySelector('.ltsCompositionV2 h1')?.textContent?.trim()||'',
    metrics:document.querySelectorAll('.ltsCompositionMetrics .ltsCompositionMetric').length,
    tabs:document.querySelectorAll('[data-composition-metric]').length,
    chart:Boolean(document.querySelector('[data-disclosure="measurement-records"]:not([open]) .ltsCompositionChart')),
    redundant:Boolean(document.querySelector('.compositionMetricDelta,.ltsCompositionChange,[data-trend-card]')),
    trust:Boolean(document.querySelector('.ltsCompositionV2 [data-reading-about]'))
  }));
  if(compositionState.title!=='Medições'||compositionState.metrics!==3||compositionState.tabs<3||!compositionState.chart||!compositionState.trust||compositionState.redundant)throw new Error(`structural Composition missing: ${JSON.stringify(compositionState)}`);
  await page.locator('[data-disclosure="measurement-records"] > summary').click();
  await page.locator('[data-composition-metric="weight_kg"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-composition-metric="weight_kg"]')?.classList.contains('active'));
  await assertNoHorizontalOverflow();
  await page.screenshot({path:`${evidenceDir}/desktop-composition.png`,fullPage:true});

  await waitForRoute('tratamentos');
  if(await page.locator('.timelineItem').count()<1)throw new Error('real protocol history missing');
  await page.locator('[data-disclosure="protocol-catalog"] > summary').click();
  await assertLightReadableCards('.protocolSummaryCard','desktop Protocols');
  await verifyDocumentedPlanFlows(page,waitForRoute);
  await verifyLaboratoryOriginalFlow(page,waitForRoute);
  console.log('Laboratory original source agreement verified; no private source identity or patient PDF was logged or opened.');
  await waitForRoute('dados');
  if(await page.locator('.qualityRow').count()<1)throw new Error('real quality history missing');
  const resolvedCount=await page.locator('.qualityRow').filter({hasText:'resolvido'}).count();
  if(resolvedCount<1)throw new Error('resolved real quality item missing');
  const files=page.locator('[data-disclosure="history-files"]');
  if(!await files.evaluate(el=>el.open))await files.locator(':scope > summary').click();
  const inbox=page.locator('[data-review-inbox]');
  const inboxHeadline=await inbox.locator('h2').innerText();
  if(integrity.uploadActionCount===0&&inboxHeadline!=='Nenhum arquivo precisa ser reenviado')throw new Error('real Data Inbox action state is contradictory');
  if(integrity.uploadActionCount>0&&inboxHeadline==='Nenhum arquivo precisa ser reenviado')throw new Error('real Data Inbox hides required user action');
  if(await inbox.locator('[data-user-actions] .reviewActionRow').count()!==integrity.uploadActionCount)throw new Error('real Data Inbox user-action coverage differs from independent read');
  if(await inbox.locator('[data-internal-quality] .reviewActionRow').count()!==Math.min(8,integrity.internalQualityCount))throw new Error('real Data Inbox internal-quality coverage differs from independent read');
  await inbox.locator('details[data-disclosure="data-record-status"] > summary').click();
  const inboxCounts=await inbox.locator('.reviewStat strong').allTextContents();
  if(Number(inboxCounts[0])!==integrity.uploadActionCount||Number(inboxCounts[1])!==integrity.internalQualityCount)throw new Error('real Data Inbox disclosed counts differ from independent read');
  await page.locator('[data-disclosure="accounts"] > summary').click();
  await assertLightReadableCards('.reviewInbox,.reviewStat,.sourceStatus','desktop Data');

  await waitForRoute('nutricao');
  if(await page.locator('#routeAction').isVisible())throw new Error('desktop Nutrition duplicates its import action in the top bar');
  await page.screenshot({path:`${evidenceDir}/desktop-nutrition.png`});
  if(!await page.locator('[data-disclosure="nutrition-archive"]').evaluate(el=>el.open)){
    await page.locator('[data-disclosure="nutrition-archive"]>summary').click();
  }
  await page.locator('.ltsNutritionDiary').waitFor();
  await assertMinimumReadableType('.ltsNutritionDiaryMetrics span,.ltsNutritionDiaryMetrics small,.ltsNutritionMeals p',10.5,'desktop Nutrition');
  await waitForRoute('evolucao');
  if(await page.locator('.ltsEvolutionOverview').count()){
    await auditIntegratedEvolution(page);
    await assertMinimumReadableType('.ltsEvolutionReading,.ltsEvolutionChartNote,[data-evolution-overview-metric]',10.5,'desktop Evolution');
    await page.screenshot({path:`${evidenceDir}/desktop-evolution.png`,fullPage:true});
  }else{
  await assertMinimumReadableType('.evoAxis,.evoDelta,.changeRow:not(.changeHead),[data-evolution-metric]',10.5,'desktop Evolution');
  await page.screenshot({path:`${evidenceDir}/desktop-evolution.png`});
  await page.locator('.evolutionLowerGrid').scrollIntoViewIfNeeded();
  const evolutionLowerGrid=await page.evaluate(()=>{
    const grid=document.querySelector('.evolutionLowerGrid');
    const cards=grid?[...grid.children]:[],rects=cards.map(card=>card.getBoundingClientRect());
    return{align:grid?getComputedStyle(grid).alignItems:'missing',columns:grid?getComputedStyle(grid).gridTemplateColumns:'missing',cards:cards.map((card,index)=>({align:getComputedStyle(card).alignSelf,height:rects[index].height,width:rects[index].width,top:rects[index].top,bottom:rects[index].bottom}))};
  });
  if(evolutionLowerGrid.align!=='start'||evolutionLowerGrid.cards.length!==2||evolutionLowerGrid.cards.some(card=>card.align!=='start')||evolutionLowerGrid.cards[1].top<evolutionLowerGrid.cards[0].bottom-1)throw new Error(`desktop Evolution lower flow remains split or stretched: ${JSON.stringify(evolutionLowerGrid)}`);
  await page.screenshot({path:`${evidenceDir}/desktop-evolution-lower.png`});
  await page.locator('.evolutionSegmental').scrollIntoViewIfNeeded();
  await page.screenshot({path:`${evidenceDir}/desktop-evolution-segmental.png`});
  }

  await page.setViewportSize({width:390,height:844});
  await waitForRoute('hoje');
  await page.waitForSelector('.ltsHomeReference',{timeout:30000});
  if(await page.locator('#routeAction').isVisible())throw new Error('mobile Home duplicates the water import action in the top bar');
  await auditReferenceHome('mobile Home',expectedBuild);
  await assertNoHorizontalOverflow();
  await assertStableMobileShell('mobile Home');
  await page.screenshot({path:`${evidenceDir}/mobile-home.png`,fullPage:true});
  await waitForRoute('treinos');
  await page.waitForSelector('.ltsTrainingV2',{timeout:30000});
  await page.locator('.ltsRefTrainTabs [data-depth-training-view="summary"]').click();
  await page.waitForFunction(()=>document.querySelector('.ltsTrainingV2')?.dataset.trainingView==='summary',{timeout:30000});
  await assertNoHorizontalOverflow();
  await assertStableMobileShell('mobile Training summary');
  await page.screenshot({path:`${evidenceDir}/mobile-training.png`,fullPage:true});
  await page.locator('.ltsRefTrainTabs [data-depth-training-view="exercises"]').click();
  await page.waitForFunction(()=>document.querySelector('.ltsTrainingV2')?.dataset.trainingView==='exercises',{timeout:30000});
  await page.waitForSelector('.ltsRefExerciseCard',{timeout:30000});
  await auditExerciseGeometry('mobile Training');
  await assertNoHorizontalOverflow();
  await assertStableMobileShell('mobile Training exercises');
  await page.screenshot({path:`${evidenceDir}/mobile-training-exercises.png`,fullPage:true});
  await waitForRoute('bio');
  await page.waitForSelector('.ltsCompositionV2',{timeout:30000});
  await assertNoHorizontalOverflow();
  await assertStableMobileShell('mobile Composition');
  await page.screenshot({path:`${evidenceDir}/mobile-composition.png`,fullPage:true});
  // Verify private original controls without opening or capturing originals.
  verificationStage='body-originals';
  const expectedBodyOriginals=await page.evaluate(async()=>{
    const {sb,state}=await import('./src/core.js');
    const latest=[...(state.data.body||[])].sort((a,b)=>String(b.measured_at).localeCompare(String(a.measured_at)))[0];
    if(!latest?.source_record_id)return null;
    const {data,error}=await sb.from('health_documents')
      .select('file:source_payload->>library_file_id')
      .eq('document_type','body_composition_report')
      .eq('extraction_status','validated')
      .eq('confidence','high')
      .eq('document_date',latest.measured_at)
      .eq('source_payload->>measurement_source_record_id',latest.source_record_id);
    if(error)return null;
    const ids=[...new Set((data||[]).map(row=>row.file).filter(id=>/^libfile_[a-f0-9]{32}$/.test(id)))].sort();
    return {ids,count:data?.length||0};
  });
  if(!expectedBodyOriginals||expectedBodyOriginals.count!==2||expectedBodyOriginals.ids.length!==2)throw new Error('The latest body measurement did not resolve two distinct archived originals.');
  await page.locator('.ltsCompositionHero').getByRole('button',{name:/^Detalhes da medição de /}).click();
  const bodyDetail=page.locator('.ltsCompositionV2[data-composition-view="detail"]');
  await bodyDetail.locator('[data-body-original]').first().waitFor({timeout:30000});
  const renderedOriginals=await bodyDetail.locator('[data-body-original]').evaluateAll(links=>links.map(a=>{
    const url=new URL(a.href);
    return url.origin==='https://chatgpt.com'&&url.pathname==='/library'&&a.referrerPolicy==='no-referrer'
      ?url.searchParams.get('file_id'):null;
  }));
  if(renderedOriginals.length!==2||JSON.stringify(renderedOriginals.sort())!==JSON.stringify(expectedBodyOriginals.ids))throw new Error('Body original controls do not match the exact authenticated archived records.');
  await assertNoHorizontalOverflow();
  await bodyDetail.locator('header [data-depth-composition-back]').click();
  await page.locator('.ltsCompositionV2[data-composition-view="overview"]').waitFor();
  console.log('Two protected body originals verified in one measurement detail.');

  await waitForRoute('nutricao');
  await assertNoHorizontalOverflow();
  if(await page.locator('#routeAction').isVisible())throw new Error('mobile Nutrition duplicates its import action in the top bar');
  await page.evaluate(()=>document.querySelector('#screenHost')?.scrollTo(0,0));
  verificationStage='nutrition-shell';
  await assertStableMobileShell('mobile Nutrition');
  verificationStage='nutrition-history';
  await page.screenshot({path:`${evidenceDir}/mobile-nutrition.png`});
  if(!await page.locator('[data-disclosure="nutrition-archive"]').evaluate(el=>el.open)){
    await page.locator('[data-disclosure="nutrition-archive"]>summary').click();
  }
  await page.locator('.ltsNutritionDiary').waitFor();
  await assertMinimumReadableType('.ltsNutritionDiaryMetrics span,.ltsNutritionDiaryMetrics small,.ltsNutritionMeals p',10.5,'mobile Nutrition');
  await page.locator('.ltsNutritionDiary').scrollIntoViewIfNeeded();
  await assertStableMobileShell('mobile Nutrition history');
  await page.screenshot({path:`${evidenceDir}/mobile-nutrition-history.png`});
  verificationStage='nutrition-history-day';
  const nutritionDates=page.locator('#nutritionDateProduct');
  const diaryOptions=await nutritionDates.locator('option').evaluateAll(es=>es.map(e=>e.value));
  // The archive keeps publishers separate. A day can have imported meals
  // while its only daily total belongs to a different diary. Exercise both
  // shapes when present, retaining the oldest-day navigation check.
  const diaryCases=await page.evaluate(async options=>{
    const {state}=await import('./src/core.js');
    const {nutritionArchiveModel}=await import('./src/nutrition-archive.js');
    const {withMeals}=await import('./src/native-meal-model.js');
    const {source}=nutritionArchiveModel(state.domainStatus.mealEntries==='ready'?withMeals(state.data):state.data,state.domainStatus,state.ui);
    const totals=new Set(source.rows.map(row=>row.date));
    const mealCounts=new Map();
    for(const row of source.meals)mealCounts.set(row.meal_date,(mealCounts.get(row.meal_date)||0)+1);
    const oldestFirst=options.slice().reverse();
    const cases=new Set([oldestFirst.find(d=>totals.has(d)),
      oldestFirst.find(d=>!totals.has(d)&&mealCounts.has(d)),oldestFirst[0]]);
    return [...cases].filter(Boolean).map(date=>({date,total:totals.has(date),meals:mealCounts.get(date)||0}));
  },diaryOptions);
  if(!diaryCases.length)throw new Error('No selectable nutrition history');
  for(const day of diaryCases){
    if(await nutritionDates.inputValue()!==day.date)await nutritionDates.selectOption(day.date);
    if(await nutritionDates.inputValue()!==day.date||await page.locator('#nutritionArchiveDate').inputValue()!==day.date)
      throw new Error('Nutrition day selector did not open the historical diary');
    const selected=page.locator('#nutritionArchiveDiary');
    if(await selected.locator('.ltsNutritionMeals article').count()!==day.meals)
      throw new Error('Selected diary meal count does not match the selected source');
    if(day.total){
      await assertMinimumReadableType('#nutritionArchiveDiary .ltsNutritionDiaryMetrics span,#nutritionArchiveDiary .ltsNutritionDiaryMetrics small',10.5,'mobile Nutrition day detail');
    }else if(!day.meals||await selected.locator('.ltsNutritionDiaryMetrics').count()||
             !await selected.getByText('Não há um único total disponível para este dia.',{exact:false}).isVisible()){
      throw new Error('Meal-only date must disclose the missing total without combining diaries');
    }
    if(day.meals)await assertMinimumReadableType('#nutritionArchiveDiary .ltsNutritionMeals p',10.5,'mobile Nutrition meal detail');
    await assertStableMobileShell('mobile Nutrition day detail');
  }
  await page.screenshot({path:`${evidenceDir}/mobile-nutrition-day.png`});

  await waitForRoute('analise');
  // Verify the published, authenticated interval report without emitting health values.
  verificationStage='body-interval-report';
  const depth=page.locator('[data-disclosure="report-reading-depth"]');
  if(!await depth.evaluate(el=>el.open))await depth.locator(':scope > summary').click();
  await page.locator('#reviewTab-interval').click();
  const intervalReport=page.locator('[data-body-interval]');
  await intervalReport.getByRole('heading',{name:'O que os dados indicam'}).waitFor({timeout:30000});
  const pairVerified=await page.evaluate(async()=>{
    const {state}=await import('./src/core.js');
    const {bodyIntervalModel}=await import('./src/body-interval-model.js');
    const m=bodyIntervalModel(state.data,state.domainStatus,{});
    return Boolean(m.available && m.selection.defaulted
      && document.querySelector('#bodyIntervalStart')?.value===m.selection.start
      && document.querySelector('#bodyIntervalEnd')?.value===m.selection.end
      && document.querySelectorAll('#bodyIntervalEnd option:checked').length===1);
  });
  if(!pairVerified)throw new Error('Published interval report did not use the latest unambiguous assessment pair.');
  await assertNoHorizontalOverflow();
  console.log('Published authenticated body interval report and default assessment pair passed.');
  await page.locator('#reviewTab-overview').click();
  // Inspect the actual published report with the existing real authenticated
  // session. Private values never enter public logs; screenshots stay in the
  // established encrypted-artifact path. No form submission or data mutation.
  await page.waitForSelector('#calendarReport [data-report-scope]',{timeout:30000});
  if(await page.locator('#calendarReport .ltsCalendarFullDetails').evaluate(el=>el.open))throw new Error('The report must start with its compact reading.');
  verificationStage='report-daily-overview';
  const overviewMatches=await page.evaluate(async()=>{
    const {state}=await import('./src/core.js'),{calendarReport}=await import('./src/calendar-report-model.js');
    const model=calendarReport(state.data,state.domainStatus,state.ui);
    const kpis=['energy','protein'].every(key=>{const m=model.metricsByKey[key],actual=document.querySelector(`[data-calendar-metric="${key}"] .ltsCalendarMetricValue`)?.textContent;return actual===(m.value==null?'Sem dado':m.value.toLocaleString('pt-BR',{maximumFractionDigits:0})+' '+m.unit);});
    const key=state.ui.calendarReportChart||'energy',metric=model.metricsByKey[key];
    const expected=metric.points.filter(p=>p.eligible===true&&p.date<model.calendar.today&&typeof p.value==='number'&&p.value>=0&&!p.ambiguous&&!p.knownPartial&&!p.open&&!p.excludeFromClosedMeans&&!p.reviewInvalid).map(p=>p.date).sort();
    const plotted=[...document.querySelectorAll('#calendarReport [data-report-plot-date]')].map(el=>el.dataset.reportPlotDate).sort();
    return kpis&&JSON.stringify(plotted)===JSON.stringify(expected);
  });
  if(!overviewMatches)throw new Error('The actual compact report does not match its eligible source values/dates; private values withheld.');
  await page.screenshot({path:`${evidenceDir}/mobile-calendar-overview.png`});
  const reportViewport=page.viewportSize();await page.setViewportSize({width:393,height:650});
  await assertNoHorizontalOverflow();await assertStableMobileShell('mobile report reduced viewport');
  await page.screenshot({path:`${evidenceDir}/mobile-calendar-overview-393x650.png`});
  await page.setViewportSize(reportViewport);
  if(!await depth.evaluate(el=>el.open))await depth.locator(':scope > summary').click();
  await page.locator('#calendarReport .ltsCalendarFullDetails > summary').click();
  await page.waitForSelector('#calendarReport [data-calendar-metric="fiber"]',{timeout:30000});
  verificationStage='report-nutrients';
  const calendarNutrientsMatch=await page.evaluate(async()=>{
    const {state}=await import('./src/core.js');
    const {calendarReport}=await import('./src/calendar-report-model.js');
    const model=calendarReport(state.data,state.domainStatus,state.ui);
    const expectedKeys=['water','protein','energy','carbs','fat','fiber','steps','activeEnergy','sleep'].sort();
    const renderedKeys=[...document.querySelectorAll('#calendarReport [data-calendar-metric]')].map(card=>card.dataset.calendarMetric).sort();
    if(JSON.stringify(renderedKeys)!==JSON.stringify(expectedKeys)||JSON.stringify(model.metrics.map(metric=>metric.key).sort())!==JSON.stringify(expectedKeys))return false;
    return ['carbs','fat','fiber'].every(key=>{
      const metric=model.metricsByKey[key],card=document.querySelector(`#calendarReport [data-calendar-metric="${key}"]`);
      if(!card||!card.querySelector(`[data-calendar-source="${key}"]`))return false;
      const value=card.querySelector('.ltsCalendarMetricValue')?.textContent.trim();
      const expected=metric.value==null?'Sem dado':`${metric.value.toLocaleString('pt-BR',{maximumFractionDigits:0})} g`;
      return value===expected&&card.querySelector('.ltsCalendarCoverage')?.textContent===`${metric.count} de ${metric.expectedDays} dias encerrados com valor`;
    });
  });
  if(!calendarNutrientsMatch)throw new Error('Published calendar nutrient values or coverage do not match the authenticated loaded source model; private values withheld.');
  verificationStage='report-highlights';
  const calendarHighlightsMatch=await page.evaluate(async()=>{
    const {state}=await import('./src/core.js');
    const {calendarReport}=await import('./src/calendar-report-model.js');
    const model=calendarReport(state.data,state.domainStatus,state.ui),ranges=model.highlights.ranges;
    if(document.querySelectorAll('#calendarReport [data-calendar-highlight]').length!==ranges.length)return false;
    if(!ranges.every(item=>{
      const card=document.querySelector(`#calendarReport [data-calendar-highlight="${item.key}"]`),text=card?.textContent||'';
      return text.includes(item.minimum.value.toLocaleString('pt-BR',{maximumFractionDigits:1}))&&text.includes(item.maximum.value.toLocaleString('pt-BR',{maximumFractionDigits:1}))&&text.includes(`${item.count} de ${item.expectedDays} dias encerrados com valor`);
    }))return false;
    const coincidence=document.querySelector('#calendarReport [data-calendar-coincidence]');
    if((coincidence?.dataset.calendarCoincidence||null)!==(model.highlights.coincidence?.date||null))return false;
    const bars=[...document.querySelectorAll('#calendarReport .ltsCalendarGroupBar')],groups=model.training.recordedGroups;
    if(bars.length){
      if(bars.length!==groups.length)return false;
      const maximum=Math.max(...groups.map(group=>group.primary));
      if(!bars.every((bar,i)=>Number(bar.querySelector('rect:last-child')?.getAttribute('width'))===Number((280*groups[i].primary/maximum).toFixed(2))))return false;
    }
    return document.documentElement.scrollWidth<=innerWidth+1;
  });
  if(!calendarHighlightsMatch)throw new Error('Published descriptive ranges or training graphic do not match the authenticated dated source model; private values withheld.');
  await page.screenshot({path:`${evidenceDir}/mobile-calendar-nutrients.png`,fullPage:true});
  verificationStage='report-section-links';
  const reports=await page.evaluate(()=>({period:document.querySelector('#analysisPeriod')?.value||'',sections:['reportComposition','reportLabs'].map(id=>Boolean(document.querySelector('#'+id))),axes:[...document.querySelectorAll('.ltsUsefulReports .ltsContextAxis')].map(e=>e.textContent)}));
  if(!reports.period||!reports.sections.every(Boolean))throw new Error('mobile useful reports are missing');
  if(reports.axes.length&&new Set(reports.axes).size!==1)throw new Error('mobile report calendars disagree');
  await assertNoHorizontalOverflow();
  await assertStableMobileShell('mobile Recovery');
  await page.screenshot({path:`${evidenceDir}/mobile-recovery.png`});

  await waitForRoute('saude');
  await assertNoHorizontalOverflow();
  await assertStableMobileShell('mobile Labs');
  await page.screenshot({path:`${evidenceDir}/mobile-labs.png`});

  await waitForRoute('tratamentos');
  await assertNoHorizontalOverflow();
  await assertStableMobileShell('mobile Protocols');
  await page.screenshot({path:`${evidenceDir}/mobile-protocols.png`});

  await waitForRoute('evolucao');
  await assertNoHorizontalOverflow();
  if(await page.locator('.ltsEvolutionOverview').count()){
    await auditIntegratedEvolution(page);
    await assertMinimumReadableType('.ltsEvolutionReading,.ltsEvolutionChartNote,[data-evolution-overview-metric]',10.5,'mobile Evolution');
    await assertStableMobileShell('mobile Evolution');
    await page.screenshot({path:`${evidenceDir}/mobile-evolution.png`,fullPage:true});
  }else{
  await assertMinimumReadableType('.evoAxis,.evoDelta,.changeRow:not(.changeHead),[data-evolution-metric]',10.5,'mobile Evolution');
  await page.evaluate(()=>document.querySelector('#screenHost')?.scrollTo(0,0));
  await assertStableMobileShell('mobile Evolution');
  await page.screenshot({path:`${evidenceDir}/mobile-evolution.png`});
  await page.locator('.evolutionChangeTable').scrollIntoViewIfNeeded();
  await assertStableMobileShell('mobile Evolution changes');
  await page.screenshot({path:`${evidenceDir}/mobile-evolution-changes.png`});
  await page.locator('.evolutionTrainingRhythm').scrollIntoViewIfNeeded();
  await assertStableMobileShell('mobile Evolution training rhythm');
  await page.screenshot({path:`${evidenceDir}/mobile-evolution-training.png`});
  if(await page.locator('.segmentKinds').count()){
    await page.locator('.segmentKinds').scrollIntoViewIfNeeded();
    await assertMinimumReadableType('.segmentKindTitle b,.segmentKindTitle small,.segmentPair span,.segmentPair strong,.sideDifferenceHead small',10.5,'mobile Evolution segmental');
    await assertStableMobileShell('mobile Evolution segmental');
    await page.screenshot({path:`${evidenceDir}/mobile-evolution-segmental.png`});
  }
  }

  await waitForRoute('timeline');
  const timelineVisible=Number(await page.locator('.timelineSummary b').textContent());
  if(timelineVisible>50)throw new Error(`mobile Timeline rendered ${timelineVisible} records before progressive loading`);
  await assertNoHorizontalOverflow();
  await assertStableMobileShell('mobile Timeline');
  const days=await page.locator('[data-day-summary]').count();
  if(!days||await page.locator('#screenHost').getByText(/Tempo na cama\s*0[,.]0 h|1 ocorrências\b/).count())throw Error('Timeline summary, value or grammar check failed.');
  console.log('P2 real Timeline: opened via Data, progressive day summaries and mobile menu passed.');
  await page.screenshot({path:`${evidenceDir}/mobile-timeline.png`});

  await waitForRoute('dados');
  await assertNoHorizontalOverflow();
  await assertStableMobileShell('mobile Data');
  await page.screenshot({path:`${evidenceDir}/mobile-data.png`});
  await page.locator('#mobileNav [data-route="mais"]').click();
  await page.waitForSelector('#moreSheet:not(.hidden)',{timeout:30000});
  await assertStableMobileShell('mobile More');
  await page.screenshot({path:`${evidenceDir}/mobile-more.png`});
  await page.locator('#closeMore').click();
  await page.locator('#mobileNav [data-route="evolucao"]').click();

  verificationStage='deep-history';
  await runDepthChecks(page,{appUrl,supabaseUrl,supabaseKey,evidenceDir,waitForRoute,assertStableMobileShell});

  verificationStage='owner-browser-flows';
  await verifyOwnerBrowserFlows(page,{appUrl,evidenceDir,expectedBuild});

  verificationStage='reviewed-laboratory-presentation';
  await verifyReviewedLaboratoryPresentation(page,{waitForRoute,evidenceDir});

  await waitForRoute('treinos');
  verificationStage='training-device-records';
  await verifyTrainingDeviceRecords(page);

  verificationStage='sign-out';
  await page.evaluate(async ({url,key})=>{const client=window.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});await client.auth.signOut({scope:'local'});},{url:supabaseUrl,key:supabaseKey});
  if(runtimeErrorCount){const error=new Error('Browser runtime errors occurred during real authenticated E2E');error.auditCode='runtime-errors';throw error;}
  console.log(`LTS Health real authenticated E2E passed; integrity=${JSON.stringify({orphanExercises:integrity.orphanExercises,orphanSetsByWorkout:integrity.orphanSetsByWorkout,orphanSetsByExercise:integrity.orphanSetsByExercise,orphanEvidence:integrity.orphanEvidence,canonicalBoundaryViolations:integrity.canonicalBoundaryViolations})}`);
}catch(error){
  const auditCode=String(error?.auditCode||'');
  if(/^depth-check-\d{1,3}$/.test(auditCode)||/^lab-reviewed-(?:read|loaded|identity|eligibility|collection-card|collection-value|collection-reference|graph-point|graph-original|overflow|final-integrity)$/.test(auditCode)||/^owner-flow-(?:auth|home|workout|workout-return|labs|water|receipts|integrations|geometry|runtime)$/.test(auditCode)||['nutrition-contrast','runtime-errors','review-closed-means','review-water-presence','review-water-values'].includes(auditCode))verificationStage+=` (${auditCode})`;
  console.log('Real-auth bounded failure evidence: '+JSON.stringify({runtimeErrorCount,runtimeErrorKinds,runtimeCategories,network:networkFailures.failures,networkCounts:networkFailures.counts}));
  try{await page.screenshot({path:`${evidenceDir}/e2e-failure.png`,fullPage:true});}catch{}
  throw new Error(`Real authenticated verification failed in ${verificationStage}; private details are withheld from public logs. Inspect the encrypted evidence.`);
}finally{networkFailures.stop();await browser.close();}

