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
const log={build,base,engine:engine.name(),width,height,now,timezoneId,synthetic:true,scenario:'Dados sintéticos · noites parciais e pesagem em 11/12',
 assets:{},periods:{},operations:[],errors:[],blocked:[]};

// Eight fictional closed weeks ending on Dec 30. All dates are test fixtures.
// Expected averages and deltas are independent of the app's calendar code.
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
 // kcal, protein, sleep in tenths of an hour (null = absent), workout days
 [2500,151,[65,71,null,70,68,64,70],'1001010'],
 [2560,163,[68,66,73,64,null,69,68],'1000010'],
 [2430,165,[73,69,64,71,68,63,null],'0101000'],
 [2510,165,[71,null,63,73,65,69,67],'0102001'],
 [2350,173,[69,76,79,null,72,74,null],'1101010'],
 [2420,175,[null,80,70,78,71,null,68],'1010101'],
 [2300,179,[70,75,67,69,null,72,73],'0010000'],
 [2370,189,[70,77,null,73,78,null,72],'1101001']
];
const weights={'2026-11-29':98.5,'2026-12-03':98.3,'2026-12-06':98.0,'2026-12-09':98.1,'2026-12-11':97.8};
for(let i=0;i<56;i++){
 const w=Math.floor(i/7),d=i%7;
 const date=new Date(Date.UTC(2026,11,i-25,12)).toISOString().slice(0,10);
 const [kcal,protein,sleep,sessions]=weeks[w];
 const offset=(values,step=1)=>values[(d+step*(7-w))%7];
 db.health_daily_nutrition.push({source_record_id:'food-'+i,nutrition_date:date,source:'Diário',
  calories_kcal:kcal+offset([-80,150,60,-180,20,-60,90]),protein_g:protein+offset([-14,-5,8,2,-7,4,12],2)});
 if(sleep[d]!=null)db.health_source_daily_metrics.push({source_record_id:'sleep-'+i,metric_date:date,source_name:'Relógio',
  source_family:'watch',canonical_status:'canonical',metric_type:'sleep_duration_h',unit:'h',
  value:sleep[d]/10});
 const kg=weights[date];
 if(kg!=null)db.health_body_composition.push({source_record_id:'body-'+i,measured_at:date,weight_kg:kg,body_fat_pct:19.2,
  skeletal_muscle_mass_kg:45.5,fat_mass_kg:Number((kg*0.192).toFixed(1)),device_name:'Balança',source:'Bioimpedância'});
 if(sessions[d]==='0')continue;
 const workout_source_record_id='workout-'+i,workout_date=date;
 db.health_workouts.push({source_record_id:workout_source_record_id,workout_date,workout_type:'Musculação',
  is_canonical:true,record_status:'validated',location:'Academia Central',source:'Diário'});
 if(sessions[d]==='2')db.health_workouts.push({...db.health_workouts.at(-1),
  source_record_id:workout_source_record_id+'-extra',workout_type:'Corrida'});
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
  energy:[2370,70],protein:[189,10],weight:[97.8,null],training:[4,3],sleep:[7.4,0.3],nights:[5,6],weights:0},
 28:{current:['2026-12-03','2026-12-30'],previous:['2026-11-05','2026-12-02'],
  energy:[2360,-140],protein:[179,18],weight:[97.8,-0.7],training:[13,2],sleep:[7.3,0.5],nights:[21,24],weights:4}
};

