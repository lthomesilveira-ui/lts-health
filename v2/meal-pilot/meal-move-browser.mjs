// Move an existing food in the real UI with an isolated in-memory diary.
// For --published only GETs of the static Pages files are allowed. The SDK
// is replaced before the application starts. Never use account credentials.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {reviewService} from '../synthetic-review-service.mjs';

const live=process.argv.includes('--published');
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17549/v2/';
const root=path.resolve(process.env.LTS_MEAL_BUILD||fileURLToPath(new URL('../',import.meta.url)));
const capture=process.env.LTS_TEST_CAPTURE;
if(capture)await mkdir(capture,{recursive:true});
const build=(await readFile(path.join(root,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const owner='synthetic-review-user',today='2027-01-02',prior='2027-01-01',now=today+'T18:30:00-03:00';
const width=390,height=844,timezoneId='America/Sao_Paulo';
const names={breakfast:'Café da manhã',lunch:'Almoço',dinner:'Jantar',snack:'Lanches'};
const slots=Object.keys(names),metrics=['kcal','protein','carbs','fat'];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const report={build,base,width,height,timezoneId,now,engine:engine.name(),fixture:'synthetic',assets:{},
 screens:[],checks:[],moves:[],errors:[],blocked:[],passed:false};
const food=(food,grams,kcal,protein,carbs,fat)=>({food,grams,kcal,protein,carbs,fat});
const entry=(n,date,slot,time,items,photo=false)=>({
 user_id:owner,entry_id:'00000000-0000-4000-8000-00000000000'+n,entry_date:date,kind:'meal',meal_slot:slot,
 item_slots:null,photo_used:photo,reverses:null,shortcut_name:null,created_at:date+'T'+time+':09-03:00',
 items:[{...items[0],mealRecordedAt:date+'T'+time+':00-03:00'},...items.slice(1)]
});
const single=entry(1,today,'snack','15:42',[food('Torta de legumes',125,248,10,34,8)],true);
const group=entry(2,prior,'dinner','18:06',[food('Arroz',100,130,3,28,1),
 food('Tilápia grelhada',170,224,42,0,6),food('Vagem',60,21,1,4,0)],true);
const initial=[single,group,entry(3,today,'breakfast','07:12',[food('Omelete',140,220,14,6,15)]),
 entry(4,today,'lunch','12:33',[food('Risoto de frango',260,410,32,39,15)]),
 entry(5,prior,'lunch','12:15',[food('Sopa de legumes',320,160,6,25,4)])];

// Emulate the conditional PATCH. If the acknowledgement is lost, a retry
// with the old slot cannot apply twice. The read-only SDK forbids inserts.
function install(owner,slots){
 const sdk=window.supabase.createClient(),from=sdk.from,db=window.__reviewDb;
 const rows=JSON.parse(sessionStorage.getItem('move-rows')||'null')||db.health_meal_diary;
 const writes=window.moves=JSON.parse(sessionStorage.getItem('move-log')||'[]');
 db.health_meal_diary=rows;
 window.taps=[];
 document.addEventListener('click',e=>{
  if(e.isTrusted)window.taps.push(e.target.closest('button')?.getAttributeNames().find(k=>k.startsWith('data-'))||e.target.tagName);
 },true);
 const reject=reason=>{window.__reviewDenied.push(reason);throw Error(reason);};
 sdk.from=table=>{
  const query=from(table);
  if(table!=='health_meal_diary')return query;
  query.update=patch=>{
   const filters={};
   const q={
    eq(k,v){filters[k]=v;return q;},
    is(k,v){filters[k]=v;return q;},
    select(fields){if(!fields.includes('item_slots'))reject('missing projection');return q;},
    async abortSignal(signal){
     if(signal.aborted||filters.user_id!==owner||filters.kind!=='meal'||!filters.entry_date||!filters.entry_id||
       !Object.hasOwn(filters,'meal_slot')||!Object.hasOwn(filters,'item_slots'))reject('unbounded update');
     if(Object.keys(patch).some(k=>!['meal_slot','item_slots'].includes(k))||
       !slots.includes(patch.meal_slot)||Object.values(patch.item_slots||{}).some(v=>!slots.includes(v)))reject('unexpected patch');
     const idx=rows.findIndex(row=>Object.entries(filters).every(([k,v])=>k==='item_slots'&&v!=null?
       JSON.stringify(row[k])===v:row[k]===v));
     if(idx===-1)return {data:[],error:null};
     const previous=rows[idx];
     rows[idx]={...previous,...patch};
     writes.push({id:previous.entry_id,from:previous.meal_slot,...patch,ackLost:!!window.loseAck});
     sessionStorage.setItem('move-log',JSON.stringify(writes));
     sessionStorage.setItem('move-rows',JSON.stringify(rows));
     if(window.loseAck){window.loseAck=false;return {data:null,error:{message:'Simulated lost acknowledgement'}};}
     return {data:[rows[idx]],error:null};
    }
   };
   return q;
  };
  return query;
 };
 window.supabase.createClient=()=>sdk;
}
const sdk=reviewService({health_meal_diary:initial,health_water_diary:[],health_meal_suggestions:[]})+
 ';('+install.toString()+')('+JSON.stringify(owner)+','+JSON.stringify(slots)+');';
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
report.version=browser.version();
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId,serviceWorkers:'block'});
const prefix=new URL(base).pathname,assets=new Map();
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()==='GET'&&url.href.startsWith(base)){
  const name=url.pathname.slice(prefix.length)||'index.html',file=path.resolve(root,name);
  if(name==='release/supabase.js')return route.fulfill({body:sdk,contentType:'application/javascript'});
  if(file.startsWith(root+path.sep)){
   if(!live)return route.fulfill({path:file});
   try{
    if(!assets.has(url.href)){
     const response=await route.fetch({maxRedirects:0,maxRetries:2,timeout:20000});
     const bytes=await response.body(),digest=hash(bytes);
     report.assets[name]={status:response.status(),url:url.href,sha256:digest};
     assert.equal(response.status(),200,name);
     assert.equal(digest,hash(await readFile(file)),name);
     assets.set(url.href,{body:bytes,contentType:response.headers()['content-type']});
    }
    return route.fulfill(assets.get(url.href));
   }catch(e){report.errors.push(e.message);}
  }
 }
 report.blocked.push(req.method()+' '+url.pathname);return route.abort();
});
const page=await context.newPage();
page.setDefaultTimeout(10000);
page.on('pageerror',e=>report.errors.push(e.message));
await page.clock.setFixedTime(new Date(now));
const editor=page.locator('dialog.mealEdit'),control=k=>editor.locator('[data-edit-'+k+']');
const pick=slot=>editor.locator('[data-edit-pick="'+slot+'"]');
const calendar=page.locator('[data-diary-date]').first();
const journal=day=>page.locator('[data-meal-diary][data-journal-date="'+day+'"]').first();
const section=(date,slot)=>journal(date).locator('[data-meal-block="'+slot+'"]');
const edit=(row,i,slot)=>section(row.entry_date,slot).locator('[data-meal-edit="'+row.entry_id+'"][data-item="'+i+'"]');
const undo=date=>journal(date).locator('[data-meal-restore]');
const state=()=>page.evaluate(()=>({rows:window.__reviewDb.health_meal_diary,moves:window.moves,
 denied:window.__reviewDenied,writes:window.__reviewWrites,taps:window.taps}));
