// Playwright regression for the unmodified Pages build. --published downloads
// the live assets. A disposable browser uses only the synthetic SDK below.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';

const live=process.argv.includes('--published');
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17549/v2/';
const src=fileURLToPath(new URL('./',import.meta.url)),root=path.resolve(process.env.LTS_MEAL_BUILD||src);
const dir=process.env.LTS_TEST_CAPTURE;
if(dir)await mkdir(dir,{recursive:true});
const build=(await readFile(path.join(src,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const width=Number(process.env.LTS_TEST_WIDTH||390),height=width===320?568:width===375?667:844;
const now='2026-12-31T12:00:00-03:00',timezoneId='America/Sao_Paulo';
const log={build,base,engine:engine.name(),width,height,now,timezoneId,synthetic:true,
 assets:{},periods:{},operations:[],errors:[],blocked:[]};

// Eight closed weeks ending on Dec 30. Each seven-day offset vector has zero
// sum, so the expected averages below do not depend on application code.
const db={
 health_daily_nutrition:[],health_source_daily_metrics:[],health_body_composition:[],
 health_workouts:[],health_workout_exercises:[],health_workout_sets:[],
 health_personal_goals:[{effective_from:'2026-01-01',calories_kcal:2600,protein_g:190,water_ml:3000}],
 health_meal_diary:[{entry_id:'a53c4ae2-9796-4f42-8578-08f1a70b40b0',user_id:'synthetic-review-user',
  kind:'meal',entry_date:'2026-12-31',created_at:'2026-12-31T11:18:00Z',meal_slot:'breakfast',photo_used:false,
  items:[{food:'Omelete com pão',grams:165,kcal:358,protein:21,carbs:28,fat:18,fiber:2}]}],
 health_water_diary:[{entry_id:'day-water',entry_date:'2026-12-31',kind:'drink',volume_ml:1400,scope:'live',user_id:'synthetic-review-user'}]
};
const weeks=[
 // kcal, protein, closing kg, sleep minutes, training days
 [2500,151,100.4,393,'0100100'], [2560,163,100.2,425,'1010010'],
 [2430,165,100.4,403,'1101010'], [2510,165,99.9,423,'0101001'],
 [2350,173,99.7,432,'0110101'],  [2420,175,99.5,438,'1101101'],
 [2300,179,99.1,440,'1010010'],  [2370,189,98.7,458,'1101011']
];
for(let i=0;i<56;i++){
 const w=Math.floor(i/7),d=i%7;
 const date=new Date(Date.UTC(2026,11,i-25,12)).toISOString().slice(0,10);
 const [kcal,protein,weight,minutes,sessions]=weeks[w];
 const offset=(values,step=1)=>values[(d+step*(7-w))%7];
 db.health_daily_nutrition.push({source_record_id:'food-'+i,nutrition_date:date,source:'Diário',
  calories_kcal:kcal+offset([-80,150,60,-180,20,-60,90]),protein_g:protein+offset([-14,-5,8,2,-7,4,12],2)});
 db.health_source_daily_metrics.push({source_record_id:'sleep-'+i,metric_date:date,source_name:'Relógio',
  source_family:'watch',canonical_status:'canonical',metric_type:'sleep_duration_h',unit:'h',
  value:(minutes+offset([-22,6,-12,23,9,-17,13],3))/60});
 const kg=Number((weight+[0.5,0.3,0.4,0.1,-0.1,0.2,0][d]).toFixed(1));
 db.health_body_composition.push({source_record_id:'body-'+i,measured_at:date,weight_kg:kg,body_fat_pct:19.2,
  skeletal_muscle_mass_kg:45.5,fat_mass_kg:Number((kg*0.192).toFixed(1)),device_name:'Balança',source:'Bioimpedância'});
 if(sessions[d]==='0')continue;
 const workout_source_record_id='workout-'+i,workout_date=date;
 db.health_workouts.push({source_record_id:workout_source_record_id,workout_date,workout_type:'Musculação',
  is_canonical:true,location:'Academia Central',source:'Diário'});
 ['Supino reto','Remada baixa','Leg press'].forEach((exercise,j)=>{
  const exercise_source_record_id='exercise-'+i+'-'+j;
  db.health_workout_exercises.push({workout_date,workout_source_record_id,source_record_id:exercise_source_record_id,
   exercise,machine:'Estação '+(j+1),muscle_group:['Peito','Costas','Pernas'][j],order_index:j+1});
  for(let s=1;s<=3;s++)db.health_workout_sets.push({workout_date,workout_source_record_id,exercise_source_record_id,
   source_record_id:exercise_source_record_id+'-'+s,set_index:s,phase:'working',weight:[60,70,150][j],
   weight_unit:'kg',reps_numeric:10-s,technique:'straight_set'});
 });
}
const expected={
 7:{current:['2026-12-24','2026-12-30'],previous:['2026-12-17','2026-12-23'],
  energy:[2370,70],protein:[189,10],weight:[98.7,-0.4],training:[5,2],sleep:[458/60,18/60]},
 28:{current:['2026-12-03','2026-12-30'],previous:['2026-11-05','2026-12-02'],
  energy:[2360,-140],protein:[179,18],weight:[98.7,-1.2],training:[17,5],sleep:[442/60,31/60]}
};

const sdk=reviewService(db);
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId,serviceWorkers:'block'});
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()==='GET'){
  if(url.pathname.endsWith('/supabase.js')&&(url.href.startsWith(base)||url.origin==='https://cdn.jsdelivr.net'))
   return route.fulfill({body:sdk,contentType:'application/javascript'});
  if(url.href.startsWith(base)){
   if(live)return route.continue();
   const file=path.resolve(root,url.pathname.slice(4)||'index.html');
   if(file.startsWith(root+path.sep))return route.fulfill({path:file});
  }
 }
 log.blocked.push(req.method()+' '+url.pathname);return route.abort();
});
const page=await context.newPage();
page.setDefaultTimeout(15000);
page.on('pageerror',e=>log.errors.push(e.message));
const assets=[];
page.on('response',r=>{
 const url=new URL(r.url());
 if(!url.href.startsWith(base)||!/\/(release\/(health\.js|health\.css|week\.js)|src\/core\.js)$/.test(url.pathname))return;
 assets.push(r.body().then(bytes=>{log.assets[path.basename(url.pathname)]={status:r.status(),url:url.href,sha256:createHash('sha256').update(bytes).digest('hex')};}));
});
const shot=async name=>{if(dir)await page.screenshot({path:path.join(dir,name+'.png'),scale:'css',animations:'disabled'});};
const settled=()=>page.evaluate(async()=>{
 await document.fonts.ready;
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
});
const nav=route=>page.locator('#mobileNav button[data-route="'+route+'"]');
const period=n=>page.locator('button[data-trend-period="'+n+'"]');
const host=page.locator('#screenHost');
const names={energy:'Calorias',protein:'Proteína',weight:'Peso',training:'Treinos',sleep:'Sono'};
const reading=(key,value)=>key==='sleep'?Math.floor(value)+'h'+String(Math.round(value*60)%60).padStart(2,'0'):
 value.toLocaleString('pt-BR',{minimumFractionDigits:key==='weight'?1:0});
