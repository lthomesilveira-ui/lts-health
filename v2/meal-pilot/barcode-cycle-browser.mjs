// Browser regression. The only live requests allowed by --published are GETs
// to the static Pages build. The account, diary, personal items and dates are
// isolated in a new browser context. No camera or third-party lookup is used.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {reviewService} from '../synthetic-review-service.mjs';
import {mealDays} from '../src/native-meal-model.js';

const live=process.argv.includes('--published');
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17549/v2/';
const source=fileURLToPath(new URL('../',import.meta.url));
const root=path.resolve(process.env.LTS_MEAL_BUILD||source);
const dir=process.env.LTS_TEST_CAPTURE;
if(dir)await mkdir(dir,{recursive:true});
const build=(await readFile(path.join(root,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const today='2027-01-02',day='2027-01-01',now=today+'T09:00:00-03:00',owner='synthetic-review-user';
const width=390,height=844,timezoneId='America/Sao_Paulo';
const external=process.env.LTS_CYCLE_INPUT;
const sample=external?JSON.parse(await readFile(external,'utf8')):{
  prior:[[309.5,24.5,35,10],[680,35,90,18],[501,29,54,19]],
  morning:[300,30,33,5],time:'08:15'
};
const report={build,base,engine:engine.name(),width,height,timezoneId,now,
 fixture:external?'isolated aggregate projection':'synthetic',assets:{},screenshots:[],checks:[],errors:[],blocked:[]};
const nutrients=['kcal','protein','carbs','fat'];
const macros=values=>Object.fromEntries(nutrients.map((k,i)=>[k,values[i]]));
const values=item=>nutrients.map(k=>item[k]);
const sum=rows=>nutrients.map((k,i)=>Math.round(rows.reduce((n,v)=>n+v[i],0)*10)/10);
const fmt=(n,dp=0)=>n.toLocaleString('pt-BR',{maximumFractionDigits:dp});
const barcode='7891025122067',label='YoPro iogurte proteico morango 15g';
const ml=unitCount=>({unitCount,unitOnly:true,unitLabel:'ml',grams:null});
const standard={food:label,...ml(250),...macros([150,15,17,3])};
// The previous serving has different rounding. It is not the label's basis.
const breakfast={food:'YoPro morango 15g',...ml(500),...macros(sample.morning)};
const entry=(date,slot,t,item)=>({
 user_id:owner,entry_id:'sample-'+date+'-'+slot,entry_date:date,kind:'meal',meal_slot:slot,
 created_at:date+'T'+t+':05-03:00',items:[{...item,mealRecordedAt:date+'T'+t+':00-03:00'}]
});
const initial=[entry(today,'breakfast',sample.time,breakfast),...sample.prior.map((fields,i)=>
 entry(day,['breakfast','lunch','dinner'][i],['08:00','12:00','19:00'][i],
  {food:'Refeição de teste '+(i+1),grams:100,...macros(fields)}))];
const baseDay=sum(sample.prior);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

// Emulate the append-only SDK's insert and idempotent upsert contracts.
// Explicitly reject any writes to the second day or a different meal.
function installDiary(owner,target,standard){
 const sdk=window.supabase.createClient(),from=sdk.from,db=window.__reviewDb;
 const rows=db.health_meal_diary=JSON.parse(sessionStorage.getItem('cycle-rows')||'null')||db.health_meal_diary;
 const batches=window.__cycleBatches=JSON.parse(sessionStorage.getItem('cycle-batches')||'[]');
 const key='lts-health-foods-v1:'+owner;
 if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify([standard]));
 sdk.from=table=>{
  const query=from(table);
  if(table!=='health_meal_diary')return query;
  const append=ops=>{
   if(!Array.isArray(ops)||!ops.length||ops.length>2)throw Error('Expected bounded insert');
   const ids=new Set(rows.map(r=>r.entry_id));
   for(const op of ops){
    if(!op.entry_id||ids.has(op.entry_id)||op.entry_date!==target||op.user_id!==owner)
     throw Error('Target or id violation');
    if(op.kind==='undo'){
     if(!rows.some(r=>r.entry_id===op.reverses&&r.entry_date===target&&r.meal_slot==='snack')||
        rows.some(r=>r.reverses===op.reverses)||op.items.length)throw Error('Invalid reversal');
    }else if(op.kind!=='meal'||op.meal_slot!=='snack'||op.items.length!==1)throw Error('Unexpected meal');
    ids.add(op.entry_id);
   }
   batches.push(ops.map(r=>r.kind));
   rows.push(...ops.map(op=>({...op,created_at:new Date(Date.now()+1000*batches.length).toISOString()})));
   sessionStorage.setItem('cycle-rows',JSON.stringify(rows));
   sessionStorage.setItem('cycle-batches',JSON.stringify(batches));
   return {error:null};
  };
  query.upsert=(row,options)=>({abortSignal:async()=>{
   if(!options.ignoreDuplicates||options.onConflict!=='user_id,entry_id'||row.kind!=='meal')throw Error('Unsafe insert');
   if(rows.some(r=>r.entry_id===row.entry_id))return {error:null};
   return append([row]);
  }});
  query.insert=ops=>({abortSignal:async()=>append(ops)});
  return query;
 };
 window.supabase.createClient=()=>sdk;
}
const sdk=reviewService({health_meal_diary:initial,health_water_diary:[],health_meal_suggestions:[]})+
 ';('+installDiary.toString()+')('+[owner,day,standard].map(v=>JSON.stringify(v)).join(',')+');';
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
report.version=browser.version();
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId,serviceWorkers:'block'});
const prefix=new URL(base).pathname;
const files=['index.html','release/health.js','release/health.css','release/week.js','src/core.js'];
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()==='GET'&&url.href.startsWith(base)){
  const name=url.pathname.slice(prefix.length)||'index.html',file=path.resolve(root,name);
  if(name==='release/supabase.js')return route.fulfill({body:sdk,contentType:'application/javascript',headers:{'cache-control':'no-store'}});
  if(file.startsWith(root+path.sep)){
   if(!live)return route.fulfill({path:file});
   for(let n=0;n<3;n++){
    try{
     const response=await route.fetch({maxRedirects:0,timeout:20000});
     if(response.status()===200&&(!files.includes(name)||hash(await response.body())===hash(await readFile(file))))
      return await route.fulfill({response});
    }catch(e){if(n===2)report.errors.push(e.message);}
   }
  }
 }
 report.blocked.push(req.method()+' '+url.pathname);
 return route.abort();
});
const page=await context.newPage(),assets=[];
page.setDefaultTimeout(15000);
page.on('pageerror',error=>report.errors.push(error.message));
page.on('response',r=>{
 const url=new URL(r.url()),name=url.pathname.slice(prefix.length)||'index.html';
 if(!url.href.startsWith(base)||!files.includes(name))return;
 assets.push(r.body().then(bytes=>{report.assets[name]={url:url.href,status:r.status(),sha256:hash(bytes)};}));
});
await page.clock.setFixedTime(new Date(now));
await page.addInitScript(()=>Object.defineProperty(navigator,'mediaDevices',{
 configurable:true,value:{async getUserMedia(){throw new DOMException('Manual test','NotAllowedError');}}
}));
const diary=date=>page.locator('[data-meal-diary][data-journal-date="'+date+'"]').first();
const dateField=page.locator('[data-diary-date]').first();
const snack=diary(day).locator('[data-meal-block=snack]');
const form=page.locator('dialog.ltsMealPilot'),editor=page.locator('dialog.mealEdit');
const control=name=>editor.locator('[data-edit-'+name+']');
const save=control('save'),remove=control('delete');
const undo=diary(day).locator('[data-meal-restore]');
const settle=()=>page.evaluate(async()=>{
 await document.fonts.ready;
 for(let i=0;i<3;i++)await new Promise(done=>requestAnimationFrame(done));
});
async function shot(name,loc,block='center'){
 if(loc){
  await loc.waitFor();
  await loc.evaluate((e,block)=>e.scrollIntoView({behavior:'instant',block}),block);
 }
 await settle();
 if(dir){
  const bytes=await page.screenshot({path:path.join(dir,name+'.png'),scale:'css',animations:'disabled'});
  assert.equal(bytes.readUInt32BE(16),width);
  assert.equal(bytes.readUInt32BE(20),height);
  report.screenshots.push({name,sha256:hash(bytes)});
 }
}
const state=()=>page.evaluate(()=>({rows:window.__reviewDb.health_meal_diary,
 batches:window.__cycleBatches,denied:window.__reviewDenied,other:window.__reviewWrites}));