const settle=async()=>page.evaluate(async()=>{
 await document.fonts.ready;
 for(let i=0;i<3;i++)await new Promise(done=>requestAnimationFrame(done));
});
async function snap(name,loc){
 if(!capture)return;
 if(loc)await loc.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
 await settle();
 const file=name+'.png',bytes=await page.screenshot({path:path.join(capture,file),scale:'css',animations:'disabled'});
 assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[width,height]);
 report.screens.push({file,sha256:hash(bytes)});
}
const expected=structuredClone(initial);
const inSlot=(row,i)=>row.item_slots?.[i]??row.meal_slot;
function summary(rows,date){
 const totals=Object.fromEntries(metrics.map(k=>[k,0]));
 const bySlot=Object.fromEntries(slots.map(s=>[s,{kcal:0,items:[]}]));
 for(const row of rows.filter(r=>r.entry_date===date))row.items.forEach((item,i)=>{
  for(const k of metrics)totals[k]+=item[k];
  const bucket=bySlot[inSlot(row,i)];
  bucket.kcal+=item.kcal;bucket.items.push(item.food);
 });
 return {totals,bySlot};
}
function after(row,i,to){
 const next=structuredClone(expected),target=next.find(e=>e.entry_id===row.entry_id);
 if(row.items.length===1)target.meal_slot=to;
 else{
  const overrides=target.item_slots||{};
  if(to===row.meal_slot)delete overrides[i];else overrides[i]=to;
  target.item_slots=Object.keys(overrides).length?overrides:null;
 }
 return next;
}
let count=0;
async function verify(date,stage){
 const {totals,bySlot}=summary(expected,date);
 await journal(date).locator('[data-meal-edit]:enabled').first().waitFor();
 await settle();
 const {rows,moves,writes,denied}=await state();
 assert.equal(moves.length,count,stage);assert.deepEqual(rows,expected,'only the target slot may change');
 assert.deepEqual(writes,[]);assert.deepEqual(denied,[]);
 assert.deepEqual(totals,summary(initial,date).totals,'kcal and macros invariant');
 const view=journal(date);
 const observed=await view.evaluate(el=>({
  kcal:Number((el.matches('[data-meal-kcal]')?el:el.querySelector('[data-meal-kcal]')).dataset.mealKcal),
  macros:[...el.querySelectorAll('.mbMacros strong')].slice(0,3).map(n=>n.textContent),
  slots:Object.fromEntries([...el.querySelectorAll('[data-meal-block]')].map(block=>[block.dataset.mealBlock,{
   kcal:Number(block.querySelector('[data-subtotal]')?.dataset.subtotal??0),
   items:[...block.querySelectorAll('.mealFood summary b')].map(n=>n.innerText).sort()}]))
 }));
 assert.equal(observed.kcal,totals.kcal);
 assert.deepEqual(observed.macros,metrics.slice(1).map(k=>totals[k]+' g'));
 for(const slot of slots)bySlot[slot].items.sort();
 assert.deepEqual(observed.slots,bySlot,stage);
 for(const r of rows.filter(r=>r.entry_date===date))for(const [i,item] of r.items.entries()){
  const button=edit(r,i,inSlot(r,i));
  assert.equal(await button.count(),1,item.food);
  assert.equal(await button.getAttribute('aria-label'),'Editar '+item.food);
 }
 report.checks.push({stage,date,totals,bySlot,transactions:moves.length});
}
async function prepare(row,i,to,tag){
 const date=row.entry_date,from=inSlot(expected.find(r=>r.entry_id===row.entry_id),i);
 const button=edit(row,i,from);
 await button.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
 await page.evaluate(()=>window.taps=[]);
 await button.tap();await editor.waitFor();
 assert.equal(await editor.locator('[data-meal-date]').inputValue(),date);
 assert.equal(await editor.locator('[data-meal-time]').inputValue(),row.items[0].mealRecordedAt.slice(11,16));
 assert.equal(await control('amount').inputValue(),String(row.items[i].grams));
 assert.ok(await control('save').isDisabled());
 const options=await editor.locator('[data-edit-pick]').evaluateAll(all=>all.map(b=>{
  const r=b.getBoundingClientRect();return {slot:b.dataset.editPick,selected:b.getAttribute('aria-pressed')==='true',
   visible:r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&r.height>=44&&r.width>=44};
 }));
 assert.deepEqual(options.map(o=>o.slot).sort(),[...slots].sort());
 assert.deepEqual(options.filter(o=>o.selected).map(o=>o.slot),[from]);
 assert.ok(options.every(o=>o.visible),JSON.stringify(options));
 if(tag)await snap(tag+'-editor');
 await pick(to).tap();
 assert.equal(await pick(to).getAttribute('aria-pressed'),'true');
 assert.equal(await pick(from).getAttribute('aria-pressed'),'false');
 const {totals,bySlot}=summary(after(row,i,to),date);
 for(const [scope,amount]of Object.entries({day:totals.kcal,meal:bySlot[to].kcal,item:row.items[i].kcal})){
  assert.equal(Number(await control(scope+'-kcal').getAttribute('data-edit-'+scope+'-kcal')),amount,scope);
 }
 assert.equal((await state()).moves.length,count,'preview must not write');
 assert.ok(await control('save').isEnabled());
 if(tag)await snap(tag+'-preview');
 return from;
}
async function move(row,i,to,tag,lose=false){
 const from=await prepare(row,i,to,tag);
 if(lose)await page.evaluate(()=>window.loseAck=true);
 await control('save').tap();
 await editor.waitFor({state:'detached'});
 const date=row.entry_date;
 await undo(date).waitFor();
 assert.ok((await journal(date).locator('.mealReceipt').innerText()).includes('Movido para '+names[to]));
 assert.deepEqual((await state()).taps,['data-meal-edit','data-edit-pick','data-edit-save']);
 expected.splice(0,expected.length,...after(row,i,to));count++;
 const stage=from+'-to-'+to;
 await verify(date,stage);
 report.moves.push({from,to,date,index:i,id:row.entry_id,taps:3,ackLost:lose});
 await snap(tag?tag+'-saved':'route-'+stage,journal(date));
}
async function reload(date){
 await page.reload({timeout:60000});await calendar.waitFor();
 if(await calendar.inputValue()!==date)await calendar.fill(date);
 await verify(date,'reload');
}
async function proof(row,i,slot,tag){
 const loc=edit(row,i,slot).locator('..').locator('details');
 if(!await loc.evaluate(e=>e.open))await loc.locator('summary').tap();
 const text=await loc.innerText();
 assert.ok(text.includes(row.items[0].mealRecordedAt.slice(11,16)));
 assert.ok(text.includes('Registro com foto'));
 assert.ok(text.includes(row.items[i].grams+' g'));
 await snap(tag,loc);
}
try{
 const response=await page.goto(base+'#hoje',{timeout:60000});assert.equal(response.status(),200);
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await verify(today,'before');await snap('01-current',journal(today));
 await prepare(single,0,'dinner');await control('close').tap();
 await editor.waitFor({state:'detached'});await verify(today,'cancel');await snap('02-cancelled',journal(today));
 // A closed walk through all twelve directed edges of the four-slot graph.
 const sequence=['lunch','breakfast','dinner','lunch','dinner','breakfast',
  'snack','breakfast','lunch','snack','dinner','snack'];
 for(const [k,to] of sequence.entries()){
  await move(single,0,to,k===0?'03-snack-to-lunch':undefined);
  if(!k){await reload(today);await proof(single,0,to,'04-reloaded');}
 }
 assert.equal(new Set(report.moves.map(m=>m.from+'-'+m.to)).size,12);
 assert.deepEqual(expected,initial);
 await move(single,0,'dinner','05-lost-ack',true);
 assert.ok((await state()).moves.at(-1).ackLost);
 await undo(today).tap();count++;expected.splice(0,expected.length,...structuredClone(initial));
 await verify(today,'restored');await reload(today);await snap('06-undo',journal(today));
 await page.locator('[data-diary-step="-1"]').tap();
 await verify(prior,'prior');await snap('07-historical',journal(prior));
 await move(group,1,'lunch','08-one-of-three');
 await reload(prior);await proof(group,1,'lunch','09-historical-reloaded');
 await move(group,1,'breakfast','10-reassign');
 await undo(prior).tap();count++;expected.splice(0,expected.length,...after(group,1,'lunch'));
 await verify(prior,'restore-item');await move(group,1,'dinner','11-return');
 await reload(prior);assert.deepEqual(expected,initial);
 await snap('12-original-dinner',journal(prior));
 if(live)for(const file of ['index.html','src/core.js','release/health.js','release/week.js','release/health.css']){
  assert.equal(report.assets[file]?.status,200,file);
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.blocked,[]);
 report.passed=true;report.syntheticUpdates=count;report.realWrites=0;report.finalRowsIdentical=true;
 console.log(engine.name(),build,'12 directions, undo, lost acknowledgement, historical multi-item proof,',count,'updates, zero real writes.');
}catch(e){
 console.error(report.errors,report.blocked,await editor.allInnerTexts().catch(()=>[]));
 await snap('failure').catch(()=>{});throw e;
}finally{
 if(capture)await writeFile(path.join(capture,'test.json'),JSON.stringify(report,null,2));
 await browser.close();
}