// Preconnect bypasses the request handler. Disable speculative network access.
if(!live)assert.doesNotMatch(await readFile(path.join(root,'index.html'),'utf8'),/rel=['"]preconnect/);
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live?(process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{}):{proxy:{server:'http://127.0.0.1:9'}})});
// WebKit may reuse the previous document's preloaded SDK on reload. Give each
// synthetic history its own storage, mock transport and browser context.
const assets=[];
async function openSession(fixture,recordAssets=false){
 const sdk=reviewService(fixture);
 const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
  locale:'pt-BR',timezoneId,serviceWorkers:'block',offline:!live&&engine===chromium});
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.method()==='GET'){
   if(url.pathname.endsWith('/supabase.js')&&(url.href.startsWith(base)||url.origin==='https://cdn.jsdelivr.net'))
    return route.fulfill({body:sdk,contentType:'application/javascript',headers:{'cache-control':'no-store'}});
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
 page.on('response',r=>{
  const url=new URL(r.url());
  if(!recordAssets||!url.href.startsWith(base)||!/\/(release\/(health\.js|health\.css|week\.js)|src\/core\.js)$/.test(url.pathname))return;
  assets.push(r.body().then(bytes=>{log.assets[path.basename(url.pathname)]={status:r.status(),url:url.href,sha256:createHash('sha256').update(bytes).digest('hex')};}));
 });
 await page.clock.setFixedTime(new Date(now));
 return {context,page,host:page.locator('#screenHost')};
}
let {context,page,host}=await openSession(db,true);
const shot=async name=>{if(dir)await page.screenshot({path:path.join(dir,name+'.png'),scale:'css',animations:'disabled'});};
const settled=()=>page.evaluate(async()=>{
 await document.fonts.ready;
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
});
const nav=route=>page.locator('#mobileNav button[data-route="'+route+'"]');
const period=n=>page.locator('button[data-trend-period="'+n+'"]');
const names={energy:'Calorias',protein:'Proteína',weight:'Peso',training:'Treinos',sleep:'Sono'};
const reading=(key,value)=>value.toLocaleString('pt-BR',{minimumFractionDigits:['weight','sleep'].includes(key)?1:0,maximumFractionDigits:1});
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
 assert.equal(await host.locator('[data-trend-period]').count(),6);
 for(const days of [7,28,'1m','3m','6m','1y']){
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
 assert.ok((await host.locator('.trendDayCount').innerText()).includes(n+' dias encerrados'));
 const result=log.periods[n]={current:sample.current,previous:sample.previous,...ui,cards:{}};
 for(const [key,name] of Object.entries(names)){
  const card=host.locator('[data-trend-card="'+key+'"]');
  assert.equal(await card.locator('h2').innerText(),name);
  const chart=card.locator('svg[data-trend-chart]');
  const points=key==='weight'?sample.weights:key==='sleep'?sample.nights[0]:n;
  const text=await card.innerText();
  if(points){
   assert.ok(await chart.isVisible(),key+' sparkline');
   const labels=await chart.getAttribute('aria-label');
   assert.deepEqual(labels.match(/\d\d\/\d\d/g),db.health_daily_nutrition.slice(-n).map(r=>short(r.nutrition_date)),key+' chart dates');
   const count=key==='training'?await chart.locator('rect').count():
    (await chart.locator('path[stroke]').getAttribute('d')).match(/[ML]/g).length;
   assert.equal(count,points,key+' plotted days');
   if(key==='sleep'||key==='weight')assert.equal((labels.match(/sem registro/g)||[]).length,n-points);
  }else assert.equal(await chart.count(),0,key+' no artificial points');
  const bounds=await card.evaluate(el=>{
   const r=el.getBoundingClientRect(),box=el.querySelector('svg[data-trend-chart]')?.getBBox();
   return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,
    chartWidth:box?.width||0,chartHeight:box?.height||0,visible:el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
  });
  if(points)assert.ok(bounds.chartWidth>0&&bounds.chartHeight>0,key+' empty trend');
  assert.ok(bounds.left>=0&&bounds.right<=width+1,key+' clipped');
  if(height===844)assert.ok(bounds.visible&&bounds.top>=0&&bounds.bottom<=ui.navTop+1,key+' below fold '+JSON.stringify(bounds));
  const [value,delta]=sample[key];
  const coverage=await card.locator('.trendPlot').innerText();
  if(key==='sleep'){
   assert.ok(coverage.includes(sample.nights[0]+' de '+n+' noites'),coverage);
   assert.doesNotMatch(text,/total parcial/i);
   assert.equal(await card.getAttribute('data-different-coverage'),'');
  }else if(key==='weight'){
   assert.match(text,/11\/12/);
   assert.match(text,/há 20 dias/);
   assert.doesNotMatch(text,/sem dados|sem registro/i);
   if(!points){
    assert.match(text,/Fora do período/);
    assert.match(text,/Sem comparação/);
   }else assert.doesNotMatch(text,/Fora do período/);
  }else {
   assert.ok(coverage.includes(key==='training'?value+' dias ativos':n+' de '+n+' dias'),coverage);
  }
  const current=card.locator('[data-trend-value]'),change=card.locator('[data-trend-delta]');
  near(await current.getAttribute('data-number'),value,key+' value');
  assert.ok(await current.isVisible());
  const shown=await current.innerText(),difference=await change.innerText();
  const prior=await card.locator('.trendChange').innerText();
  assert.ok(shown.replace(/\s/g,'').startsWith(reading(key,value)),key+' '+shown);
  if(delta==null){
   assert.equal(await change.getAttribute('data-number'),'');
   assert.doesNotMatch(text,/Δ/);
  }else{
   const signed=(delta<0?'−':'+')+reading(key,Math.abs(delta));
   near(await change.getAttribute('data-number'),delta,key+' delta');
   assert.ok(await change.isVisible());
   assert.ok(prior.replace(/\s/g,'').includes('Antes'+reading(key,value-delta)),key+' '+prior);
   assert.ok(difference.replace(/\s/g,'').startsWith(signed),key+' '+difference+' expected '+signed);
   if(key==='sleep'){
    assert.equal(shown.replace(/\s/g,''),reading(key,value)+'h/noite');
    assert.equal(difference.replace(/\s/g,''),signed+'h/noite');
    assert.ok(prior.includes(sample.nights[1]+' de '+n+' noites'),prior);
    assert.ok(prior.replace(/\s/g,'').includes('Antes'+reading(key,value-delta)+'h/noite'),prior);
   }
  }
  result.cards[key]={name,value,delta,shown,difference,prior,coverage,bounds,plottedDays:points,text};
 }
 await shot(n+'dias');
 const details=host.locator('details[data-disclosure="trend-sessions"]'),summary=details.locator('summary');
 await summary.tap();
 await details.locator('.trendBreakdown').waitFor();
 await settled();
 await details.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 const groups=details.locator('.trendBreakdown > div');
 assert.equal(await groups.count(),2);
 const breakdown=[];
 for(const [i,dates] of [sample.current,sample.previous].entries()){
  const block=groups.nth(i),sessions=db.health_workouts.filter(r=>r.workout_date>=dates[0]&&r.workout_date<=dates[1]);
  const byDay=new Map();
  for(const {workout_date:date} of sessions)byDay.set(date,(byDay.get(date)||0)+1);
  const dayList=[...byDay].map(([date,count])=>short(date)+(count>1?' ('+count+' sessões)':''));
  const title=await block.locator('b').innerText();
  assert.ok(title.startsWith(i?'Anterior':'Atual'));
  assert.deepEqual(title.match(/\d\d\/\d\d/g),dates.map(short));
  const totals=await block.locator('span').innerText();
  assert.equal(totals,sessions.length+(sessions.length===1?' sessão':' sessões')+' em '+byDay.size+(byDay.size===1?' dia':' dias'));
  assert.equal(await block.locator('p').innerText(),dayList.join(' · '));
  breakdown.push({title,totals,syntheticDates:dayList});
 }
 const box=await details.locator('.trendBreakdown').boundingBox();
 if(height===844)assert.ok(box.y>0&&box.y+box.height<=ui.navTop+1,'training details clipped');
 result.sessionBreakdown=breakdown;
 if(n===28)await shot('synthetic-sessions-28');
 await summary.tap();
 assert.equal(await details.evaluate(el=>el.open),false);
 assert.equal(await period(n).getAttribute('aria-pressed'),'true');
 await host.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}));
 await settled();
}

