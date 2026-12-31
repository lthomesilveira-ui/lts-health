import assert from 'node:assert/strict';

async function revealReading(page,key){
  const details=page.locator('details[data-disclosure="'+key+'"]');
  await details.locator(':scope > summary').waitFor();
  if(!await details.evaluate(node=>node.open))await details.locator(':scope > summary').click();
}
import {mkdirSync} from 'node:fs';
import {chromium} from 'playwright';

// Exercises the integrated production renderer with a synthetic service, not ?fixture.
// Real authenticated release proof is a separate mandatory gate.
const base=process.env.LTS_HEALTH_BASE_URL||'http://127.0.0.1:4173/v2/';
const parsed=new URL(base);assert.equal(parsed.protocol,'http:');assert.ok(['127.0.0.1','localhost'].includes(parsed.hostname),'synthetic gate only targets loopback');assert.equal(parsed.pathname,'/v2/');assert.equal(parsed.search,'','never use fixture mode or a remote source');
const dir='v2/history-depth-evidence';mkdirSync(dir,{recursive:true});
const db={};
db.health_workouts=Array.from({length:36},(_,i)=>({source_record_id:`w-${i}`,workout_date:`${i<18?'2025':'2026'}-01-${String(i%18+1).padStart(2,'0')}`,workout_type:`Sessão sintética ${i}`,location:'Local sintético',duration_minutes:40,heart_rate_avg:100,heart_rate_min:60,heart_rate_max:120,is_canonical:true,record_status:'validated',source:'Teste',muscle_groups:['Grupo sintético']}));
db.health_workout_exercises=db.health_workouts.map((w,i)=>({source_record_id:`ex-${i}`,workout_source_record_id:w.source_record_id,workout_date:w.workout_date,order_index:1,exercise:'Exercício sintético',machine:'Equipamento sintético',source:'Teste'}));
db.health_workout_sets=db.health_workouts.map((w,i)=>({source_record_id:`s-${i}`,workout_source_record_id:w.source_record_id,exercise_source_record_id:`ex-${i}`,workout_date:w.workout_date,set_index:1,phase:'working',weight:20+i%4,weight_unit:'kg',reps_numeric:10,source:'Teste'}));
db.health_body_composition=Array.from({length:30},(_,i)=>({source_record_id:`b-${i}`,measured_at:`2024-${i<28?'01':'02'}-${String(i%28+1).padStart(2,'0')}`,source:'Teste',source_file:'synthetic.csv',weight_kg:70+i%3,body_fat_pct:20,skeletal_muscle_mass_kg:30,fat_mass_kg:14,body_water_l:40}));
// Two invented records form a documented positive-control cohort; the other
// 28 remain model-unknown and must never acquire comparison eligibility.
for(const row of db.health_body_composition.slice(0,2))row.device_name='Modelo sintético de teste';
Object.assign(db.health_body_composition[0],{waist_hip_ratio:0.834,bmr_kcal:1678.25,visceral_fat_level:4});
db.health_segmental_composition=db.health_body_composition.map((r,i)=>({source_record_id:`seg-${i}`,measured_at:r.measured_at,source:'Teste',source_file:'synthetic.csv',lean_right_arm_kg:3,lean_left_arm_kg:3,lean_trunk_kg:20,lean_right_leg_kg:7,lean_left_leg_kg:7,fat_right_arm_kg:1,fat_left_arm_kg:1,fat_trunk_kg:6,fat_right_leg_kg:2,fat_left_leg_kg:2}));
db.health_lab_results=Array.from({length:22},(_,i)=>Array.from({length:25},(_,j)=>({source_record_id:`lab-${i}-${j}`,biomarker:`Marcador ${String(i+1).padStart(2,'0')}`,collection_date:`2024-01-${String(j+1).padStart(2,'0')}`,laboratory:'Laboratório A sintético',unit:'u',result_numeric:10+j%4,result_raw:String(10+j%4),reference_range:'Faixa sintética',source:'Teste'}))).flat();
db.health_lab_results.push({source_record_id:'text-only',biomarker:'Marcador textual único',collection_date:'2026-01-01',laboratory:'Laboratório A sintético',result_raw:'Resultado textual sintético',source:'Teste'});
for(let j=1;j<4;j++)db.health_lab_results.push({source_record_id:`other-${j}`,biomarker:'Marcador 01',collection_date:`2025-02-0${j}`,laboratory:'Laboratório B sintético',unit:'outra unidade',result_numeric:j,result_raw:String(j),source:'Teste'});
const service=`
window.__depthDb=${JSON.stringify(db)};window.__qaMutations=[];
const mutation=(kind,target)=>{window.__qaMutations.push({kind,target});throw new Error('Synthetic browser gate forbids writes: '+kind+' '+target);};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:{user:{id:'synthetic-user'}}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({error:null})},
 functions:{invoke:async(name,args)=>{if(args?.body?.action!=='status')return mutation('invoke',name);return {data:{configured:false,connected:false,received:false},error:null};}},
 rpc:name=>mutation('rpc',name),storage:{from:name=>({upload:()=>mutation('upload',name),remove:()=>mutation('remove',name)})},
 from(table){
  let from=0,to=999;const filters=[],orders=[];
  const rows=()=>{const list=(window.__depthDb[table]||[]).filter(row=>filters.every(([key,value])=>row[key]===value));return list.slice().sort((a,b)=>{for(const[key,ascending]of orders){const c=String(a[key]??'').localeCompare(String(b[key]??''));if(c)return ascending?c:-c;}return 0;});};
  const q={select(){return q;},eq(key,value){filters.push([key,value]);return q;},is(key,value){filters.push([key,value]);return q;},range(a,b){from=a;to=b;return q;},order(key,options={}){orders.push([key,options.ascending!==false]);return q;},limit(n){to=from+n-1;return q;},
   maybeSingle:async()=>({data:rows()[0]||null,error:null}),
   then(resolve,reject){return Promise.resolve({data:window.__failTable===table?null:rows().slice(from,to+1),error:window.__failTable===table?{message:'Synthetic read failure'}:null}).then(resolve,reject);}
  };
  for(const name of ['insert','update','upsert','delete'])q[name]=()=>mutation(name,table);
  return q;
 }
})};`;
const browser=await chromium.launch({headless:true,...(process.env.LTS_BROWSER_PATH?{executablePath:process.env.LTS_BROWSER_PATH}:{}),args:['--no-sandbox']});
const errors=[],external=[];
async function isolate(page){
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.href==='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js')return route.fulfill({contentType:'application/javascript',body:service});
  if(url.origin===parsed.origin&&route.request().method()==='GET')return route.continue();
  external.push({url:url.href,method:route.request().method()});return route.abort();
 });
}
async function stableHome(page){
  await page.waitForFunction(()=>{
    const root=document.querySelector('[data-health-dashboard]');
    if(!root||document.querySelector('#syncText')?.textContent!=='Atualizado'||document.querySelector('#screenHost')?.dataset.productLayoutRoute!=='hoje')return false;
    if(window.__gateHomeRoot!==root){window.__gateHomeRoot=root;window.__gateHomeStableFrames=0;}
    return ++window.__gateHomeStableFrames>=3;
  });
  const details=page.locator('[data-disclosure="cockpit-details"]');
  if(await details.count()&&!await details.evaluate(el=>el.open))await details.locator(':scope > summary').click();
}
async function overflow(page){
  const result=await page.evaluate(()=>({doc:document.documentElement.scrollWidth-window.innerWidth,host:document.getElementById('screenHost').scrollWidth-document.getElementById('screenHost').clientWidth}));
  assert.ok(result.doc<=1&&result.host<=1,`horizontal overflow ${JSON.stringify(result)}`);
}
const displayedDate=value=>value.split('-').reverse().join('/');
async function assertHistoricalPoints(page,selector,rows,dateKey,valueKey,unit,message){
  const ordered=[...rows].sort((a,b)=>a[dateKey].localeCompare(b[dateKey]));
  const expected=ordered.map(row=>`${displayedDate(row[dateKey])}: ${Number(row[valueKey]).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})} ${unit}`);
  assert.deepEqual(await page.locator(`${selector} .ltsDepthPlot circle title`).allTextContents(),expected,message);
  assert.deepEqual(await page.locator(`${selector} .ltsDepthAxis span`).allTextContents(),[displayedDate(ordered[0][dateKey]),displayedDate(ordered.at(-1)[dateKey])],'observed-date chart exposes the complete first/last endpoints');
}
async function goto(page,route,selector){await page.evaluate(r=>{location.hash='#'+r;},route);await page.waitForSelector(selector);await page.waitForTimeout(150);}
try{
 for(const [label,width,height] of [['desktop',1440,1000],['mobile',390,844],['small',320,740]]){
  const page=await browser.newPage({viewport:{width,height}});
  page.on('pageerror',e=>errors.push(e.message));
  await isolate(page);
  await page.goto(base+'#hoje');await page.locator('[data-week-pane="legacy"]').click();await page.waitForSelector('[data-health-dashboard]');await stableHome(page);assert.equal(await page.locator('[data-dashboard-card]').count(),7);assert.equal(await page.locator('[data-preview-readonly-banner]').count(),0);await page.locator('[data-dashboard-mode="period"]').click();await stableHome(page);await overflow(page);
  const independentBefore=await page.evaluate(async()=>{const {state}=await import('./src/core.js');return [state.ui.productCompositionPeriod,state.ui.productLabPeriod];});
  await page.locator('[data-home-period-select]').selectOption('all');
  await page.waitForFunction(()=>document.querySelector('[data-home-period-select]')?.value==='all');await stableHome(page);
  assert.equal(await page.locator('.studyCard.body').count(),1,'one shared body panel');
  assert.equal(await page.locator('.studyCard.body .studyPair').count(),3,'Home summarizes the first and last body records');
  assert.equal(await page.locator('.studyCard.body svg').count(),0,'body summary uses readable before/after values');
  assert.deepEqual(await page.locator('.studyPairDates span').allTextContents(),['','01/01','02/02','Diferença']);
  for(const [metric,first,last,delta] of [['weight_kg','70,0 kg','72,0 kg','+2,0 kg'],['fat_mass_kg','14,0 kg','14,0 kg','0,0 kg'],['skeletal_muscle_mass_kg','30,0 kg','30,0 kg','0,0 kg']]){
   const row=page.locator(`.studyCard.body .studyPair.${metric}`);
   assert.equal(await row.locator('span').innerText(),first);
   assert.equal(await row.locator('strong').innerText(),last);
   assert.equal(await row.locator('em').innerText(),delta);
  }
  const periods=await page.evaluate(async()=>{const {state}=await import('./src/core.js');return ['homePeriod','analysisPeriod','trainingPeriod','nutritionPeriod','productCompositionPeriod','productLabPeriod'].map(key=>state.ui[key]);});
  assert.deepEqual(periods.slice(0,4),Array(4).fill('all'),'Home retains its shared training/nutrition/analysis calendar');
  assert.deepEqual(periods.slice(4),independentBefore,'Home selection must not assign or overwrite body/lab windows');
  await page.locator('.studyCard.body details>summary').click();
  assert.ok(await page.locator('.studyCard.body [data-route="bio"]').isVisible(),'original assessments remain reachable from the body summary');
  await overflow(page);if(label!=='small')await page.screenshot({path:`${dir}/synthetic-${label}-home.png`});
  await goto(page,'treinos','.ltsTrainingV2 [data-coach-verdict]');
  const lastWorkout=page.locator('[data-coach-latest]');
  assert.equal(await lastWorkout.evaluate(el=>el.open),false,'last exercise list starts collapsed');
  await lastWorkout.locator(':scope > summary').click();
  await page.locator('.ltsTrainingV2 .ltsExerciseCard').first().waitFor();
  await page.locator('[data-depth-training-view="history"]').first().click();
  const seen=[];
  for(let i=0;i<3;i++){
   seen.push(...await page.locator('[data-depth-workout]').evaluateAll(es=>es.map(e=>e.dataset.depthWorkout)));
   if(i<2)await page.locator('[data-depth-page="productTrainingPage"]').last().click();
  }
  assert.equal(new Set(seen).size,36,'all workouts must be reachable past former 14 cap');
  assert.equal(await page.locator('[data-depth-workout]').last().getAttribute('data-depth-workout'),'w-0');
  await page.locator('[data-depth-workout]').last().click();
  assert.ok((await page.locator('.ltsTrainingV2 h1').textContent()).includes('Sessão sintética 0'));
  await page.locator('[data-depth-training-view="exercises"]').first().click();
  await page.locator('[data-depth-exercise]').first().click();
  await page.waitForSelector('.ltsExerciseHistory');await page.locator('[data-disclosure="exercise-working-history"] > summary').click();assert.equal(await page.locator('.ltsDepthPlot circle').count(),36);
  await assertHistoricalPoints(page,'.ltsExerciseHistory',db.health_workout_sets,'workout_date','weight','kg','training history retains every older eligible load');
  await overflow(page);
  await page.locator('[data-depth-training-view="history"]').first().click();
  assert.equal(await page.locator('[data-depth-workout]').last().getAttribute('data-depth-workout'),'w-0','return preserves pagination');
  await page.locator('#productTrainingQuery').fill('Sintética 0');
  assert.equal(await page.locator('[data-depth-workout]').count(),1);assert.equal(await page.locator('#productTrainingQuery').inputValue(),'Sintética 0');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'productTrainingQuery','search retains focus after rerender');
  await page.locator('[data-depth-clear="training"]').click();await page.locator('#productTrainingYear').selectOption('2025');assert.equal(await page.locator('[data-training-total]').getAttribute('data-training-total'),'18');
  await overflow(page);if(label!=='small')await page.screenshot({path:`${dir}/synthetic-${label}-training-history.png`});

  await goto(page,'saude','.ltsLabsV2');assert.equal(await page.locator('[data-depth-period="productLabPeriod"][data-value="all"]').getAttribute('aria-pressed'),'true','Exames opens its own full-history default');await page.locator('[data-depth-period="productLabPeriod"][data-value="all"]').click();await page.waitForSelector('[data-lab-catalogue]');
  assert.equal(await page.locator('#productLabMarkerSelect').inputValue(),'','no test result is selected on entry');
  assert.equal(await page.locator('.ltsLabsHero').count(),0,'the individual result requires a choice');
  assert.equal(await page.locator('#productLabMarkerSelect option').count(),24,'all 23 markers plus placeholder');
  await page.locator('#productLabMarkerSelect').selectOption('marcador textual unico');
  assert.ok((await page.locator('.ltsLabsHero').innerText()).includes('Resultado textual sintético'));assert.equal(await page.locator('.ltsDepthLine').count(),0);
  await revealReading(page,'labs-method');
  assert.match(await page.locator('[data-disclosure="labs-method"]').innerText(),/0 pontos exibidos de 1 resultado desta série\./);
  await overflow(page);if(label!=='small')await page.locator('[data-disclosure="labs-method"]').screenshot({path:`${dir}/synthetic-${label}-labs-textual-count.png`});
  await page.locator('#productLabMarkerSelect').selectOption('marcador 01');
  const sourceA=await page.locator('#productLabCohort option').evaluateAll(es=>es.find(e=>e.textContent.includes('Laboratório A')).value);
  await page.locator('#productLabCohort').selectOption(sourceA);await page.locator('[data-depth-period="productLabPeriod"][data-value="all"]').click();
  assert.equal(await page.locator('.ltsDepthPlot circle').count(),25,'all comparable points past former 12 cap');
  assert.equal(await page.locator('[data-lab-history-total]').getAttribute('data-lab-history-total'),'28');
  await page.locator('[data-depth-page="productLabPage"]').last().click();await page.locator('[data-depth-page="productLabPage"]').last().click();
  assert.equal(await page.locator('.ltsLabsHistoryRow').count(),8,'last page exposes oldest records');
  await page.locator('#productLabPoint').selectOption('0');assert.ok((await page.locator('.ltsPointReadout b').innerText()).includes('10'));
  await page.locator('#productLabQuery').fill('Marcador 22');assert.equal(await page.locator('#productLabMarkerSelect option').count(),2);await page.locator('[data-lab-marker="marcador 22"]').click();await overflow(page);
  if(label!=='small')await page.screenshot({path:`${dir}/synthetic-${label}-labs.png`});

  await goto(page,'bio','[data-disclosure="measurement-records"] > summary');
  assert.equal(await page.locator('.compositionMetricDelta,.ltsCompositionChange,[data-disclosure="measurement-change"]').count(),0);
  assert.equal(await page.locator('#productCompositionTrend').isVisible(),false);
  await revealReading(page,'measurement-records');
  assert.equal(await page.locator('[data-depth-period="productCompositionPeriod"][data-value="365"]').getAttribute('aria-pressed'),'true','Composition opens its own recent-year default independently of Home');
  assert.equal(await page.locator('.ltsCompositionChart circle').count(),0,'older observations are not substituted into the recent window');
  await revealReading(page,'measurements-about');
  assert.match(await page.locator('[data-composition-overview]').innerText(),/30 medições no histórico/,'the archive remains available before choosing all');
  await page.locator('[data-depth-period="productCompositionPeriod"][data-value="all"]').click();assert.equal(await page.locator('.ltsDepthPlot circle').count(),30);
  // Home intentionally shows a readable pair. Full raw series live in Composition.
  for(const [metric,label] of [['fat_mass_kg','fat'],['skeletal_muscle_mass_kg','muscle']]){
   await page.locator(`[data-composition-metric="${metric}"]`).click();
   await assertHistoricalPoints(page,'.ltsCompositionChart',db.health_body_composition,'measured_at',metric,'kg',`body history retains every eligible raw ${label} point`);
  }
  await page.locator('#productCompositionPoint').selectOption('9');
  assert.equal(await page.locator('#productCompositionPoint').inputValue(),'9');
  assert.equal(await page.locator('#productCompositionPoint option:checked').innerText(),'10/01/2024','an older measurement can be selected directly by its original date');
  assert.equal(await page.locator('.ltsCompositionChart circle.selected title').textContent(),'10/01/2024: 30,0 kg','selected point binds that date to the original observed value');
  assert.equal(await page.locator('.ltsCompositionChart .ltsPointReadout p[role="status"] b').innerText(),'30,0 kg');
  assert.equal(await page.locator('.ltsCompositionChart .ltsPointReadout p[role="status"] span').innerText(),'Teste','selected point exposes its original source, not an invented device');
  const pointDetail=page.locator('#productCompositionTrend [data-depth-composition-record]');
  assert.match(await pointDetail.innerText(),/10\/01\/2024/,'the contextual detail action follows the explicitly selected point');
  await pointDetail.click();await page.waitForSelector('[data-composition-view="detail"]');
  assert.match(await page.locator('.ltsHistoryContext').innerText(),/10\/01\/2024/);
  await revealReading(page,'measurement-source');
  assert.equal(await page.locator('[data-disclosure="measurement-source"] b').first().innerText(),'Teste','detail keeps the selected point source');
  await page.locator('[data-depth-composition-back]').last().click();
  await revealReading(page,'measurement-records');
  assert.equal(await page.locator('#productCompositionPoint').inputValue(),'9','return keeps the selected chart point');
  await page.locator('#productCompositionPoint').focus();await page.locator('#productCompositionPoint').press('ArrowDown');
  assert.equal(await page.locator('#productCompositionPoint').evaluate(el=>el===document.activeElement),true,'historical measurement selector retains keyboard focus');
  await page.locator('[data-composition-metric="weight_kg"]').click();assert.equal(await page.locator('[data-composition-metric="weight_kg"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('.ltsCompositionChart .ltsDepthPlot').count(),0,'weight lookup is a raw record, not a trend');
  assert.equal(await page.locator('#productCompositionPoint option').count(),30);
  await revealReading(page,'measurement-history');
  const ids=[];for(let i=0;i<4;i++){ids.push(...await page.locator('.ltsCompositionHistoryList [data-depth-composition-record]').evaluateAll(es=>es.map(e=>e.dataset.depthCompositionRecord)));if(i<3)await page.locator('[data-depth-page="productCompositionPage"]').last().click();}
  assert.equal(new Set(ids).size,30,'all body records past former 8 cap');await page.locator('.ltsCompositionHistoryList [data-depth-composition-record]').last().click();
  await page.waitForSelector('.ltsSegmentTable');assert.equal(await page.locator('.ltsSegmentTable tbody tr').count(),5);await overflow(page);
  const details=page.locator('.ltsRecordDetails .ltsDetailGrid > div');
  assert.equal(await details.filter({hasText:'Relação cintura/quadril'}).locator('b').innerText(),'0,834');
  assert.equal(await details.filter({hasText:'Metabolismo basal estimado'}).locator('b').innerText(),'1.678,25 kcal');
  assert.equal(await details.filter({hasText:'Nível de gordura visceral'}).locator('b').innerText(),'4');
  if(label!=='small')await page.screenshot({path:`${dir}/synthetic-${label}-measurement.png`});
  await page.locator('[data-depth-composition-back]').last().click();assert.equal(await page.locator('.ltsCompositionHistoryList [data-depth-composition-record]').last().getAttribute('data-depth-composition-record'),'b-0');
  assert.equal(await page.locator('[data-disclosure="product-composition-compare"]').count(),0,'all-source observed history does not offer cross-source comparisons');
  await revealReading(page,'measurement-records');
  await page.locator('#productCompositionSource').selectOption({label:'Teste'});
  assert.equal(await page.locator('#productCompositionPoint option').count(),28,'all original weights remain available by date');
  await page.locator('[data-composition-metric="fat_mass_kg"]').click();
  assert.equal(await page.locator('.ltsCompositionChart circle').count(),28,'all model-unknown observations remain visible');
  assert.equal(await page.locator('.ltsCompositionChart .ltsDepthLine').count(),0,'unknown model cannot create a connected line');
  assert.equal(await page.locator('[data-disclosure="product-composition-compare"]').count(),0,'unknown model cannot create an automatic difference');
  await page.locator('#productCompositionSource').selectOption({label:'Modelo sintético de teste'});
  assert.equal(await page.locator('.ltsCompositionChart circle').count(),2,'the documented synthetic cohort is separate');
  assert.equal(await page.locator('.ltsCompositionChart .ltsDepthLine').count(),1);
  const selectedDetail=page.locator('#productCompositionTrend [data-depth-composition-record]');
  assert.equal(await selectedDetail.getAttribute('data-depth-composition-record'),'b-1','the contextual detail action follows the selected source');
  assert.match(await selectedDetail.innerText(),/02\/01\/2024/,'the contextual detail action names the selected measurement date');
  await selectedDetail.click();await page.waitForSelector('[data-composition-view="detail"]');
  assert.match(await page.locator('.ltsHistoryContext').innerText(),/02\/01\/2024/);
  await revealReading(page,'measurement-source');
  assert.equal(await page.locator('[data-disclosure="measurement-source"] b').first().innerText(),'Modelo sintético de teste','detail keeps the selected source');
  await page.locator('[data-depth-composition-back]').last().click();
  await revealReading(page,'measurement-records');
  assert.equal(await page.locator('#productCompositionSource option:checked').textContent(),'Modelo sintético de teste','return keeps the selected source');
  await page.locator('[data-disclosure="product-composition-compare"] summary').click();await page.locator('#productCompareA').selectOption('b-0');await page.locator('#productCompareB').selectOption('b-1');assert.ok(await page.locator('[data-disclosure="product-composition-compare"]').getAttribute('open')!==null);
  assert.match(await page.locator('[data-disclosure="product-composition-compare"]').innerText(),/Peso\s*\+1,0 kg/,'positive control compares only the two documented records');await overflow(page);

  await goto(page,'analise','.ltsUsefulReports');
  await revealReading(page,'report-reading-depth');
  await page.locator('#analysisPeriod').selectOption('all');
  await page.locator('[data-report-section="reportComposition"]').click();
  assert.equal(await page.locator('#reportLabMarker option').count(),23,'reports expose all markers, including qualitative results');
  const reportAxes=await page.locator('.ltsUsefulReports .ltsContextAxis').allTextContents();
  assert.ok(reportAxes.length>=4&&new Set(reportAxes).size===1,'report panels share one historical calendar');
  await page.locator('#reportRegion').selectOption('left_arm');
  await page.locator('#reportSegmentMetric').selectOption('fat');
  assert.equal(await page.locator('#reportRegion').inputValue(),'left_arm');
  assert.equal(await page.locator('#reportSegmentMetric').inputValue(),'fat');
  assert.equal(await page.locator('#reportSegmental tbody tr').count(),5,'all regions shown together');
  await page.locator('#reportLabQuery').fill('Marcador 22');
  await page.waitForFunction(()=>document.querySelectorAll('#reportLabs [data-report-marker]').length===1&&document.querySelector('#reportLabQuery')?.value==='Marcador 22');
  assert.equal(await page.locator('#reportLabs [data-report-marker]').count(),1);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'reportLabQuery','report search retains keyboard focus');
  await page.locator('[data-report-marker="marcador 22"]').click();
  await page.waitForFunction(()=>document.querySelector('#reportLabMarker')?.value==='marcador 22');
  assert.equal(await page.locator('#reportLabMarker').inputValue(),'marcador 22');
  assert.equal(await page.locator('#reportLabPoint option').count(),25,'no historical graph cap');
  await page.locator('#reportLabPoint').selectOption('0');
  await page.waitForFunction(()=>document.querySelector('#reportLabPoint')?.value==='0'&&document.querySelector('#reportLabs .ltsReportContext[role="status"]')?.textContent.includes('Faixa sintética'));
  assert.ok((await page.locator('#reportLabs .ltsReportContext[role="status"]').innerText()).includes('Faixa sintética'),'selected point shows its own reference');
  assert.equal(await page.locator('#reportLabs .ltsContextLine').count(),0,'unknown methods cannot create connected trend');
  await page.locator('#reportLabQuery').fill('');
  await page.waitForFunction(()=>document.querySelectorAll('#reportLabs [data-report-marker]').length===10&&document.querySelector('#reportLabQuery')?.value==='');
  await page.locator('[data-report-page="reportLabPage"]').last().click();
  await page.waitForFunction(()=>document.querySelector('#reportLabs [data-report-marker]')?.getAttribute('data-report-marker')==='marcador 11');
  assert.equal(await page.locator('#reportLabs [data-report-marker]').count(),10,'report comparison pagination is interactive');
  await overflow(page);
  if(label!=='small'){await page.locator('#reportSegmental').scrollIntoViewIfNeeded();await page.screenshot({path:`${dir}/synthetic-${label}-reports.png`});}
  await page.locator('#analysisPeriod').selectOption('30');
  assert.ok((await page.locator('.ltsReportHeader').innerText()).includes('Janela termina hoje'),'empty recent windows remain explicit');
  await overflow(page);

  // A partial known total is useful, but cannot become a complete-period delta.
  await page.evaluate(()=>{
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const d=new Date(`${today}T12:00:00Z`);d.setUTCDate(d.getUTCDate()-40);const prior=d.toISOString().slice(0,10);
    window.__depthDb.health_workouts=[{source_record_id:'duration-prior',workout_date:prior,is_canonical:true,duration_minutes:50},{source_record_id:'duration-known',workout_date:today,is_canonical:true,duration_minutes:40},{source_record_id:'duration-missing',workout_date:today,is_canonical:true,duration_minutes:null}];
    const water=(metric_date,value)=>({metric_date,value,metric_type:'dietary_water_ml',source_family:'myfitnesspal',source_name:'MyFitnessPal',canonical_status:'canonical',confidence:'account_authenticated_export',unit:'mL'});
    window.__depthDb.health_source_daily_metrics=[water(today,2000),water(today,2000),water(prior,1000)];
  });
  await page.locator('#refreshBtn').click();
  await page.waitForFunction(()=>document.querySelector('#reportPeriods')?.textContent.includes('1 de 2 sessões com duração'));
  await page.locator('[data-report-section="reportPeriods"]').click();
  if(label!=='desktop'){
    const retry=await page.locator('#refreshBtn').boundingBox();
    assert.ok(retry?.width>=44&&retry?.height>=44,'report retry remains visible with a phone-sized touch target');
  }
  const structuredSetsRow=page.locator('#reportPeriods tbody tr').filter({hasText:'Séries estruturadas'});
  const structuredSetsText=await structuredSetsRow.innerText();
  assert.equal((structuredSetsText.match(/Sem séries estruturadas/g)||[]).length,2,'recorded sessions without structured sets must not form a zero baseline');
  assert.ok(structuredSetsText.includes('Cobertura incompleta'),'missing historical set detail cannot produce a numerical difference');
  const structuredSetCells=await structuredSetsRow.locator('td').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right};}));
  assert.ok(structuredSetCells.every(r=>r.left>=0&&r.right<=width),'structured-set coverage remains readable inside the viewport');
  const durationRow=page.locator('#reportPeriods tbody tr').filter({hasText:'Tempo registrado dos treinos'});
  assert.ok((await durationRow.innerText()).includes('40 min'));
  assert.ok((await durationRow.innerText()).includes('Cobertura incompleta'));
  if(label!=='desktop'){
    const values=await durationRow.locator('td').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top};}));
    assert.ok(values.every(r=>r.left>=0&&r.right<=width), 'all three period values must be visible without swiping');
    assert.ok(values.every(r=>Math.abs(r.top-values[0].top)<2),'prior/current/difference share a phone row');
  }
  const waterRow=page.locator('#reportPeriods tbody tr').filter({hasText:'Água por dia registrado'});
  assert.ok((await waterRow.innerText()).includes('1 de 30 dias com valor'));
  assert.ok((await waterRow.innerText()).includes('+1.000 mL'));
  await page.locator('[data-report-section="reportHydration"]').click();
  assert.equal(await page.locator('#reportHydration circle').count(),0,'sparse hydration does not imply a trend');
  assert.match(await page.locator('#reportHydration').innerText(),/2\.000 mL/,'received water total remains visible without an average');
  await overflow(page);
  if(label!=='small'){await page.locator('#reportPeriods').scrollIntoViewIfNeeded();await page.screenshot({path:`${dir}/synthetic-${label}-duration-water.png`});}
  await page.evaluate(()=>{window.__failTable='health_source_daily_metrics';});await page.locator('#refreshBtn').click();
  await page.waitForFunction(()=>document.querySelector('#reportHydration')?.textContent.includes('Não foi possível atualizar os registros de água'));
  assert.equal(await page.locator('#reportHydration .ltsContextPlot').count(),0,'failed source must hide stale water');
  await page.evaluate(()=>{window.__failTable='';});

  // Explicit read failure is not a valid empty dataset and cannot show stale hero.
  await goto(page,'saude','.ltsLabsV2');await page.locator('[data-depth-period="productLabPeriod"][data-value="all"]').click();await page.locator('#productLabQuery').fill('');await page.locator('#productLabMarkerSelect').selectOption('marcador 01');await page.waitForSelector('.ltsLabsHero');await page.evaluate(()=>{window.__failTable='health_lab_results';});await page.locator('#refreshBtn').click();await page.waitForSelector('.ltsLabsV2 .ltsDepthError');assert.equal(await page.locator('.ltsLabsHero').count(),0);
  await page.evaluate(()=>{window.__failTable='';window.__depthDb.health_lab_results=[];});await page.locator('#refreshBtn').click();await page.waitForSelector('.ltsLabsV2 .ltsEmptyCard');assert.equal(await page.locator('.ltsDepthError').count(),0);await overflow(page);
  assert.deepEqual(await page.evaluate(()=>window.__qaMutations),[],'synthetic navigation and inspection perform no writes');
  await page.close();
 }
 assert.deepEqual(external,[],'all unexpected external requests are blocked');assert.deepEqual(errors,[]);console.log('Integrated production synthetic browser gate passed in desktop, 390px and 320px: all histories, filtering, selection, units, details, return and read failures.');
}finally{await browser.close();}