const near=(actual,number,label)=>assert.ok(actual!==null&&actual!==''&&Math.abs(Number(actual)-number)<1e-6,label+' '+actual+' ≠ '+number);
const short=iso=>iso.slice(8)+'/'+iso.slice(5,7);
const checksum=async()=>createHash('sha256').update(await page.evaluate(()=>JSON.stringify(window.__reviewDb))).digest('hex');

async function checkPeriod(n){
 const sample=expected[n];
 await page.locator('button[data-trend-period="'+n+'"][aria-pressed=true]').waitFor();
 await host.locator('[data-trend-card=energy] [data-trend-value][data-number]:not([data-number=""])').waitFor();
 await settled();
 assert.equal(new URL(page.url()).hash,'#tendencias');
 assert.equal(await nav('tendencias').getAttribute('aria-current'),'page');
 assert.equal(await host.locator('[data-trend-card]').count(),5);
 assert.equal(await host.locator('[data-trend-period]').count(),2);
 for(const days of [7,28]){
  const button=period(days),box=await button.boundingBox();
  assert.equal(await button.getAttribute('aria-pressed'),String(n===days));
  assert.ok(box.width>=44&&box.height>=44&&box.y>=0&&box.x+box.width<=width+1,days+' days button');
 }
 const ui=await host.evaluate(el=>({
  text:el.innerText,scroll:el.scrollTop,horizontalOverflow:Math.max(el.scrollWidth-el.clientWidth,document.documentElement.scrollWidth-innerWidth),
  navTop:document.querySelector('#mobileNav').getBoundingClientRect().top
 }));
 assert.ok(ui.horizontalOverflow<=1);
 assert.equal(ui.scroll,0);
 const calendar=await host.locator('.trendDates').innerText();
 assert.deepEqual(calendar.match(/\d\d\/\d\d/g),[...sample.current,...sample.previous].map(short));
 assert.ok((await host.locator('.trendRule').innerText()).includes(n+' dias encerrados'));
 const result=log.periods[n]={current:sample.current,previous:sample.previous,...ui,cards:{}};
 for(const [key,name] of Object.entries(names)){
  const card=host.locator('[data-trend-card="'+key+'"]');
  assert.equal(await card.locator('h2').innerText(),name);
  const chart=card.locator('svg[data-trend-chart]');
  assert.ok(await chart.isVisible(),key+' sparkline');
  const labels=await chart.getAttribute('aria-label');
  assert.deepEqual(labels.match(/\d\d\/\d\d/g),db.health_daily_nutrition.slice(-n).map(r=>short(r.nutrition_date)),key+' chart dates');
  const count=key==='training'?await chart.locator('rect').count():
   (await chart.locator('path[stroke]').getAttribute('d')).match(/[ML]/g).length;
  assert.equal(count,n,key+' plotted days');
  const bounds=await card.evaluate(el=>{
   const r=el.getBoundingClientRect(),svg=el.querySelector('svg[data-trend-chart]'),box=svg.getBBox();
   return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,
    chartWidth:box.width,chartHeight:box.height,visible:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
  });
  assert.ok(bounds.chartWidth>0&&bounds.chartHeight>0,key+' empty trend');
  assert.ok(bounds.left>=0&&bounds.right<=width+1,key+' clipped');
  if(height===844)assert.ok(bounds.visible&&bounds.top>=0&&bounds.bottom<=ui.navTop+1,key+' below fold '+JSON.stringify(bounds));
  const [value,delta]=sample[key];
  const coverage=await card.locator('.trendPlot span').innerText();
  assert.equal(coverage,key==='training'?value+'/'+n+' dias ativos':n+'/'+n+' dias');
  const current=card.locator('[data-trend-value]'),change=card.locator('[data-trend-delta]');
  near(await current.getAttribute('data-number'),value,key+' value');
  near(await change.getAttribute('data-number'),delta,key+' delta');
  assert.ok(await current.isVisible()&&await change.isVisible());
  const shown=await current.innerText(),difference=await change.innerText();
  const prior=await card.locator('.trendChange span:last-child').innerText();
  const signed=(delta<0?'−':'+')+Math.abs(key==='sleep'?Math.round(delta*60):delta).toLocaleString('pt-BR');
  assert.ok(shown.replace(/\s/g,'').startsWith(reading(key,value)),key+' '+shown);
  assert.ok(prior.replace(/\s/g,'').startsWith('Antes'+reading(key,value-delta)),key+' '+prior);
  assert.ok(difference.replace(/\s/g,'').startsWith('Δ'+signed),key+' '+difference+' expected '+signed);
  result.cards[key]={name,value,delta,shown,difference,prior,coverage,bounds,plottedDays:count};
 }
 await shot(n+'dias');
}

