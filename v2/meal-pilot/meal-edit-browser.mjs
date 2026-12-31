// Item editor regression, 390 × 844. No live credentials, network or diary.
// LTS_TEST_CAPTURE=/tmp/meal LTS_MEAL_BROWSER=webkit node v2/meal-pilot/meal-edit-browser.mjs
import {chromium,webkit} from 'playwright';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import {reviewService} from '../synthetic-review-service.mjs';
import {mealDays} from '../src/native-meal-model.js';

const root=path.resolve(process.env.LTS_MEAL_BUILD||fileURLToPath(new URL('../',import.meta.url)));
const base='http://127.0.0.1:17539/v2/';
const timezoneId='America/Sao_Paulo';
const today=new Intl.DateTimeFormat('en-CA',{timeZone:timezoneId,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const owner='synthetic-review-user';
const entries=[
 {user_id:owner,entry_date:today,kind:'meal',entry_id:'00000000-0000-4000-8000-000000000001',
  meal_slot:'lunch',created_at:today+'T12:01:00-03:00',photo_used:false,shortcut_name:null,reverses:null,
  items:[
   {food:'Ovos Mexidos',grams:null,unitOnly:true,unitLabel:'unidade grande',unitCount:3,kcal:273,protein:18,carbs:3,fat:21,fiber:0},
   {food:'Arroz branco cozido',grams:100,kcal:128,protein:2.5,carbs:28.1,fat:0.2,fiber:1.6},
   {food:'Refrigerante',grams:null,unitOnly:true,unitLabel:'mL',unitCount:350,kcal:154,protein:0,carbs:37,fat:0}
  ]},
 {user_id:owner,entry_date:today,kind:'meal',entry_id:'00000000-0000-4000-8000-000000000002',
  meal_slot:'snack',created_at:today+'T16:35:00-03:00',photo_used:false,shortcut_name:null,reverses:null,
  items:[{food:'Banana prata',grams:100,unitCount:1,unitLabel:'unidade média',kcal:98,protein:1.3,carbs:26,fat:0.1,fiber:2}]}
];
function diaryFixture(owner,today){
 const sdk=window.supabase.createClient(),from=sdk.from;
 const db=window.__reviewDb;
 const rows=db.health_meal_diary=JSON.parse(sessionStorage.getItem('meal-editor-rows')||'null')||db.health_meal_diary;
 window.taps=[];
 document.addEventListener('click',e=>{
   if(e.isTrusted){
    const b=e.target.closest('button');
    window.taps.push(b?.getAttributeNames().find(k=>k.startsWith('data-'))||e.target.tagName);
   }
 },true);
 sdk.from=table=>{
  const query=from(table);
  if(table!=='health_meal_diary')return query;
  query.insert=ops=>({abortSignal:async signal=>{
    if(!Array.isArray(ops)||!ops.length||ops.length>2||signal.aborted)throw Error('Expected one bounded atomic insert');
    const ids=new Set(rows.map(row=>row.entry_id));
    for(const op of ops){
      if(!op.entry_id||ids.has(op.entry_id)||op.entry_date!==today||op.user_id!==owner||!['meal','undo'].includes(op.kind))
       throw Error('Bad diary operation');
      ids.add(op.entry_id);
      if(op.kind==='meal'&&(!op.items.length||op.items.length>40))throw Error('Empty meal');
      if(op.kind==='undo'&&(op.items.length||!rows.some(r=>r.kind==='meal'&&r.entry_id===op.reverses)||
        rows.some(r=>r.reverses===op.reverses)))throw Error('Duplicate or invalid reversal');
    }
    if(window.rejectNext){
      window.rejectNext=false;
      window.rejectedPayload=ops;
      return {error:{message:'Synthetic failure'}};
    }
    if(window.rejectedPayload){
      if(JSON.stringify(window.rejectedPayload)!==JSON.stringify(ops))throw Error('Changed retry payload');
      window.rejectedPayload=null;
    }
    window.__reviewWrites.push(ops);
    rows.push(...ops.map(op=>({...op,created_at:new Date().toISOString()})));
    sessionStorage.setItem('meal-editor-rows',JSON.stringify(rows));
    return {error:null};
  }});
  return query;
 };
 window.supabase.createClient=()=>sdk;
}
const sdk=reviewService({health_meal_diary:entries,health_meal_suggestions:[{user_id:owner,payload:{foods:[],combos:[]}}]})+
 ';('+diaryFixture.toString()+')('+JSON.stringify(owner)+','+JSON.stringify(today)+');';
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined});
const dir=process.env.LTS_TEST_CAPTURE;
const errors=[];
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,timezoneId,serviceWorkers:'block'});
await context.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url());
 if(req.method()!=='GET'){errors.push('Network write blocked');return route.abort();}
 if(u.pathname.endsWith('/supabase.js'))return route.fulfill({body:sdk,contentType:'application/javascript'});
 if(!u.href.startsWith(base))return route.abort();
 const file=path.resolve(root,u.pathname.slice(4)||'index.html');
 if(!file.startsWith(root+path.sep)||!await readFile(file).then(()=>true,()=>false))return route.abort();
 return route.fulfill({path:file});
});
const page=await context.newPage();
page.setDefaultTimeout(8000);
page.on('pageerror',e=>errors.push(e.message));
const capture=async name=>{
 if(dir)await page.screenshot({path:path.join(dir,name+'-390.png'),scale:'css'});
};
const snap=()=>page.evaluate(()=>({rows:window.__reviewDb.health_meal_diary,writes:window.__reviewWrites,denied:window.__reviewDenied,taps:window.taps}));
const dialog=page.locator('dialog.mealEdit');
const control=name=>dialog.locator('[data-edit-'+name+']');
const edit=(index,slot='lunch')=>page.locator('[data-meal-block='+slot+'] [data-meal-edit][data-item="'+index+'"]');
const restore=page.locator('[data-meal-restore]:visible').first();
const settle=()=>page.evaluate(async()=>{
 for(let i=0;i<5;i++)await new Promise(done=>requestAnimationFrame(done));
});
const center=async locator=>{
 await locator.waitFor();
 await locator.evaluate(e=>e.scrollIntoView({behavior:'instant',block:'center'}));
 await settle();
};
async function total(day,lunch){
 await page.waitForFunction(([d,l])=>
  Number(document.querySelector('[data-meal-kcal]')?.dataset.mealKcal)===d&&
  Number(document.querySelector('[data-meal-block=lunch] [data-subtotal]')?.dataset.subtotal)===l,[day,lunch]);
 await settle();
 const event=await snap();
 assert.deepEqual(event.rows.slice(0,2),entries,'original entries stay immutable');
 const model=mealDays(event.rows).get(today);
 assert.equal(model.totals.kcal,day);
 if(page.url().endsWith('#hoje'))assert.equal(await page.locator('[data-kcal=intake] strong').first().innerText(),String(day));
 assert.deepEqual(event.denied,[]);assert.deepEqual(errors,[]);
 return model;
}
const resetTaps=()=>page.evaluate(()=>window.taps=[]);
async function counted(name,n){
 const {taps}=await snap();
 assert.equal(taps.length,n,name+' '+JSON.stringify(taps));
 console.log(name,n,'tap(s)',taps.join(' → '));
}
async function list(route){
 await page.goto(base+'#'+route);await total(653,555);
 await center(page.locator('[data-meal-diary]').first());
 assert.equal(await page.locator('[data-meal-edit]:visible').count(),4,'all four edit actions without expanding');
 assert.ok(await page.locator('[data-meal-diary]').first().evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 assert.match(await edit(0).innerText(),/editar/i);
 await capture(route+'-editar');
}
let before;
async function open(index,slot='lunch'){
 const button=edit(index,slot);
 await center(button);
 before=(await snap()).writes.length;
 await resetTaps();
 await button.tap();await dialog.waitFor();
 assert.ok(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'editor width');
 await counted('Open '+slot+' #'+index,1);
}
async function preview(item,lunch,day){
 for(const [name,value] of [['item',item],['meal',lunch],['day',day]]){
  const attr='data-edit-'+name+'-kcal';
  const el=dialog.locator('['+attr+']');
  await el.waitFor();
  assert.equal(Number(await el.getAttribute(attr)),value,attr);
 }
 assert.equal((await snap()).writes.length,before,'no write at preview');
}
async function apply(action,name,taps,day,lunch){
 await control(action).tap();await dialog.waitFor({state:'detached'});
 const model=await total(day,lunch);
 await counted(name,taps);
 const {writes}=await snap();
 assert.equal(writes.length,before+1,'a single transaction');
 assert.equal(writes.at(-1).filter(x=>x.kind==='undo').length,1);
 await restore.waitFor();
 await center(page.locator('[data-meal-diary]').first());await capture(name);
 console.log(name,'confirmed',JSON.stringify(model.totals));
 return model.meals.find(m=>m.slot==='lunch').items;
}
async function revert(){
 const n=(await snap()).writes.length;
 await resetTaps();await restore.tap();
 const day=await total(653,555);await counted('Restore',1);
 assert.equal((await snap()).writes.length,n+1);
 assert.deepEqual(day.totals,mealDays(entries).get(today).totals);
 for(const slot of ['lunch','snack']){
  const items=m=>m.meals.find(row=>row.slot===slot).items;
  assert.deepEqual(items(day),items(mealDays(entries).get(today)));
 }
}
try{
 if(dir)await mkdir(dir,{recursive:true});
 await list('hoje');await open(0);await preview(273,555,653);await capture('unidades-antes');
 await control('plus').tap();await preview(364,646,744);
 assert.deepEqual(await dialog.locator('.editMacros b').allTextContents(),['24 g','4 g','28 g']);
 assert.equal(await control('meal-macros').innerText(),'Prot. 26,5 g · Carb. 69,1 g · Gord. 28,2 g');
 assert.equal(await control('day-macros').innerText(),'Prot. 27,8 g · Carb. 95,1 g · Gord. 28,3 g');
 await capture('unidades-mais');
 const eggs=await apply('save','unidades-salvas',3,744,646);
 assert.deepEqual([eggs[0].unitCount,eggs[0].kcal,eggs[0].protein,eggs[0].carbs,eggs[0].fat],[4,364,24,4,28]);
 assert.deepEqual(eggs.slice(1),mealDays(entries).get(today).meals.find(m=>m.slot==='lunch').items.slice(1));
 await revert();await center(page.locator('[data-meal-diary]').first());await capture('desfeito');
 await open(0);await control('minus').tap();await preview(182,464,562);await capture('unidades-menos');
 await control('close').tap();await total(653,555);assert.equal((await snap()).writes.length,before);
 await list('nutricao');await open(1);await control('amount').tap();await control('amount').fill('150');
 await preview(192,619,717);await capture('gramas');
 const rice=await apply('save','gramas-salvas',3,717,619);
 assert.equal(rice[1].grams,150);assert.equal(rice[1].kcal,192);await revert();
 await center(page.locator('[data-meal-diary]').first());await capture('restaurado-nutricao');
 await open(2);await control('amount').tap();await control('amount').fill('200');await preview(88,489,587);await capture('volume');
 const drink=await apply('save','volume-salvo',3,587,489);
 assert.equal(drink[2].unitCount,200);assert.equal(drink[2].unitLabel,'mL');assert.equal(drink[2].grams,null);await revert();
 await open(1);await control('swap').tap();const search=dialog.locator('[data-food-query]');
 const focusTap=await search.evaluate(q=>document.activeElement===q)?0:1;
 if(focusTap)await search.tap();
 await search.fill('feijão carioca');const choice=dialog.locator('[data-food-pick]:visible').filter({hasText:/feijão carioca/i}).first();
 await choice.waitFor();await capture('trocar');await choice.tap();
 const replacement=Number(await control('item-kcal').getAttribute('data-edit-item-kcal'));
 assert.equal(replacement,76);
 await preview(replacement,427+replacement,525+replacement);await capture('troca-previa');
 const swapped=await apply('save','troca-salva',4+focusTap,525+replacement,427+replacement);
 assert.match(swapped[1].food,/feijão carioca cozido/i);assert.equal(swapped.length,3);await revert();
 await open(0);const fewer=await apply('delete','excluido',2,380,282);
 assert.deepEqual(fewer.map(i=>i.food),['Arroz branco cozido','Refrigerante']);await revert();
 await open(0,'snack');await apply('delete','ultima-exclusao',2,555,555);
 assert.equal(await edit(0,'snack').count(),0);await revert();
 await center(page.locator('[data-meal-diary]').first());await capture('exclusao-desfeita');
 await open(0,'snack');
 await control('grams').fill('150');await preview(147,147,702);
 assert.equal(await control('amount').inputValue(),'1,5');
 await capture('unidades-com-gramas');
 await control('grams').fill('0');assert.ok(await control('save').isDisabled());
 await control('close').tap();await total(653,555);assert.equal((await snap()).writes.length,before);
 await open(0);await control('plus').tap();await preview(364,646,744);
 await page.evaluate(()=>window.rejectNext=true);
 await control('save').tap();
 await dialog.locator('[role=alert]').filter({hasText:/Tente novamente/i}).waitFor();
 await total(653,555);assert.equal((await snap()).writes.length,before);
 await control('save').tap();await dialog.waitFor({state:'detached'});
 await total(744,646);assert.equal((await snap()).writes.length,before+1);
 assert.equal(await page.evaluate(()=>window.rejectedPayload),null);
 await revert();console.log('Invalid amount blocked and rejected transaction retried with identical IDs.');
 await page.reload();await total(653,555);await list('hoje');
 console.log(engine.name(),'390x844. All edits restored after reload. Only simulated inserts. Text entry is separate from tap counts.');
}catch(err){
 console.error((await snap()).taps,errors,await dialog.allInnerTexts(),await page.locator('[data-meal-diary]').allInnerTexts());
 await capture('falha').catch(()=>{});throw err;
}finally{await browser.close();}