// The 56-day fixture deliberately has no earlier observations. A longer
// window must show missing coverage, not manufacture days of zero intake.
async function checkCalendarPeriods(){
 const dateString=d=>d.split('-').reverse().join('/');
 const days=(from,to)=>(Date.parse(to)-Date.parse(from))/86400000;
 for(const [key,label,start,prior,step] of [
  ['1m','1 mês','2026-11-30','2026-10-31',1],
  ['3m','3 meses','2026-09-30','2026-06-30',4],
  ['6m','6 meses','2026-06-30','2025-12-31',7],
  ['1y','1 ano','2025-12-31','2024-12-31',14]
 ]){
  await period(key).tap();
  await host.locator('button[data-trend-period="'+key+'"][aria-pressed=true]').waitFor();
  await settled();
  const n=days(start,'2026-12-31'),prevN=days(prior,start);
  const end='2026-12-30',prevEnd=new Date(Date.parse(start)-86400000).toISOString().slice(0,10);
  const dates=await host.locator('.trendDates').innerText();
  assert.ok(dates.includes(label+' · '+dateString(start)+' a '+dateString(end)),dates);
  assert.ok(dates.includes(dateString(prior)+' a '+dateString(prevEnd)+' · '+prevN+' dias'),dates);
  assert.equal(await host.locator('.trendDayCount').innerText(),n+' dias encerrados');
  const selected=(table,field)=>db[table].filter(r=>r[field]>=start&&r[field]<=end);
  const meals=selected('health_daily_nutrition','nutrition_date');
  const nights=selected('health_source_daily_metrics','metric_date');
  const aggregate=(rows,field,divisor)=>rows.reduce((total,r)=>total+r[field],0)/divisor;
  const nutritionDenominator=meals.length===n?n:1;
  const expectedValues={
   energy:aggregate(meals,'calories_kcal',nutritionDenominator),
   protein:aggregate(meals,'protein_g',nutritionDenominator),
   weight:97.8,training:selected('health_workouts','workout_date').length,
   sleep:aggregate(nights,'value',nights.length)
  };
  for(const [name,value] of Object.entries(expectedValues)){
   const card=host.locator('[data-trend-card="'+name+'"]');
   near(await card.locator('[data-trend-value]').getAttribute('data-number'),value,key+' '+name);
   const chart=card.locator('svg[data-trend-chart]');
   assert.equal(await chart.getAttribute('data-day-count'),String(n));
   assert.equal(await chart.getAttribute('data-group-days'),String(step));
   const text=await card.innerText();
   if(name==='sleep'){
    assert.ok(text.includes(nights.length+' de '+n+' noites')&&text.includes('h/noite'),text);
    assert.doesNotMatch(text,/total parcial/i);
   }
   if(name==='energy'||name==='protein'){
    assert.ok(text.includes(meals.length+' de '+n+' dias'),text);
    assert.ok(text.includes(meals.length===n?'Média diária':'Total parcial'),text);
    assert.equal(await card.locator('[data-trend-delta]').getAttribute('data-number'),'');
   }
   if(name==='training')assert.equal(await chart.locator('rect').count(),Math.ceil(n/step));
  }
  assert.ok(await host.evaluate(el=>el.scrollWidth-el.clientWidth<=1));
  log.periods[key]={dates,days:n,previousDays:prevN,step,values:expectedValues,recordedDays:meals.length,nights:nights.length};
  await shot('synthetic-'+key);
 }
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
// Cross-check each synthetic session against the two visible history pages.
// Two distinct sessions on one day must not be collapsed to a training day.
async function checkHistory(){
 await host.locator('#training-tab-history').tap();
 const history=host.locator('.ltsTrainingHistory');
 await history.locator('[data-training-total="24"]').waitFor();
 const rows=()=>history.locator('[data-depth-workout]').evaluateAll(els=>els.map(el=>({
  id:el.dataset.depthWorkout,date:el.querySelector('time').innerText.split('/').reverse().join('-')
 })));
 const first=await rows();
 await history.locator('button[data-page="2"]').tap();
 await history.locator('button[data-page="1"]:enabled').waitFor();
 const all=first.concat(await rows());
 const signature=row=>row.date+' '+row.id;
 assert.deepEqual(all.map(signature).sort(),db.health_workouts.map(r=>r.workout_date+' '+r.source_record_id).sort());
 log.syntheticHistory={};
 for(const n of [7,28]){
  const {training,current,previous}=expected[n];
  const count=([start,end])=>{
   const list=all.filter(r=>r.date>=start&&r.date<=end);
   return {sessions:list.length,days:new Set(list.map(r=>r.date)).size};
  };
  const counts={current:count(current),previous:count(previous)};
  assert.equal(counts.current.sessions,training[0]);
  assert.equal(counts.previous.sessions,training[0]-training[1]);
  assert.equal(counts.previous.days,n===28?10:1);
  assert.equal(counts.current.days,n===28?13:4);
  log.syntheticHistory[n]=counts;
 }
}

async function checkEdgeCases(){
 log.matrix=[];
 for(const n of [7,28])for(const scenario of ['complete','empty','previous-partial']){
  const full=scenario==='complete',empty=scenario==='empty';
  // Two adjacent N-day blocks. Nights are distinct from days without readings.
  const dates=db.health_daily_nutrition.slice(-2*n).map(r=>r.nutrition_date);
  const nights=empty?[]:dates.flatMap((date,i)=>!full&&i===2?[]:[{
   ...db.health_source_daily_metrics[0],source_record_id:'night-'+date,metric_date:date,value:i<n?6.8:7.2
  }]);
  const kg=(date,value)=>({...db.health_body_composition[0],source_record_id:'body-'+date,measured_at:date,weight_kg:value});
  const body=empty?[]:full?[kg(dates[n-1],98.4),kg(dates.at(-1),98.1)]:[kg('2026-11-29',98.5)];
  await context.close();
  ({context,page,host}=await openSession({...db,health_source_daily_metrics:nights,health_body_composition:body}));
  await page.goto(base+'#tendencias',{timeout:60000});
  assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
  await host.locator('[data-trend-card=energy] [data-trend-value][data-number]:not([data-number=""])').waitFor();
  if(n===28)await period(28).tap();
  await host.locator('button[data-trend-period="'+n+'"][aria-pressed=true]').waitFor();
  await settled();
  const before=await checksum();
  const sleep=host.locator('[data-trend-card=sleep]'),weight=host.locator('[data-trend-card=weight]');
  const value=card=>card.locator('[data-trend-value]').getAttribute('data-number');
  const delta=card=>card.locator('[data-trend-delta]').getAttribute('data-number');
  const sleepText=await sleep.innerText(),weightText=await weight.innerText();
  assert.doesNotMatch(sleepText,/total parcial/i);
  if(empty){
   for(const card of [sleep,weight]){
    assert.equal(await value(card),'');
    assert.equal(await delta(card),'');
    assert.match(await card.innerText(),/Sem registro/);
    assert.equal(await card.locator('[data-trend-chart]').count(),0);
   }
   assert.match(sleepText,new RegExp('0 de '+n+' noites'));
  }else{
   near(await value(sleep),7.2,'sleep');
   near(await delta(sleep),0.4,'sleep delta');
   assert.ok((await sleep.locator('.trendPlot').innerText()).includes(n+' de '+n+' noites'));
   const prior=await sleep.locator('.trendChange').innerText();
   assert.ok(prior.includes((full?n:n-1)+' de '+n+' noites'),prior);
   assert.match(prior,/Antes\s*6,8\s*h\/noite/);
   if(full){
    near(await value(weight),98.1,'weight');
    near(await delta(weight),-0.3,'weight delta');
    assert.match(weightText,/30\/12/);
    assert.doesNotMatch(weightText,/Fora do período/);
   }else{
    near(await value(weight),98.5,'historical weight');
    assert.equal(await delta(weight),'');
    assert.match(weightText,/29\/11/);
    assert.match(weightText,/há 32 dias/);
    assert.match(weightText,/Fora do período/);
    assert.match(weightText,/Sem comparação/);
    assert.doesNotMatch(weightText,/Δ|Sem dados|Sem registro/i);
    assert.equal(await weight.locator('[data-trend-chart]').count(),0);
   }
  }
  await shot('synthetic-'+scenario+'-'+n);
  assert.equal(before,await checksum());
  assert.deepEqual(await page.evaluate(()=>[window.__reviewDenied,window.__reviewWrites]),[[],[]]);
  log.matrix.push({scenario,days:n,synthetic:true,sleepText,weightText,writes:0});
 }
}
try{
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
 await checkCalendarPeriods();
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
 await checkHistory();
 await checkOperation('bio','Medicoes','.ltsCompositionV2','[data-entry=body]',
  ['.ltsCompositionMetrics','[data-progress-photos]','[data-disclosure=measurement-history]'],
  ['.compositionMetricDelta','.ltsCompositionChange','[data-disclosure=measurement-change]']);
 log.writes=await page.evaluate(()=>window.__reviewWrites.length);
 log.fixtureAfter=await checksum();
 assert.equal(log.fixtureBefore,log.fixtureAfter,'fixture mutation');
 assert.equal(log.writes,0);
 assert.deepEqual(await page.evaluate(()=>window.__reviewDenied),[]);
 if(process.argv.includes('--matrix'))await checkEdgeCases();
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
