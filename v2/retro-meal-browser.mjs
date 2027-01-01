// iPhone regression for the native meal diary. Only the interface comes
// from Pages with --published. All reads and writes stay in a disposable SDK.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';
import {mealDays} from './src/native-meal-model.js';

const live=process.argv.includes('--published');
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17549/v2/';
const src=fileURLToPath(new URL('./',import.meta.url)),root=path.resolve(process.env.LTS_MEAL_BUILD||src);
const dir=process.env.LTS_TEST_CAPTURE;
if(dir)await mkdir(dir,{recursive:true});
const build=(await readFile(path.join(src,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const width=390,height=844,timezoneId='America/Sao_Paulo',now='2027-01-01T12:00:00-03:00';
const today='2027-01-01',source='2026-12-31',destination='2026-12-30',owner='synthetic-review-user';
const log={build,base,engine:engine.name(),width,height,timezoneId,now,synthetic:true,assets:{},checks:[],errors:[],blocked:[]};
const fixture=(entry_date,id,kcal)=>({
 entry_date,user_id:owner,entry_id:id,meal_slot:'breakfast',kind:'meal',created_at:entry_date+'T10:10:00-03:00',
 items:[{food:'Alimento de teste',grams:100,kcal,protein:4,carbs:8,fat:1}]
});
const archive='2025-03-15';
const oldMeal={...fixture(archive,'old-day',90),meal_slot:'dinner',
 items:[{food:'Fruta de teste',grams:60,kcal:55,protein:null,fat:null,carbs:null,mealMacrosOnly:true,mealProtein:12,mealRecordedAt:null},
  {food:'Suco de teste',grams:null,unitOnly:true,unitCount:100,unitLabel:'ml',kcal:35,protein:null,fat:null,carbs:null,mealMacrosOnly:true}]};
const initial=[fixture(source,'day-a',100),fixture(destination,'day-b',70),fixture(today,'today',55),oldMeal];

function installDiary(owner,today){
 const sdk=window.supabase.createClient(),from=sdk.from,db=window.__reviewDb;
 const rows=db.health_meal_diary=JSON.parse(sessionStorage.getItem('meal-test')||'null')||db.health_meal_diary;
 const attempts=window.attempts=JSON.parse(sessionStorage.getItem('attempts')||'[]');
 const error=code=>({error:{code}});
 sdk.from=table=>{
  const q=from(table);
  if(table!=='health_meal_diary')return q;
  const record=ops=>{
   if(ops.some(row=>!row.entry_id||row.user_id!==owner||!row.entry_date||row.entry_date>today))
    throw Error('unexpected diary payload');
   attempts.push(ops);sessionStorage.setItem('attempts',JSON.stringify(attempts));
  };
  const append=ops=>{
   rows.push(...ops.map(op=>({...op,created_at:new Date().toISOString()})));
   sessionStorage.setItem('meal-test',JSON.stringify(rows));
   if(window.loseAcknowledgement){window.loseAcknowledgement=false;return error('synthetic-timeout');}
   return {error:null};
  };
  q.upsert=(row,options)=>({abortSignal:async()=>{
   if(!options?.ignoreDuplicates||options.onConflict!=='user_id,entry_id'||row.kind!=='meal')
    throw Error('unexpected diary upsert');
   record([row]);
   return rows.some(r=>r.entry_id===row.entry_id)?{error:null}:append([row]);
  }});
  q.insert=ops=>({abortSignal:async()=>{
   record(ops);
   if(ops.length!==2||ops[0].kind!=='undo'||ops[1].kind!=='meal'||
     !rows.some(r=>r.entry_id===ops[0].reverses&&r.entry_date===ops[0].entry_date&&r.kind==='meal'))
      throw Error('expected atomic reversal and replacement on the appropriate dates');
   if(rows.some(r=>ops.some(o=>o.entry_id===r.entry_id)||r.reverses===ops[0].reverses))return error('23505');
   return append(ops);
  }});
  return q;
 };
 window.supabase.createClient=()=>sdk;
}
const sdk=reviewService({health_meal_diary:initial,health_water_diary:[],health_meal_suggestions:[]})+
 ';('+installDiary.toString()+')('+JSON.stringify(owner)+','+JSON.stringify(today)+');';
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId,serviceWorkers:'block'});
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
const page=await context.newPage(),assets=[];
page.setDefaultTimeout(14000);
page.on('pageerror',e=>log.errors.push(e.message));
page.on('response',r=>{
 const url=new URL(r.url());
 if(!url.href.startsWith(base)||!/\/(release\/(health\.js|health\.css|week\.js)|src\/core\.js)$/.test(url.pathname))return;
 assets.push(r.body().then(bytes=>{log.assets[path.basename(url.pathname)]={status:r.status(),url:url.href,sha256:createHash('sha256').update(bytes).digest('hex')};}));
});
await page.clock.setFixedTime(new Date(now));
const shot=async name=>{
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));});
 if(dir)await page.screenshot({path:path.join(dir,name+'.png'),scale:'css',animations:'disabled'});
};
const calendar=page.locator('[data-diary-date]').first();
const journal=day=>page.locator('[data-meal-diary][data-journal-date="'+day+'"]').first();
const form=page.locator('dialog.ltsMealPilot'),editor=page.locator('dialog.mealEdit');
const edit=day=>journal(day).locator('[data-meal-block=lunch] [data-meal-edit]').first();
const date=dialog=>dialog.locator('[data-meal-date]');
const time=dialog=>dialog.locator('[data-meal-time]');
const field=async(dialog,expected)=>{
 assert.equal(await date(dialog).inputValue(),expected);
 assert.equal(await date(dialog).getAttribute('max'),today);
 assert.ok(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 for(const input of [date(dialog),time(dialog)])assert.ok(await input.evaluate(el=>{
  const b=el.getBoundingClientRect();
  return b.width>=44&&b.height>=44&&b.x>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight;
 }));
};
async function expectDay(day,kcal){
 await page.waitForFunction(([day,kcal])=>{
  const dayField=document.querySelector('[data-diary-date]');
  const journal=document.querySelector('[data-meal-diary][data-journal-date="'+day+'"]');
  const card=document.querySelector('[data-day-total=energy]');
  return dayField?.value===day&&journal&&card?.innerText===kcal+' kcal'&&Number((journal.matches('[data-meal-kcal]')?journal:journal.querySelector('[data-meal-kcal]'))?.dataset.mealKcal)===kcal;
 },[day,kcal]);
}
async function selectDay(day,kcal){
 await calendar.waitFor();
 if((await calendar.inputValue())!==day)await calendar.fill(day);
 await expectDay(day,kcal);
}
async function snapshot(a,b){
 const {rows,attempts,denied}=await page.evaluate(()=>({rows:window.__reviewDb.health_meal_diary,attempts:window.attempts,denied:window.__reviewDenied}));
 assert.deepEqual(denied,[]);assert.deepEqual(rows.slice(0,initial.length),initial);
 const days=mealDays(rows);
 assert.deepEqual([source,destination,today].map(day=>days.get(day).totals.kcal),[a,b,55]);
 return {days,attempts,rows};
}
try{
 const response=await page.goto(base+'#hoje',{timeout:60000});
 assert.equal(response.status(),200);
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await calendar.waitFor();assert.equal(await calendar.inputValue(),today);
 await journal(today).locator('[data-meal-add=lunch]:enabled').tap();
 await field(form,today);assert.equal(await time(form).inputValue(),'12:00');
 await form.locator('[data-close]').tap();
 await page.locator('[data-diary-step="-1"]').first().tap();
 await expectDay(source,100);
 await shot('meal-day-before');
 await journal(source).locator('[data-meal-add=lunch]').tap();
 await form.waitFor();
 await field(form,source);assert.equal(await time(form).inputValue(),'');
 await time(form).fill('13:25');
 await form.locator('[data-food-query]').fill('arroz branco');
 await form.locator('[data-food-pick]').first().tap();
 await form.locator('[name=grams]').first().fill('100');
 assert.match(await form.locator('[data-totals]').innerText(),/128 kcal/);
 await shot('meal-create');
 const confirm=form.locator('button[type=submit]');
 await page.evaluate(()=>window.loseAcknowledgement=true);
 await confirm.tap();
 await form.getByText('Tentar novamente',{exact:true}).waitFor();
 await confirm.tap();await form.waitFor({state:'detached'});
 await expectDay(source,228);
 let saved=await snapshot(228,70);
 assert.equal(saved.rows.length,initial.length+1);assert.equal(saved.attempts.length,2);
 assert.deepEqual(saved.attempts[0],saved.attempts[1]);
 assert.equal(saved.rows[initial.length].items[0].mealRecordedAt,source+'T13:25:00-03:00');
 log.checks.push('created one retroactive lunch in the selected day despite lost acknowledgement');
 await page.reload({timeout:60000});await selectDay(source,228);
 await edit(source).tap();await editor.waitFor();await field(editor,source);
 assert.equal(await time(editor).inputValue(),'13:25');
 await editor.locator('[data-edit-amount]').fill('150');
 assert.equal(await editor.locator('[data-edit-day-kcal]').getAttribute('data-edit-day-kcal'),'292');
 await shot('meal-edit');
 const save=editor.locator('[data-edit-save]');
 await save.tap();await editor.waitFor({state:'detached'});
 await expectDay(source,292);
 await snapshot(292,70);
 await page.reload({timeout:60000});await selectDay(source,292);
 log.checks.push('edited past portion; total persisted after reload');
 await edit(source).tap();await editor.waitFor();
 await date(editor).fill(destination);
 assert.equal(await editor.locator('[data-edit-day-kcal]').getAttribute('data-edit-day-kcal'),'262');
 await shot('meal-move');
 await page.evaluate(()=>window.loseAcknowledgement=true);
 await save.tap();await save.filter({hasText:'Tentar de novo'}).waitFor();
 await save.tap();await editor.waitFor({state:'detached'});
 await expectDay(source,100);
 assert.equal(await edit(source).count(),0);
 const moved=await snapshot(100,262);
 assert.equal(moved.rows.length,initial.length+5);assert.equal(moved.attempts.length,5);
 assert.deepEqual(moved.attempts[3],moved.attempts[4]);
 await selectDay(destination,262);
 await edit(destination).tap();await editor.waitFor();await field(editor,destination);
 assert.equal(await time(editor).inputValue(),'13:25');
 await editor.locator('[data-edit-close]').tap();
 await page.reload({timeout:60000});await selectDay(destination,262);
 await snapshot(100,262);
 await page.locator('[data-diary-step="1"]').first().tap();await expectDay(source,100);
 log.checks.push('moved meal atomically, retried identical IDs, checked both days and reload, today unchanged');
 await selectDay(archive,90);
 const oldItem=journal(archive).locator('[data-meal-block=dinner] [data-meal-edit]').last();
 await oldItem.tap();await field(editor,archive);
 assert.equal(await time(editor).inputValue(),'');
 assert.equal(await editor.locator('[data-edit-protein]').inputValue(),'12');
 assert.equal(await editor.locator('[data-edit-amount]').inputValue(),'100');
 await editor.locator('[data-edit-amount]').fill('200');
 await editor.locator('[data-edit-protein]').fill('14');
 await shot('meal-edit-archive');
 await save.tap();await editor.waitFor({state:'detached'});
 await expectDay(archive,125);
 await page.reload({timeout:60000});await selectDay(archive,125);
 const old=(await snapshot(100,262)).days.get(archive);
 assert.equal(old.totals.protein,14);assert.equal(old.totals.carbs,null);
 assert.equal(old.meals[0].items[1].unitCount,200);assert.equal(old.meals[0].items[1].grams,null);
 assert.equal(old.meals[0].items[0].protein,null);assert.equal(old.meals[0].recorded,null);
 log.checks.push('calendar opened 2025, preserved unknown time, changed mL and meal-only protein, reloaded');
 log.totals={archive:[90,125],source:[100,228,292,100],destination:[70,70,70,262],today:[55,55,55,55]};
 log.simulatedTransactions=4;log.simulatedAttempts=6;log.realWrites=0;
 await Promise.all(assets);
 if(live)for(const key of ['health.js','health.css','week.js','core.js']){
  assert.equal(log.assets[key]?.status,200,key);assert.equal(new URL(log.assets[key].url).searchParams.get('v'),build,key);
 }
 assert.deepEqual(log.errors,[]);assert.deepEqual(log.blocked,[]);
 if(dir)await writeFile(path.join(dir,'results.json'),JSON.stringify(log,null,2));
 console.log(JSON.stringify(log));
}catch(error){
 await shot('Failure').catch(()=>{});
 console.error(log,await page.locator('body').innerText().then(x=>x.slice(-600)).catch(()=>''));
 throw error;
}finally{await browser.close();}
