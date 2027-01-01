// Run with LTS_MEAL_BUILD set to a Pages build; --published fetches its public assets.
// The default fixture is fictitious. Optional aggregate input stays outside the repo.
// No real auth, backend reads, user data uploads, or writes in either mode.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';

const live=process.argv.includes('--published'),source=fileURLToPath(new URL('./',import.meta.url));
const root=path.resolve(process.env.LTS_MEAL_BUILD||source),dir=process.env.LTS_TEST_CAPTURE;
const build=(await readFile(path.join(source,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17549/v2/';
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const width=Number(process.env.LTS_TEST_WIDTH||390),height=width===320?650:844;
const timezoneId='America/Sao_Paulo',owner='synthetic-review-user';
const external=process.env.LTS_BALANCE_INPUT;
const input=external?JSON.parse(await readFile(external,'utf8')):{
 now:'2028-01-01T09:00:00-03:00',
 days:[{date:'2028-01-01',intake:1240,spent:null},{date:'2027-12-31',intake:2280,spent:2580}],
 status:{status:'partial',checked_at:'2028-01-01T08:00:00-03:00'},workoutKcal:[330,410],
 totals:[
  {metric_date:'2027-12-31',value:2580,known_partial:false,report_closed:true},
  {metric_date:'2028-01-01',value:0,known_partial:true,report_closed:false},
  {metric_date:'2028-01-01',value:740,components_summed:true,known_partial:true,report_closed:false}
 ]
};
const {days:[today,previous],now,status,workoutKcal=[],totals}=input;
assert.equal(new Intl.DateTimeFormat('en-CA',{timeZone:timezoneId}).format(new Date(now)),today.date);
assert.equal(Date.parse(today.date)-Date.parse(previous.date),86400000);
const metrics=input.days.map(({date,intake},i)=>({
 source_record_id:'input-'+i,metric_date:date,metric_type:'dietary_energy_kcal',unit:'kcal',value:intake,
 source_family:'native',source_name:'Diário',canonical_status:'canonical'
}));
for(const [i,row] of totals.entries()){
 const {metric_date,value,source_name='Polar Flow',source_family='polar_flow',canonical_status='canonical',
  updated_at,known_partial,report_closed,flow_date,flow_sync,components_summed=false,confidence}=row;
 metrics.push({source_record_id:'polar-'+i,metric_date,metric_type:'total_energy_kcal',unit:'kcal',value,
  source_name,source_family,canonical_status,confidence,updated_at,known_partial,report_closed,flow_date,flow_sync,components_summed});
}
// Independent fixture for the current day. Two different coverage instants
// must project to the newest value, without adding them or changing yesterday.
if(process.argv.includes('--intraday')){
 assert.ok(!external);
 today.spent=960;
 for(const [time,value] of [['08:30:00',960],['07:15:00',780]]){
  metrics.push({source_record_id:'polar_flow:intraday_energy_kcal:'+today.date+'T'+time,
    metric_type:'polar_intraday_energy_kcal',metric_date:today.date,value,unit:'kcal',
    source_name:'Polar Flow',source_family:'polar_flow',canonical_status:'candidate',
    confidence:'authenticated_provider_daily_report',known_partial:true,report_closed:false,
    components_summed:false,flow_date:today.date});
 }
}
const db={
 health_source_daily_metrics:metrics,
 health_polar_total_sync_status:status?[{user_id:owner,status:status.status,checked_at:status.checked_at}]:[],
 health_polar_sessions:workoutKcal.map((recorded_calories,i)=>({source_record_id:'session-'+i,workout_date:today.date,recorded_calories})),
 health_workouts:workoutKcal.map((calories_kcal,i)=>({source_record_id:'exercise-'+i,workout_date:today.date,
   source:'Polar Flow',is_canonical:true,record_status:'confirmed',calories_kcal}))
};
const log={build,base,engine:engine.name(),width,height,timezoneId,clock:now,
 input:external?'isolated aggregate projection':'synthetic',assets:{},checks:[],blocked:[],errors:[]};
const sdk=reviewService(db),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
if(dir)await mkdir(dir,{recursive:true});
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
log.browserVersion=browser.version();
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId,serviceWorkers:'block'});
const basePath=new URL(base).pathname;
const required=['index.html','release/health.js','release/health.css','release/week.js','src/core.js'];
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()==='GET'&&url.href.startsWith(base)){
  const name=url.pathname.slice(basePath.length)||'index.html',file=path.resolve(root,name);
  if(name==='release/supabase.js')return route.fulfill({body:sdk,contentType:'application/javascript',headers:{'cache-control':'no-store'}});
  if(file.startsWith(root+path.sep)){
   if(!live)return route.fulfill({path:file});
   // Fetch by the public URL with the runner's trusted CA. Do not follow redirects.
   const response=await route.fetch({maxRedirects:0,timeout:30000});
   if(response.status()===200&&(!required.includes(name)||hash(await response.body())===hash(await readFile(file))))
    return route.fulfill({response});
  }
 }
 log.blocked.push(req.method()+' '+url.pathname);return route.abort();
});
const page=await context.newPage(),assets=[];
page.setDefaultTimeout(16000);
page.on('pageerror',error=>log.errors.push(error.message));
page.on('response',r=>{
 const url=new URL(r.url()),name=url.pathname.slice(basePath.length)||'index.html';
 if(!url.href.startsWith(base)||!required.includes(name))return;
 assets.push(r.body().then(bytes=>{log.assets[name]={status:r.status(),url:url.href,sha256:hash(bytes)};}));
});
await page.clock.setFixedTime(new Date(now));
const valuesFor=({intake,spent,balance})=>{
 const net=spent==null?null:intake-spent;
 if(balance!==undefined)assert.equal(balance,net,'verified input balance');
 return [intake,spent,net];
};
const fmt=(x,i)=>x===null?'Pendente':(x<0?'−':x>0&&i===2?'+':'')+Math.abs(x).toLocaleString('pt-BR');
const row=date=>page.locator('[data-net-date="'+date+'"]').first();
const selector='[data-diary-date]';
const ready=async date=>{
 await page.waitForFunction(([selector,date])=>document.querySelector(selector)?.value===date,[selector,date]);
 await row(date).waitFor();
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));});
};
async function check(day,view){
 const line=row(day.date),actual=[];
 const expected=valuesFor(day).map(fmt);
 if(day===today&&today.spent!=null)expected[1]='~'+expected[1];
 await line.waitFor();
 for(const key of ['intake','spent','balance']){
  const cell=line.locator('[data-net='+key+']');
  await cell.waitFor();
  const info=await cell.evaluate(e=>{
   const r=e.getBoundingClientRect(),style=getComputedStyle(e);
   return {text:e.innerText.trim().replace(/\s+/g,' '),left:r.left,right:r.right,top:r.top,bottom:r.bottom,
    visible:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),font:parseFloat(style.fontSize),
    overflow:e.scrollWidth>e.clientWidth+1};
  });
  assert.ok(info.left>=0&&info.right<=width+1&&info.top>=0&&info.bottom<=height&&info.visible&&!info.overflow,JSON.stringify(info));
  if(day.date===previous.date){
   const unit=await cell.evaluate(e=>{
    const u=e.nextElementSibling;
    if(!u)return null;
    const r=u.getBoundingClientRect(),a=e.getBoundingClientRect(),box=e.closest('.netMetric').getBoundingClientRect();
    return {label:u.innerText,visible:r.width>0&&r.height>0&&r.left>=box.left-1&&r.right<=box.right+1&&
     r.bottom<=innerHeight&&u.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),inline:r.top<a.bottom&&r.left>=a.right-1};
   });
   if(/^(pendente|—)$/i.test(info.text))assert.equal(unit,null);
   else assert.deepEqual(unit,{label:'kcal',visible:true,inline:true},key+' unit on '+view);
  }
  actual.push(/^pendente$/i.test(info.text)?'Pendente':info.text);
 }
 assert.deepEqual(actual,expected);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 log.checks.push({view,date:day.date,actual,expected,visible:true});
}
async function capture(name,date){
 if(!dir)return;
 const clipBottom=await row(date).evaluate(e=>Math.ceil((e.closest('.dayEnergy')||e).getBoundingClientRect().bottom+5));
 assert.ok(clipBottom<=height);
 await page.screenshot({path:path.join(dir,name+'-energy.png'),clip:{x:0,y:0,width,height:clipBottom},scale:'css',animations:'disabled'});
 if(!external)await page.screenshot({path:path.join(dir,name+'.png'),scale:'css',animations:'disabled'});
}
try{
 const response=await page.goto(base+'#hoje',{timeout:60000});
 assert.equal(response.status(),200);
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await ready(today.date);
 await check(today,'today');await check(previous,'today');
 await capture('today',previous.date);
 if(today.spent==null){
  await page.locator('[data-week-id=today-energy]').tap();
  const help=page.locator('.netSteps');
  await help.waitFor();
  assert.match(await help.innerText(),/Saldo pendente[\s\S]*sincronize o relógio[\s\S]*treinos não são somados/i);
  assert.ok(await help.locator('[data-route=dados]').isVisible());
  if(dir)await help.screenshot({path:path.join(dir,'pending-help.png'),scale:'css',animations:'disabled'});
  log.help='pending guidance verified';
  await page.locator('[data-week-back]').tap();await ready(today.date);
 }
 const priorLink=page.locator('[data-diary-open="'+previous.date+'"].closedEnergy');
 assert.ok(await priorLink.evaluate(e=>e.getBoundingClientRect().height>=44));
 await priorLink.tap();
 await ready(previous.date);await check(previous,'previous');
 await capture('previous',previous.date);
 await page.locator('[data-diary-today]').first().tap();
 await ready(today.date);await check(today,'returned');await check(previous,'returned');
 const before=await page.evaluate(()=>({writes:window.__reviewWrites,denied:window.__reviewDenied}));
 assert.deepEqual(before,{writes:[],denied:[]});
 await page.locator('[data-diary-step="-1"]').first().tap();
 await ready(previous.date);await check(previous,'arrow');
 await page.locator('[data-diary-step="1"]').first().tap();
 await ready(today.date);
 await page.reload({timeout:60000});await ready(today.date);await check(today,'reload');await check(previous,'reload');
 await Promise.all(assets);
 for(const name of required){
  const asset=log.assets[name];assert.equal(asset?.status,200,name);
  if(name!=='index.html')assert.equal(new URL(asset.url).searchParams.get('v'),build,name);
  assert.equal(asset.sha256,hash(await readFile(path.join(root,name))),name);
 }
 assert.deepEqual(log.blocked,[]);assert.deepEqual(log.errors,[]);
 assert.deepEqual(await page.evaluate(()=>({writes:window.__reviewWrites,denied:window.__reviewDenied})),before);
 log.writes=0;
 if(dir)await writeFile(path.join(dir,'test.json'),JSON.stringify(log,null,2));
 console.log(engine.name(),width,height,build,live?'published':'local',log.input,log.checks.length,'checks; all five assets matched; no writes');
}catch(error){
 if(dir&&!external)await page.screenshot({path:path.join(dir,'failure.png'),scale:'css'}).catch(()=>{});
 console.error(log.errors,log.blocked,await page.locator('.wkHome').first().innerText({timeout:1500}).then(s=>s.slice(0,450)).catch(()=>''));
 throw error;
}finally{await browser.close();}