const revisions=[['meal'],['undo','meal'],['undo'],['meal'],['undo']];
const time='16:20';
let edited;
async function verify(stage,number,quantity=0){
 const item=quantity===250?[150,15,17,3]:quantity===300?[180,18,20.4,3.6]:null;
 const totals=item?sum([baseDay,item]):baseDay;
 await page.waitForFunction(([day,kcal,formatted])=>{
  const section=document.querySelector('[data-journal-date="'+day+'"]');
  const intake=document.querySelector('[data-day-total=energy] [data-net=intake]');
  const amount=section?.matches('[data-meal-kcal]')?section:section?.querySelector('[data-meal-kcal]');
  return section&&Number(amount?.dataset.mealKcal)===kcal&&intake?.innerText===formatted;
 },[day,totals[0],fmt(totals[0])]);
 await settle();
 assert.equal(await dateField.inputValue(),day);
 assert.equal(await page.locator('[data-day-total=energy] small').innerText(),'kcal');
 assert.equal(await page.locator('[data-day-total=protein]').innerText(),fmt(totals[1],1)+' g');
 const s=await state();
 assert.deepEqual(s.batches,revisions.slice(0,number));
 assert.deepEqual(s.denied,[]);assert.deepEqual(s.other,[]);
 assert.deepEqual(s.rows.slice(0,initial.length),initial,'existing meals are immutable');
 const days=mealDays(s.rows);
 const d=days.get(day),morning=days.get(today);
 assert.deepEqual(values(d.totals),totals);
 assert.deepEqual(values(morning.totals),sample.morning);
 assert.equal(morning.meals.length,1);
 assert.deepEqual(s.rows.filter(r=>r.entry_date===today),[initial[0]]);
 const added=d.meals.filter(m=>m.slot==='snack');
 assert.equal(added.length,item?1:0);
 assert.equal(await snack.locator('[data-meal-edit]').count(),added.length);
 if(item){
  const [meal]=added;
  assert.equal(meal.items.length,1);
  const [food]=meal.items;
  assert.match(food.food,/YoPro.*morango/i);
  assert.equal(food.barcode,barcode);
  assert.deepEqual([food.unitOnly,food.unitLabel.toLowerCase(),food.unitCount,food.grams],[true,'ml',quantity,null]);
  assert.deepEqual(values(food),item);
  assert.equal(meal.recorded,day+'T'+time+':00-03:00');
  const {entry_id,created_at,...comparable}=s.rows.find(r=>r.entry_id===meal.id);
  if(number===2)edited=comparable;
  if(number===4)assert.deepEqual(comparable,edited,'undo restores fields, time, quantity, macros and EAN');
  assert.equal(await snack.locator('[data-subtotal]').innerText(),item[0]+' kcal');
 }else {
  assert.deepEqual(await snack.locator('.mbEmpty').innerText(),'Sem registro');
  assert.deepEqual(d.meals,mealDays(initial).get(day).meals);
 }
 report.checks.push({stage,date:day,quantity,added:item&&macros(item),totals:macros(totals),
  shownKcal:fmt(totals[0]),entriesToday:morning.meals.length,todayUnchanged:true,batches:s.batches.length});
}
async function todayItem(stage){
 await diary(today).waitFor();
 const block=diary(today).locator('[data-meal-block=breakfast]');
 await block.locator('[data-meal-edit]').waitFor();
 assert.equal(await block.locator('[data-meal-edit]').count(),1);
 const details=block.locator('.mealFood details');
 if(!await details.evaluate(node=>node.open))await details.locator('summary').tap();
 await settle();
 const text=await details.innerText();
 assert.ok(text.includes(sample.time));
 assert.match(text,/500\s*ml/i);assert.match(text,/300 kcal/);
 assert.deepEqual((await state()).rows.filter(r=>r.entry_date===today),[initial[0]]);
 report.checks.push({stage,date:today,time:sample.time,quantity:500,totals:macros(sample.morning),entries:1});
 await shot(stage,block);
}
async function reload(){
 await page.reload({timeout:60000});
 await dateField.waitFor();
 if(await dateField.inputValue()!==day)await dateField.fill(day);
}
async function openEdit(){
 await snack.locator('[data-meal-edit]').tap();
 await editor.waitFor();
 assert.equal(await editor.locator('[data-meal-date]').inputValue(),day);
 assert.equal(await editor.locator('[data-meal-time]').inputValue(),time);
}
async function commit(button){
 await button.tap();
 await editor.waitFor({state:'detached'});
 await undo.waitFor();
}
try{
 const response=await page.goto(base+'#hoje',{timeout:60000});
 assert.equal(response.status(),200);
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await todayItem('01-morning-before');
 await page.locator('[data-diary-step="-1"]').tap();
 await verify('before',0);
 await shot('02-prior-day',page.locator('.dayIntro'),'start');
 await shot('03-empty-snack',snack);
 await snack.locator('[data-meal-add=snack]').tap();
 await form.waitFor();
 assert.equal(await form.locator('[data-meal-date]').inputValue(),day);
 await form.locator('[data-meal-time]').fill(time);
 await form.locator('[data-meal-time]').blur();
 await form.locator('[data-code-toggle]').tap();
 await form.locator('[data-barcode-input]').fill(barcode);
 await shot('04-ean');
 await form.locator('[data-barcode-search]').tap();
 const item=form.locator('[data-items] [name=food]').first();
 await item.waitFor({state:'attached'});
 assert.match(await item.inputValue(),/YoPro.*morango/i);
 assert.equal(await form.locator('[data-meal-date]').inputValue(),day);
 assert.equal(await form.locator('[data-meal-time]').inputValue(),time);
 assert.equal(await form.locator('[data-slot-pick=snack]').getAttribute('aria-pressed'),'true');
 const fields=['unitCount',...nutrients];
 for(const [i,field]of fields.entries())assert.equal(Number(await form.locator('[data-items] [name='+field+']').first().inputValue()),[250,150,15,17,3][i]);
 assert.equal((await state()).batches.length,0);
 await shot('05-preview-250');
 await form.locator('button[type=submit]').tap();
 await form.waitFor({state:'detached'});
 await verify('insert',1,250);
 await shot('06-inserted',snack);
 await shot('07-day-added',page.locator('.dayIntro'),'start');
 await reload();await verify('insert-reloaded',1,250);
 await openEdit();
 assert.equal(await control('amount').inputValue(),'250');
 await shot('08-edit-before');
 await control('amount').fill('300');await control('amount').blur();
 assert.equal(Number(await control('item-kcal').getAttribute('data-edit-item-kcal')),180);
 assert.deepEqual(await editor.locator('.editMacros b').allTextContents(),['18 g','20,4 g','3,6 g']);
 await shot('09-edit-preview');
 await commit(save);await verify('edited',2,300);
 await shot('10-edited',snack);
 await shot('11-day-edited',page.locator('.dayIntro'),'start');
 await reload();await verify('edited-reloaded',2,300);
 await openEdit();await commit(remove);await verify('removed',3);
 await shot('12-removed',undo);
 await shot('13-removed-snack',snack);
 await undo.tap();await verify('restored',4,300);
 await shot('14-restored',snack);
 await openEdit();await shot('15-restored-proof');
 await commit(remove);await verify('clean',5);
 await shot('16-clean',undo);
 await reload();await verify('clean-reloaded',5);
 await shot('17-prior-final',page.locator('.dayIntro'),'start');
 await shot('18-snack-final',snack);
 await page.locator('[data-diary-today]').tap();await todayItem('19-morning-final');
 await Promise.all(assets);
 if(live)for(const name of files){
  assert.equal(report.assets[name]?.status,200,name);
  assert.equal(report.assets[name].sha256,hash(await readFile(path.join(root,name))),name);
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.blocked,[]);
 report.realWrites=0;report.syntheticTransactions=5;report.restorationIdentical=true;
 report.initialRowsUntouched=true;report.finalRowsUnchangedAfterReconciliation=true;
 report.passed=true;
 console.log(engine.name(),build,'barcode roundtrip completed, five synthetic transactions and zero real writes');
}catch(e){
 console.error(report.errors,report.blocked,await page.locator('body').innerText().then(t=>t.slice(-700)).catch(()=>''));
 await shot('failure').catch(()=>{});
 throw e;
}finally{
 if(dir)await writeFile(path.join(dir,'test.json'),JSON.stringify(report,null,2));
 await browser.close();
}
