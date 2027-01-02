// Playwright regression for the unmodified Pages build. --published downloads
// the live assets. A disposable browser uses only the synthetic SDK below.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {chromium,webkit,devices,request} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';

const live=process.argv.includes('--published');
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17549/v2/';
const src=fileURLToPath(new URL('./',import.meta.url)),root=path.resolve(process.env.LTS_MEAL_BUILD||src);
const projection=process.env.LTS_PROJECTION_INPUT;
const dir=process.env.LTS_TEST_CAPTURE||path.resolve('qa-clarity-'+(process.env.LTS_MEAL_BROWSER||'chromium'));
if(dir)await mkdir(dir,{recursive:true});
const build=(await readFile(path.join(root,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const baseUI=process.argv.includes('--base');
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const width=Number(process.env.LTS_TEST_WIDTH||390),height=width===320?568:width===375?667:844;
const now='2027-01-01T12:00:00-03:00',timezoneId='America/Sao_Paulo';
const db={
 health_daily_nutrition:[],health_source_daily_metrics:[],health_body_composition:[],
 health_workouts:[],health_workout_exercises:[],health_workout_sets:[],
 health_polar_sessions:[{source_record_id:'polar-1',workout_date:'2026-12-31',duration_minutes:77.379,
  recorded_start:'2026-12-31T08:00:00-03:00',source_name:'Polar Flow'}],
 health_workout_plans:[
  {source_record_id:'plan-private',title:'Treino de força',status:'planned',plan_date:'2027-01-03',planned_content:'Supino reto, 3 séries de 8 repetições.',source:'LTS Health personal workout plan'},
  {source_record_id:'plan-import',title:'Upper body workout',status:'planned',plan_date:'2026-12-22',planned_content:'Start time ___:___\nChest press 3 sets of 10 reps',source:'import'},
  {source_record_id:'plan-archive',title:'FULL BODY',status:'planned',plan_date:'2026-08-12',planned_content:'FULL BODY — 12/08/2026 · Academia · ___:___\n\n5) Chest Press (Matrix)\n27kg x 12 / 41 x 10\nPolar: ____min / ____FC / ____kcal',source:'import'}
 ],
 health_personal_goals:[{effective_from:'2026-01-01',calories_kcal:2600,protein_g:190,water_ml:3000}],
 health_meal_diary:[{entry_id:'a53c4ae2-9796-4f42-8578-08f1a70b40b0',user_id:'synthetic-review-user',
  kind:'meal',entry_date:'2027-01-01',created_at:'2027-01-01T11:18:00Z',meal_slot:'breakfast',photo_used:false,
  items:[{food:'Omelete com pão',grams:165,kcal:358,protein:21,carbs:28,fat:18,fiber:2}]}],
 health_water_diary:[{entry_id:'day-water',entry_date:'2027-01-01',kind:'drink',volume_ml:1400,scope:'live',user_id:'synthetic-review-user'}]
};

const dateFor=i=>new Date(Date.UTC(2027,0,1-i,12)).toISOString().slice(0,10);
for(let i=1;i<=732;i++){
 const date=dateFor(i),d=(i+1)%7;
 const kcal=2080+Math.round(0.47*i)+((37*i)%401),protein=180+((i*7)%27)-Math.floor(i/25);
 db.health_daily_nutrition.push({source_record_id:'food-'+i,nutrition_date:date,source:'Diário',calories_kcal:kcal,protein_g:protein,water_ml:2300+i%6*150});
 if(i%9!==0)db.health_source_daily_metrics.push({source_record_id:'sleep-'+i,metric_date:date,source_name:'Relógio',
  source_family:'watch',canonical_status:'canonical',metric_type:'sleep_duration_h',unit:'h',value:6.8+((i*5)%11)/10-i/620});
 if(i%4===1)db.health_body_composition.push({source_record_id:'body-'+i,measured_at:date,weight_kg:+(83+i/45+Math.cos(i/4)*0.6).toFixed(1),body_fat_pct:+(17.4+i/150).toFixed(1),
  skeletal_muscle_mass_kg:40.1,fat_mass_kg:+(14.5+i/100).toFixed(1),device_name:'Balança',source:'Bioimpedância'});
 if(i===1)db.health_source_daily_metrics.push({source_record_id:'prior-day',metric_date:date,source_name:'Polar Flow',source_family:'polar_flow',canonical_status:'candidate',metric_type:'total_energy_kcal',unit:'kcal',value:3021,known_partial:false,report_closed:true});
 if(![0,2,4].includes(d)||i%17===0)continue;
 const workout_date=date,workout_source_record_id='workout-'+i;
 db.health_workouts.push({source_record_id:workout_source_record_id,workout_date,workout_type:'Musculação',
  is_canonical:true,record_status:'validated',location:'Academia Central',duration_minutes:55,source:'Diário'});
 if(i>60)continue;
 const [muscle_group,moves,weights]=d===2?['Peito',['Supino reto','Voador','Supino inclinado'],[60,50,55]]:
  d===4?['Costas',['Remada baixa','Puxada alta','Pulldown'],[40,55,20]]:
  ['Pernas',['Leg press','Mesa flexora','Cadeira extensora'],[150,45,60]];
 moves.forEach((exercise,j)=>{
  const exercise_source_record_id='exercise-'+i+'-'+j;
  db.health_workout_exercises.push({workout_date,workout_source_record_id,source_record_id:exercise_source_record_id,
   exercise,machine:'Estação '+(j+1),muscle_group,order_index:j+1});
  for(let s=1;s<=3;s++)db.health_workout_sets.push({workout_date,workout_source_record_id,exercise_source_record_id,
   source_record_id:exercise_source_record_id+'-'+s,set_index:s,phase:'working',weight:weights[j],
   weight_unit:'kg',reps_numeric:10-s,rir:2,technique:'straight_set'});
 });
}

db.health_lab_results=['Marcador A','Marcador B','Marcador C','Marcador D'].flatMap((biomarker,i)=>[30,92].map(d=>{
 const value=(d===30?[21,8,16,13]:[18,11,15,12])[i];
 return {source_record_id:'lab-'+i+'-'+d,collection_date:dateFor(d),biomarker,result_numeric:value,
  result_raw:String(value),unit:'u/L',laboratory:'Origem exemplo',method:'Método exemplo',reference_range:i===3?null:'10 a 20 u/L'};
}));
db.health_source_daily_metrics.push({metric_type:'polar_step_samples_count',source_family:'polar_flow',source_name:'Polar Flow · TEST_DEVICE',
 source_record_id:'polar-steps',canonical_status:'candidate',unit:'count',sample_count:131,value:3175,metric_date:dateFor(0)});
const apple={source_family:'health_auto_export',confidence:'authenticated_auto_export',canonical_status:'canonical'};
db.health_source_daily_metrics.push(
 {...apple,source_record_id:'health_auto_export:old',metric_date:'2026-10-13',metric_type:'dietary_water_ml',value:500,unit:'mL'},
 {...apple,source_record_id:'health_auto_export:steps',metric_date:'2026-12-25',metric_type:'steps',value:500,unit:'count'}
);
Object.assign(db.health_daily_nutrition.find(r=>r.nutrition_date==='2026-12-27'),{source:'MyFitnessPal',water_ml:null});
if(projection){
 const supplied=JSON.parse(await readFile(projection,'utf8'));
 for(const table of Object.keys(db))db[table]=[];
 for(const [table,rows] of Object.entries(supplied)){
  assert.ok(Object.hasOwn(db,table)&&Array.isArray(rows),'Unexpected projection table');
  db[table]=rows.map(row=>({...row,user_id:'synthetic-review-user'}));
 }
}
const log={build,base,engine:engine.name(),width,height,timezoneId,clock:now,
 input:projection?'projection':'synthetic',assets:{},checks:[],blocked:[],errors:[]};
function simulateExpiredConnection(){
 const create=window.supabase.createClient;
 window.supabase.createClient=(...args)=>{
  const client=create(...args),invoke=client.functions.invoke;
  client.functions.invoke=async(name,options)=>name==='health-google-connection'&&options?.body?.action==='status'?
   {data:{configured:true,connected:true,last_error:'authorization_expired',last_read_at:'2026-12-08T15:00:00Z',
    last_scheduled_attempt_at:'2027-01-01T14:36:00Z'},error:null}:invoke(name,options);
  return client;
 };
}
const sdk=reviewService(db)+(projection?'':'('+simulateExpiredConnection.toString()+')();'),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
// Isolate the browser itself even from speculative preconnects. Only a
// separate read-only client may request the five allowlisted Pages assets.
const required=['index.html','release/health.js','release/health.css','release/week.js','src/core.js'];
const basePath=new URL(base).pathname;
const optional=new Map([['app-icons/icon-180.png','?v=heart-pulse-20261029'],['manifest.webmanifest','']]);
assert.ok(!(await readFile(path.join(root,'index.html'),'utf8')).includes('rel="preconnect"'),'Cannot isolate speculative network connection');
const reader=live?await request.newContext(process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{}):null;
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 proxy:{server:'http://127.0.0.1:9'}});
log.browserVersion=browser.version();
log.transport={browser:'requests intercepted and network proxy disabled',thirdPartyRequests:'blocked',sdk:'synthetic',app:live?'public Pages GET':'local files'};
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId,serviceWorkers:'block'});
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()==='GET'&&url.href.startsWith(base)){
  const name=url.pathname.slice(basePath.length)||'index.html';
  if(name==='release/supabase.js')return route.fulfill({body:sdk,contentType:'application/javascript',headers:{'cache-control':'no-store'}});
  if(required.includes(name)||optional.has(name)){
   const file=path.join(root,name);
   if(!live)return route.fulfill({path:file});
   try{
    const canonical=new URL(name==='index.html'?'':optional.has(name)?name+optional.get(name):'./'+name+'?v='+build,base);
    if(url.href===canonical.href){
     const response=await reader.get(canonical.href,{maxRedirects:0,timeout:30000,maxRetries:2});
     const body=await response.body();
     if(response.status()===200&&hash(body)===hash(await readFile(file)))
      {
       if(process.env.LTS_PUBLIC_COPY){
        const dest=path.resolve(process.env.LTS_PUBLIC_COPY,name);
        await mkdir(path.dirname(dest),{recursive:true});
        await writeFile(dest,body);
       }
       return route.fulfill({body,contentType:response.headers()['content-type']});
      }
     log.errors.push(name+': HTTP '+response.status()+' SHA-256 '+hash(body));
    }
   }catch(error){log.errors.push(error.message);}
  }
 }
 log.blocked.push(req.method()+' '+url.pathname);return route.abort();
});
const page=await context.newPage(),assets=[];
page.setDefaultTimeout(16000);
page.on('pageerror',error=>log.errors.push(error.message));
page.on('response',r=>{
 const url=new URL(r.url()),name=url.pathname.slice(basePath.length)||'index.html';
 if(!url.href.startsWith(base)||(!required.includes(name)&&!optional.has(name)))return;
 assets.push(r.body().then(bytes=>{log.assets[name]={status:r.status(),url:url.href,sha256:hash(bytes)};}));
});
await page.clock.setFixedTime(new Date(now));
const topNav=r=>page.locator('#mobileNav [data-route="'+r+'"]');
const moreNav=r=>page.locator('#moreSheet [data-route="'+r+'"]');
const host=page.locator('#screenHost');
const save=(file,text)=>writeFile(path.join(dir,file),text);
const failures=log.failures=[],check=(passed,note)=>{if(!passed){console.error('FAIL',note);failures.push(note)}};
const calendar=[
 ['7','7 dias',7,7,1],['28','28 dias',28,28,1],['1m','1 mês',31,30,1],
 ['3m','3 meses',92,92,4],['6m','6 meses',184,181,7],['1y','1 ano',365,365,14]
];
const br=iso=>iso.split('-').reverse().join('/');
function expected(start,end){
 const rows=(table,dateKey)=>table.filter(r=>r[dateKey]>=start&&r[dateKey]<=end);
 const mean=(table,key)=>table.reduce((n,r)=>n+r[key],0)/table.length;
 const food=rows(db.health_daily_nutrition,'nutrition_date');
 const sleep=rows(db.health_source_daily_metrics,'metric_date').filter(r=>r.metric_type==='sleep_duration_h');
 return {energy:mean(food,'calories_kcal'),protein:mean(food,'protein_g'),
  training:rows(db.health_workouts,'workout_date').length,weight:rows(db.health_body_composition,'measured_at')[0].weight_kg,
  sleep:mean(sleep,'value'),nights:sleep.length};
}
async function snap(name){
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f)));});
 await page.waitForTimeout(220);
 const scope=name==='mais'?page.locator('#moreSheet'):host;
 const text=projection?await host.locator('[data-meal-diary]').innerText():await scope.innerText();
 await save(name+'.txt',text);
 const pic=await page.screenshot({path:path.join(dir,name+'.png'),scale:'css',animations:'disabled'});
 const screen=await scope.evaluate(root=>{
  const right=window.innerWidth;
  const clipped=[...root.querySelectorAll('button,summary,h1,h2,h3,p,b,strong,small,[role=tab],svg[data-trend-chart]')].filter(el=>{
   const {x,width}=el.getBoundingClientRect(),style=getComputedStyle(el);
   return el.checkVisibility?.({contentVisibilityAuto:true})!==false&&el.getClientRects().length>0&&width>1&&style.visibility!=='hidden'&&(
     x<-1||x+width>right+1||el.scrollWidth>el.clientWidth+2&&el.clientWidth&&['clip','hidden'].includes(style.overflowX));
  }).map(el=>el.tagName+'.'+el.className+' '+el.textContent.trim().slice(0,38));
  return {width:document.documentElement.scrollWidth,hostWidth:root.scrollWidth,clipped,
   view:[innerWidth,innerHeight],title:root.querySelector('h1,h2,[role=heading]')?.textContent?.trim()||null};
 });
 const labels=['evolucao','progresso-proximo'].includes(name)?text.replace(/\b(?:0[1-9]|1[0-2])\/(?:2\d|3\d)\b/g,''):text;
 const marks=(name==='dados-leituras'?labels.replace('TEST_DEVICE',''):labels).replace(/\b(?:0[1-9]|[12]\d|3[01])\/(?:0[1-9]|1[0-2])(?:\/\d{2,4})?\b/g,'').match(/\d+ *\/ *\d+|\*|\bS\d+\b|\b\w+_\w+\b/g)||[];
 const sample={name,...screen,marks:[...new Set(marks)].slice(0,15),pngSha256:hash(pic),bytes:pic.length};
 console.log(name,text.slice(0,48).replaceAll('\n',' '));
 log.checks.push(sample);
 if(!baseUI){
  check(name==='mais'?text.includes('Mais áreas'):!!screen.title,name+': missing title');
  if(!projection)check(/\d{2}\/\d{2}|\d+ (dias|meses|ano[s]?)\b|\d+ \p{L}{3,} 20\d{2}/u.test(text),name+': missing period');
  check(!marks.length,name+': ambiguous labels '+sample.marks.join(', '));
  check(pic.readUInt32BE(16)===width&&pic.readUInt32BE(20)===height,name+': screenshot size');
  check(screen.width<=width+1&&screen.hostWidth<=width+1&&screen.view[0]===width&&screen.view[1]===height,name+': overflow');
  check(!screen.clipped.length,name+': clipped '+screen.clipped.slice(0,3).join(', '));
 }
 return sample;
}
async function meals(){
 const diary=host.locator('[data-meal-diary]');
 await diary.evaluate(element=>element.scrollIntoView({block:'start',behavior:'instant'}));
 const shot=await snap('hoje-refeicoes');
 const macros=diary.locator(':scope > .mbMacros, :scope > .mealSum .mbMacros').first();
 const totals=await macros.innerText(),bounds=await macros.boundingBox();
 const nav=await page.locator('#mobileNav').boundingBox();
 shot.macros=totals.split('\n');
 check(bounds.y>=0&&bounds.y+bounds.height<nav.y,'macros below nav');
 check((await diary.innerText()).includes('Refeições de hoje'),'meal heading');
 check(['Proteína','Carboidratos','Gordura'].every(item=>totals.includes(item)),'three macros');
 const items=db.health_meal_diary.flatMap(row=>row.items);
 const amounts=['protein','carbs','fat'].map(n=>Math.round(items.reduce((sum,i)=>sum+Math.round(i[n]*10000),0)/10000)+' g');
 check(amounts.join('|')===(await macros.locator('strong').allInnerTexts()).join('|'),'meal totals');
 await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
}
async function trends(){
 const charts={},options=page.locator('[data-trend-period]');
 await options.first().waitFor();
 assert.equal(await options.count(),calendar.length);
 for(const [key,title,count,priorCount,step] of calendar){
  const option=page.locator('[data-trend-period="'+key+'"]');
  await option.tap();
  await page.locator('[data-trend-period="'+key+'"][aria-pressed=true]').waitFor();
  const sample=await snap('tendencias-'+key);
  const m=sample.metrics=await host.evaluate(root=>{
   const dates=root.querySelector('.trendDates');
   const nav=document.querySelector('#mobileNav').getBoundingClientRect();
   return {interval:{...dates.dataset},label:dates.innerText,navTop:nav.top,
    controls:[...root.querySelectorAll('[data-trend-period]')].map(el=>({
      key:el.dataset.trendPeriod,label:el.innerText,active:el.getAttribute('aria-pressed')==='true',height:el.getBoundingClientRect().height})),
    cards:[...root.querySelectorAll('[data-trend-card]')].map(card=>{
      const svg=card.querySelector('svg[data-trend-chart]'),bounds=svg?.getBoundingClientRect();
      return {key:card.dataset.trendCard,bottom:card.getBoundingClientRect().bottom,
       text:card.innerText,number:card.querySelector('[data-trend-value]')?.dataset.number,
       delta:card.querySelector('[data-trend-delta]')?.dataset.number,
       chart:svg?{days:+svg.dataset.dayCount,step:+svg.dataset.groupDays,height:bounds.height,width:bounds.width,
        points:svg.querySelectorAll('circle,rect').length,series:svg.getAttribute('aria-label')}:null};
    })};
  });
  const range={start:dateFor(count),end:dateFor(1),previousStart:dateFor(count+priorCount),previousEnd:dateFor(count+1)};
  check(m.controls.map(o=>o.label).join()===calendar.map(c=>c[1]).join(),key+': six labels');
  check(m.controls.filter(o=>o.active).map(o=>o.key).join()===key,key+': single active button');
  check(m.label.includes(title),key+': selected period label');
  for(const [field,value] of Object.entries(range)){
   check(value===m.interval[field],key+': wrong date '+field);
   check(m.label.includes(br(value)),key+': date not visible '+br(value));
  }
  check(m.cards.map(c=>c.key).sort().join()==='energy,protein,sleep,training,weight',key+': five cards');
  const current=sample.expected=expected(range.start,range.end),prior=sample.prior=expected(range.previousStart,range.previousEnd);
  for(const card of m.cards){
   const name=key+' '+card.key,chart=card.chart;
   check(card.number!==''&&Math.abs(+card.number-current[card.key])<1e-6,name+': value '+card.number+' vs '+current[card.key]);
   check(card.delta!==''&&Math.abs(+card.delta-(current[card.key]-prior[card.key]))<1e-6,name+': variation '+card.delta+' vs '+(current[card.key]-prior[card.key]));
   if(card.key==='sleep')check(card.text.includes('h/noite')&&card.text.includes(current.nights+' de '+count+' noites')&&card.text.includes(prior.nights+' de '+priorCount+' noites'),name+': sleep coverage');
   check(chart&&chart.days===count&&chart.step===step&&chart.width>30&&chart.height>10&&chart.points>0,name+': visible chart and time scale');
   if(width===390)check(card.bottom<=m.navTop+1,name+': card bottom '+card.bottom+' beyond navigation '+m.navTop);
   if(chart){
    chart.sha256=hash(chart.series);delete chart.series;
    (charts[card.key]??=new Set()).add(chart.sha256);
   }
  }
 }
 for(const [key,unique] of Object.entries(charts))check(unique.size===calendar.length,key+': repeated chart');
}
async function align(el){
 await el.evaluate(element=>{
  element.scrollIntoView({block:'start',behavior:'instant'});
  window.scrollBy({top:element.getBoundingClientRect().top-60,behavior:'instant'});
 });
}
async function openSection(selector,name){
 const node=host.locator(selector).first(),toggle=node.locator(':scope > summary');
 check(await toggle.isVisible(),name+': disclosure missing');
 if(!await toggle.isVisible())return '';
 check(!await node.evaluate(x=>x.open),name+': must start collapsed');
 await align(node);
 await toggle.tap();
 await page.locator(selector+'[open]').first().waitFor();
 await align(node);
 await snap(name);
 const text=await node.innerText();
 if(name==='plano-importados'){
  const plans=node.locator('.tcImportedPlan');
  check(await plans.count()===2,'all imported workouts available');
  for(const [i,marker] of ['Membros superiores','Corpo inteiro'].entries()){
   const session=plans.nth(i),toggle=session.locator(':scope > summary');
   await toggle.tap();
   await align(node);
   await snap('plano-importado-'+(i+1));
   const contents=await session.innerText();
   check(contents.includes(marker)&&!/Start time|___|Chest Press|sets of/i.test(contents),'translated plan '+(i+1));
   await toggle.tap();
  }
 }
 if(name==='progresso-proximo'){
  const question=await node.locator('.pgQuestion').innerText(),title=await toggle.locator('b').innerText();
  const first=node.locator('[data-next-movement] strong').first();
  check(question.trim()==='Próximo treino','progress headline');
  check(await first.isVisible()&&(await first.innerText()).trim()===title.trim(),'progress first movement consistency');
 }
 await toggle.tap();
 await page.locator(selector+':not([open])').first().waitFor({state:'attached'});
 return text;
}
async function nutrition(){
 const name='Omelete com pão';
 const text=await host.innerText();
 check((await host.locator('[data-meal-diary]').innerText()).split(name).length===2,'today food listed once in diary');
 check(!await page.locator('#quickWater').isVisible(),'no top water shortcut');
 check(await host.locator('[data-meal-diary]:visible').count()===1,'single diary');
 const shortcuts=page.locator('[data-quick-add="700"]:visible,[data-card-water="700"]:visible');
 check(await shortcuts.count()===1,'single water shortcut');
 check(await host.locator('[data-nutrition-water]:visible').count()<=1,'single water card');
 await align(host.locator('[data-meal-diary]'));
 await snap('nutricao-dia');
 const archive=host.locator('details[data-disclosure=nutrition-archive]');
 await archive.locator(':scope > summary').tap();
 await align(archive);
 const back=host.locator('[data-current-meals]').first();
 if(await back.isVisible())await back.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await snap('nutricao-historico');
 const current=host.locator('[data-current-meals]').first();
 check(await current.isVisible(),'today archive shortcut');
 if(await current.isVisible())check((await current.boundingBox()).y<height-104,'today archive shortcut in screenshot');
 check(!(await archive.innerText()).includes(name)&&await host.locator('[data-meal-diary]').count()===1,'no duplicated archive list');
 if(await current.isVisible()){
  await current.tap();
  await page.waitForTimeout(500);
  const bounds=await host.locator('[data-meal-diary]').boundingBox();
  check(bounds.y<height-80&&bounds.y+bounds.height>60,'link leads to journal');
 }
}
async function progress(){
 const block=host.locator('[data-answer="next"]');
 const initial=await block.innerText();
 const expanded=await openSection('[data-answer=next]','progresso-proximo');
 const detail=expanded.replace(initial,'');
 check(/leg press/i.test(initial)&&/150 kg/.test(initial),'first movement in summary');
 check(/leg press/i.test(expanded)&&/150 kg/.test(expanded),'first exercise included');
 check(/mesa flexora/i.test(detail)&&/45 kg/.test(detail),'second exercise included');
 check(/extensora/i.test(detail)&&/60 kg/.test(detail),'third exercise included');
 check(/repetiç/i.test(expanded),'repetitions labelled');
 await goTrends('progresso-tendencias','7');
}
async function exams(){
 const classes=[['outside',2],['within',1],['unknown',1]];
 const highlights=host.locator('.ltsLabVerdictChanges');
 check(await host.locator('.lrBasis').isVisible(),'lab criteria');
 check(await highlights.isVisible(),'top changes');
 const featured=await highlights.isVisible()?(await highlights.innerText()).match(/Marcador [A-D]/g)||[]:[];
 const shown=[...featured];
 for(const [tier,expected] of classes){
  const row=host.locator('[data-tier="'+tier+'"]');
  if(!await row.isVisible()){check(false,'missing lab category '+tier);continue;}
  check(await row.locator(':scope > summary b').innerText()===String(expected),'lab count '+tier);
  check(!/Marcador [A-D]/.test(await row.innerText()),'closed lab group '+tier);
  const detail=await openSection('[data-tier='+tier+']','exames-'+tier);
  const rows=detail.match(/Marcador [A-D]/g)||[];
  shown.push(...rows);
  const count=Number(detail.match(/(\d+) marcador(?:es)? já apare/)?.[1]||0);
  check(count+rows.length===expected,'available measurements '+tier);
 }
 if(await highlights.isVisible()){
  check(featured.length<=3&&shown.sort().join()==='Marcador A,Marcador B,Marcador C,Marcador D','unique markers across lab groups and highlights');
  await align(highlights);
  await snap('exames-destaques');
  const first=highlights.locator('[data-lab-summary-marker]').first();
  await first.tap();
  const result=host.locator('.ltsLabsHero');
  await result.waitFor();
  await align(result);
  await snap('exames-marcador');
  check((await result.innerText()).toUpperCase().includes(featured[0].toUpperCase()),'highlight leads to correct history');
  check(await host.locator('#productLabsHistory').isVisible(),'measurement history');
  await host.locator('[data-lab-dismiss]').first().tap();
  await highlights.waitFor();
 }
}
async function goTrends(name,period){
 const link=host.locator('[data-route=tendencias][data-trends-window="'+period+'"]:visible').first();
 check(await link.isVisible(),name+': trends link');
 if(!await link.isVisible())return;
 await link.tap();
 await host.locator('[data-trend-card=energy]').waitFor();
 check(new URL(page.url()).hash===(period==='7'?'#tendencias':'#tendencias/'+period),name+': route');
 check(await topNav('tendencias').evaluate(el=>el.classList.contains('active')),name+': active navigation');
 await snap(name);
 check(await host.locator('[data-trend-period="'+period+'"][aria-pressed=true]').isVisible(),name+': selected period');
}
async function report(){
 const kpis=host.locator('[data-report-kpi]:visible,.ltsReportKpi:visible');
 check(await kpis.count()===0,'reports should not repeat trend cards');
 check(await host.locator('[data-report-scope]').isVisible(),'report scope');
 check(await host.locator('[data-report-coverage]:visible').count()===3,'weekly coverage');
 await goTrends('relatorios-tendencias','7');
 await topNav('mais').tap();
 await moreNav('analise').tap();
 await host.locator('#calendar-mode-month').tap();
 await host.locator('#calendar-mode-month[aria-pressed=true]').waitFor();
 await snap('relatorios-mes');
 check(await host.locator('[data-report-coverage]:visible').count()===3&&await kpis.count()===0,'monthly report coverage without KPIs');
 await goTrends('relatorios-mes-tendencias','1m');
}
async function plans(){
 const panel=host.locator('#personalWorkoutPlans');
 const text=await panel.innerText();
 check(text.includes('Treino de força')&&text.includes('03/01/2027'),'personal plan available');
 check(!/FULL BODY|Upper body workout|____|Start time/.test(text),'archived text absent on plan');
 await openSection('details[data-disclosure=training-imported-plans]','plano-importados');
 await openSection('details[data-disclosure=training-plan-comparison]','plano-comparacao');
}
async function sources(){
 const main=await host.innerText();
 check(!/131 amostras|TEST_DEVICE|77,4 min/.test(main),'raw Polar diagnostics hidden');
 const detail=await openSection('details[data-disclosure=polar-reading-details]','dados-leituras');
 check(/131/.test(detail),'Polar sample count available in disclosure');
 const fresh=host.locator('[data-freshness=waiting] [data-source-age]');
 const water=host.locator('[data-source-water-through]').first();
 const stamp=await host.locator('[data-source-as-of]').innerText();
 check(stamp.includes(br(dateFor(0))),'freshness date');
 check(await host.locator('[data-google-health] [data-google-health-action=authorize]').isVisible(),'Google connection');
 check((await fresh.allInnerTexts()).filter(v=>v.includes('Desatualizado')).length>=2,'outdated data');
 check((await water.innerText()).includes('13/10/2026'),'water date');
 await host.locator('[data-google-expired]').evaluate(element=>{
  element.scrollIntoView({block:'start',behavior:'instant'});
  window.scrollBy({top:element.getBoundingClientRect().top-60,behavior:'instant'});
 });
 await snap('dados-fontes');
}
async function train(){
 await page.locator('[data-training-coach]').waitFor();
 const recent=host.locator('[data-training-recent] .tcSessionRow[data-depth-workout]:visible');
 check(await recent.count()===3,'three recent sessions listed');
 check(await host.locator('.ltsRefSessionOverview:visible,[data-coach-latest][open]').count()===0,'no session expanded initially');
 for(const [selector,name] of [['[data-coach-groups]','grupos'],['details[data-disclosure=coach-progress]','progresso-exercicios']]){
  const group=page.locator(selector+' > summary');
  await align(group);
  await group.tap();
  await page.locator(selector+'[open]').waitFor();
  await snap(name);
  await group.tap();
 }
 if(await recent.count()){
  await recent.first().tap();
  await host.locator('.ltsRefSessionOverview').first().waitFor();
  check(!await host.locator('[data-training-coach]').isVisible(),'session in own screen');
  await snap('treino-selecionado');
  await topNav('nutricao').tap();
  await host.locator('[data-nutrition-verdict]').waitFor();
  await topNav('treinos').tap();
  await host.locator('[data-training-coach]').waitFor();
  log.returnToTraining={recent:await recent.count(),activeSession:await host.locator('.ltsRefSessionOverview:visible,[data-coach-latest][open]').count()};
  check(log.returnToTraining.recent===3&&!log.returnToTraining.activeSession,'return to training starts on session list');
 }
 for(const [selector,view,name] of [
  ['#training-tab-exercises','exercises','exercicios'],['#training-tab-history','history','historico'],['#training-tab-plan','plan','plano'],
  ['#training-tab-exercises','exercises',null],['button.trainingRecords','progress','registros-exercicios'],
  ['[data-depth-exercise]','exercise','historico-exercicio']]){
  await page.locator(selector).first().tap();
  await page.locator('[data-training-view="'+view+'"]').waitFor();
  if(name)await snap(name);
  if(view==='plan')await plans();
 }
}
try{
 const response=await page.goto(base+'#hoje');
 assert.equal(response.status(),200);
 await page.locator('[data-today-verdict]').waitFor();
 if(!projection)await snap('hoje');
 if(!baseUI)await meals();
 if(!projection)for(const route of ['nutricao','treinos','tendencias','evolucao','bio','saude','analise','tratamentos','dados','timeline']){
  if(route==='timeline')await page.locator('[data-route=timeline][data-all-records]').tap();
  else if(['bio','saude','analise','tratamentos','dados'].includes(route)){
   await topNav('mais').tap();
   if(route==='bio')await snap('mais');
   await moreNav(route).tap();
  }else await topNav(route).tap();
  await page.locator('body[data-product-route="'+route+'"]').waitFor();
  if(route==='tendencias'&&!baseUI)await trends();
  else await snap(route);
  if(route==='nutricao')await nutrition();
  if(route==='treinos')await train();
  if(route==='evolucao')await progress();
  if(route==='saude')await exams();
  if(route==='analise')await report();
  if(route==='dados'&&!baseUI)await sources();
 }
 await Promise.all(assets);
 log.writes=await page.evaluate(()=>[window.__reviewWrites,window.__reviewDenied]);
 for(const name of required){
   const entry=log.assets[name];
   check(entry?.status===200&&entry.sha256===hash(await readFile(path.join(root,name))),'asset '+name);
 }
 check(log.writes.every(rows=>Array.isArray(rows)&&rows.length===0),'SDK writes');
 check(!log.errors.length,'page error');
 check(!log.blocked.length,'blocked network request');
 assert.deepEqual(failures,[]);
 log.passed=true;
 console.log(build,log.engine,log.checks.length,'screens validated');
}finally{
 await save('test.json',JSON.stringify(log,null,2));
 await browser.close();
 await reader?.dispose();
}