async function checkOperation(route,name,rootSelector,action,retained,removed){
 if(route==='bio'){
  await nav('mais').tap();
  await page.locator('#moreSheet [data-route=bio]').tap();
 }else await nav(route).tap();
 await host.locator(rootSelector).waitFor();
 await host.locator(action).first().waitFor();
 await settled();
 assert.equal(new URL(page.url()).hash,'#'+route);
 assert.ok(await host.locator(action).first().isEnabled(),name+' entry action');
 for(const selector of retained)assert.ok(await host.locator(selector).count(),name+' missing '+selector);
 const absent=['[data-trend-card]','[data-trend-period]','[data-trend-chart]',...removed];
 for(const selector of absent)assert.equal(await host.locator(selector).count(),0,name+' duplicate '+selector);
 log.operations.push({name,route,action,retained,absent,text:await host.innerText()});
 await shot(name);
}
try{
 await page.clock.setFixedTime(new Date(now));
 const response=await page.goto(base+'#hoje',{timeout:60000});
 assert.equal(response.status(),200);
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await host.locator('.wkHome .dayIntake').waitFor();
 await settled();
 log.fixtureBefore=await checksum();
 log.navigation=await page.locator('#mobileNav [data-route]').evaluateAll(buttons=>buttons.map(button=>{
  const rect=button.getBoundingClientRect(),label=button.lastElementChild;
  const range=document.createRange();range.selectNodeContents(label);
  const text=range.getBoundingClientRect();
  return {route:button.dataset.route,label:label.innerText,width:rect.width,height:rect.height,
   fits:text.left>=rect.left-1&&text.right<=rect.right+1&&text.bottom<=rect.bottom+1&&text.width>0&&label.scrollWidth<=label.clientWidth+1,
   visible:rect.left>=0&&rect.right<=innerWidth+1&&rect.bottom<=innerHeight+1&&
    button.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2))};
 }));
 for(const button of log.navigation)assert.ok(button.fits&&button.visible&&button.width>=44&&button.height>=44,JSON.stringify(button));
 assert.equal(new URL(page.url()).hash,'#hoje');
 assert.equal(await nav('tendencias').innerText(),'Tendências');
 await nav('tendencias').tap();
 await checkPeriod(7);
 await period(28).tap();
 await checkPeriod(28);
 await period(7).tap();
 await page.locator('button[data-trend-period="7"][aria-pressed=true]').waitFor();
 near(await host.locator('[data-trend-card=energy] [data-trend-value]').getAttribute('data-number'),2370,'switch back');
 await checkOperation('nutricao','Nutricao','.ltsNutritionProduct','[data-fast-search]',
  ['[data-nutrition-verdict]','[data-disclosure=nutrition-archive]','[data-meal-add]'],
  ['[data-disclosure=nutrition-trends]','[data-nutrition-window]','[data-nutrition-week]','#nutritionPlanPeriodProduct','[data-week-verdict]']);
 await checkOperation('treinos','Treinos','.ltsTrainingReference','[data-entry=workout]',
  ['[data-coach-next]','[data-coach-latest]','[data-depth-training-view=history]'],
  ['[data-coach-pace]','[data-coach-week]','[data-disclosure=coach-volume]','.v2TrainWeek',
   '[data-coach-groups] summary [data-coach-live]','[data-coach-verdict] .tcAnswer']);
 await checkOperation('bio','Medicoes','.ltsCompositionV2','[data-entry=body]',
  ['.ltsCompositionMetrics','[data-progress-photos]','[data-disclosure=measurement-history]'],
  ['.compositionMetricDelta','.ltsCompositionChange','[data-disclosure=measurement-change]']);
 log.writes=await page.evaluate(()=>window.__reviewWrites.length);
 log.fixtureAfter=await checksum();
 assert.equal(log.fixtureBefore,log.fixtureAfter,'fixture mutation');
 assert.equal(log.writes,0);
 assert.deepEqual(await page.evaluate(()=>window.__reviewDenied),[]);
 assert.deepEqual(log.errors,[]);assert.deepEqual(log.blocked,[]);
 await Promise.all(assets);
 if(live)for(const key of ['health.js','health.css','week.js','core.js']){
  assert.equal(log.assets[key]?.status,200,key);
  assert.equal(new URL(log.assets[key].url).searchParams.get('v'),build,key);
 }
 console.log(JSON.stringify(log));
 if(dir)await writeFile(path.join(dir,'results.json'),JSON.stringify(log,null,2));
}catch(error){
 await shot('Failure').catch(()=>{});
 console.error(log,await page.locator('body').innerText().then(x=>x.slice(-700)).catch(()=>''));
 throw error;
}finally{await browser.close();}
