// node v2/meal-pilot/meal-barcode-browser.mjs [--live]
// Real video pixels from a synthetic camera, real app, isolated in-memory diary.
// Only --live sends the allowlisted product requests to Open Food Facts.
// The incomplete label and denied camera are deterministic in both modes.
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,webkit} from 'playwright';
import {reviewService} from '../synthetic-review-service.mjs';

const live=process.argv.includes('--live'),dir=process.env.LTS_TEST_CAPTURE;
const base='http://127.0.0.1:17536/v2/',root=process.env.LTS_BARCODE_BUILD||fileURLToPath(new URL('../',import.meta.url));
const drink='7894900011517',milk='7891000100103',absent='7899998726534';
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const errors=[],requests=[];
let scenario;
function isolatedDiary(){
 const client=window.supabase.createClient(),from=client.from;
 const rows=window.__reviewDb.health_meal_diary=[];
 client.from=table=>{
  const q=from(table);
  if(table==='health_meal_diary')q.upsert=(entry,options)=>{
   if(entry.user_id!=='synthetic-review-user'||entry.kind!=='meal'||!options.ignoreDuplicates)throw Error('Unexpected write');
   window.__reviewWrites.push(entry.entry_id);
   rows.push({...entry,created_at:new Date().toISOString()});
   return {abortSignal:async()=>({error:null})};
  };
  return q;
 };
 window.supabase.createClient=()=>client;
}
const sdk=reviewService({})+';('+isolatedDiary.toString()+')();';

// Render EAN-13 independently of the production decoder. All three start with 7.
function camera(){
 Object.defineProperty(window,'BarcodeDetector',{value:undefined,configurable:true});
 window.taps=[];window.streams=[];window.attempts=0;
 window.addEventListener('click',event=>{
  if(event.isTrusted){
   const b=event.target.closest('button');
   taps.push(b?.hasAttribute('data-scan-meal')?'reader':b?.type||event.target.tagName);
  }
 },true);
 Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{async getUserMedia(options){
  window.attempts++;
  if(!options.video||options.audio!==false)throw Error('Unexpected media constraints');
  if(window.denied)throw new DOMException('Denied','NotAllowedError');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  canvas.width=800;canvas.height=600;
  const l=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const invert=s=>s.replace(/[01]/g,c=>c==='0'?'1':'0');
  const g=l.map(s=>invert([...s].reverse().join(''))),r=l.map(invert);
  let bars='';
  window.pointAt=code=>{
   if(!/^7\d{12}$/.test(code))throw Error('Expected Brazilian test label');
   bars='101'+[l,g,l,g,l,g].map((p,i)=>p[code[i+1]]).join('')+'01010'+[...code.slice(7)].map(i=>r[i]).join('')+'101';
   paint();
  };
  function paint(){
   ctx.fillStyle='#fff';ctx.fillRect(0,0,800,600);
   ctx.fillStyle='#111';for(let i=0;i<bars.length;i++)if(bars[i]==='1')ctx.fillRect(115+i*6,180,6,240);
  }
  paint();
  const stream=canvas.captureStream(15);
  const timer=setInterval(()=>stream.active?paint():clearInterval(timer),65);
  streams.push(stream);
  return stream;
 }}});
}

function fixture(code){
 if(code===absent)return {status:404,body:JSON.stringify({status:0,code})};
 const product=code===drink?
  {code,product_name_pt:'Coca-Cola',quantity:'350 ml',product_quantity_unit:'ml',serving_size:'350 ml',
   nutriments:{'energy-kcal_100g':44,carbohydrates_100g:10.57,proteins_100g:0,fat_100g:0}}:
  {code,product_name_pt:'Leite condensado',serving_size:'20 g',
   nutriments:{'energy-kcal_100g':325,carbohydrates_100g:55,proteins_100g:7,fat_100g:8}};
 if(scenario==='incomplete')delete product.nutriments.fat_100g;
 return {status:200,body:JSON.stringify({status:1,product})};
}
async function intercept(route){
 const req=route.request(),url=new URL(req.url());
 try{
  assert.equal(req.method(),'GET','no uploads or writes over the network');
  if(url.origin==='https://world.openfoodfacts.org'){
   const code=url.pathname.match(/^\/api\/v2\/product\/(\d{13})\.json$/)?.[1];
   assert.ok([drink,milk,absent].includes(code),'unexpected product');
   assert.ok([...url.searchParams.keys()].every(k=>['fields','User-Agent'].includes(k)));
   assert.ok(!req.headers().referer&&!req.headers().authorization&&!req.headers().cookie);
   requests.push(code);
   let data;
   if(live&&scenario!=='incomplete'){
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),
     headers:{'User-Agent':'LTSHealth/2 (https://lthomesilveira-ui.github.io/lts-health/)'}});
    data={status:response.status,body:await response.text()};
    console.log('Open Food Facts GET',code,'HTTP',response.status);
   }else data=fixture(code);
   return route.fulfill({...data,contentType:'application/json',headers:{'access-control-allow-origin':'*'}});
  }
  if(url.pathname.endsWith('/supabase.js'))return route.fulfill({body:sdk,contentType:'application/javascript'});
  if(!url.href.startsWith(base))return route.abort();
  const file=path.resolve(root,url.pathname.slice(4)||'index.html');
  if(!file.startsWith(root)||!await readFile(file).then(()=>true,()=>false))return route.abort();
  return route.fulfill({path:file});
 }catch(error){errors.push(error.message);return route.abort();}
}

if(dir)await mkdir(dir,{recursive:true});
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined});
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
 serviceWorkers:'block',timezoneId:'America/Sao_Paulo'});
await context.route('**/*',intercept);
await context.addInitScript(camera);
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(live?18000:8000);
const reader=page.locator('[data-scan-meal]:enabled').first();
const dialog=page.locator('dialog.ltsMealPilot'),item=dialog.locator('[data-items] section');
const submit=dialog.locator('button[type=submit]'),query=dialog.locator('[data-food-query]');
const capture=async name=>{if(dir)await page.screenshot({path:path.join(dir,'barcode-'+name+'-'+page.viewportSize().width+'.png'),scale:'css'});};
const visible=async loc=>{
 await loc.waitFor();
 const result=await loc.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return r.top>=0&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1&&
   el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))?true:r.toJSON();
 });
 assert.equal(result,true,'Not fully visible: '+loc+' '+JSON.stringify(result));
};
const writes=()=>page.evaluate(()=>window.__reviewWrites.length);
async function stopped(){
 assert.equal(await page.evaluate(()=>streams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))),true);
 assert.deepEqual(await page.evaluate(()=>window.__reviewDenied),[]);
 assert.deepEqual(errors,[]);
}
async function open(route,width,mode='product'){
 scenario=mode;requests.length=0;
 await page.setViewportSize({width,height:width===390?844:568});
 await page.goto('about:blank');
 await page.goto(base+'#'+route);
 await reader.waitFor();
 await page.evaluate(deny=>window.denied=deny,mode==='denied');
 assert.match(await reader.innerText(),/c[oó]digo|barras/i);
 assert.equal(await page.evaluate(()=>scrollY),0);
 await visible(reader);await visible(page.locator('[data-snap-meal]:enabled').first());
 if(mode==='product'||mode==='missing')await capture(route+'-shortcut');
 await reader.tap();await dialog.waitFor();
 await page.waitForFunction(()=>window.attempts>0);
 assert.equal(await page.evaluate(()=>window.attempts),1);
 if(mode!=='denied'){
  await dialog.locator('video').first().waitFor();
  await page.waitForFunction(()=>document.querySelector('dialog.ltsMealPilot video')?.readyState>=2);
  assert.equal(await page.evaluate(()=>streams.length),1);
 }
 assert.deepEqual(requests,[]);
 assert.equal(await writes(),0);
}
async function scan(code){
 await page.evaluate(value=>pointAt(value),code);
}
async function success(route,width,code){
 await open(route,width);
 await scan(code);
 if(dir&&route==='hoje'&&width===390){
  await page.waitForFunction(()=>{
   const video=document.querySelector('dialog video');
   if(!video?.videoWidth)return false;
   const c=document.createElement('canvas');c.width=100;c.height=1;
   const ctx=c.getContext('2d');ctx.drawImage(video,0,295,800,10,0,0,100,1);
   return ctx.getImageData(0,0,100,1).data.some((value,i)=>i%4===0&&value<90);
  },null,{polling:'raf'});
  await capture('leitor');
 }
 await item.first().waitFor();
 await stopped();await visible(submit);
 assert.deepEqual(requests,[code]);
 assert.equal(await item.count(),1);assert.equal(await writes(),0);
 assert.deepEqual(await page.evaluate(()=>taps),['reader']);
 const food=await item.locator('[name=food]').inputValue();
 assert.match(food,code===drink?/coca[ -]?cola/i:/leite condensado/i);
 await capture(route+'-review-'+code);
 await submit.tap();await dialog.waitFor({state:'detached'});
 const rows=await page.evaluate(()=>window.__reviewDb.health_meal_diary);
 assert.deepEqual(await page.evaluate(()=>taps),['reader','submit']);
 assert.equal(rows.length,1);assert.equal(await writes(),1);assert.equal(rows[0].items.length,1);
 const saved=rows[0].items[0];
 assert.equal(saved.barcode,code);assert.equal(saved.food,food);
 if(code===drink){
  assert.equal(saved.unitOnly,true);assert.equal(saved.unitLabel,'mL');assert.equal(saved.unitCount,350);
  assert.ok(saved.grams==null,'mL must not be stored as grams');
 }else assert.equal(saved.grams,20);
 assert.deepEqual([saved.kcal,saved.carbs,saved.protein,saved.fat],code===drink?[154,37,0,0]:[65,11,1.4,1.6]);
 assert.deepEqual(requests,[code]);await stopped();
 console.log(live?'Live catalog':'Stub catalog',route,width+'px','2 taps, 1 synthetic write',JSON.stringify(saved));
}
async function fallback(mode,pattern){
 await open('nutricao',390,mode);
 const code=mode==='missing'?absent:drink;
 if(mode!=='denied')await scan(code);
 await dialog.locator('[data-barcode-status]').filter({hasText:pattern}).waitFor();
 await stopped();
 assert.deepEqual(requests,mode==='denied'?[]:[code]);
 assert.equal(await item.count(),0);assert.equal(await writes(),0);
 const manual=dialog.locator('[data-barcode-manual]');
 await visible(manual);await capture(mode);await manual.tap();
 await query.waitFor();
 assert.ok(await query.evaluate(el=>document.activeElement===el),'manual fallback focuses food search');
 if(mode==='incomplete')assert.match(await query.inputValue(),/coca/i);
 await query.fill('arroz branco');
 const first=dialog.locator('[data-food-pick]:visible').first();
 await first.waitFor();assert.match(await first.innerText(),/arroz branco/i);
 await first.tap();await item.first().waitFor();await dialog.locator('[data-close]').tap();
 await dialog.waitFor({state:'detached'});await stopped();assert.equal(await writes(),0);
 console.log(mode,'focused search, manual selection, closed without saving');
}
try{
 await success('hoje',390,drink);
 await success('nutricao',320,drink);
 await success('hoje',320,milk);
 await fallback('missing',/não (encontr|localiz|achei)|sem cadastro/i);
 await fallback('incomplete',/incomplet|faltam|sem (dados|macro)|insuficient|não (tem|informa)/i);
 await fallback('denied',/permiss|autorize|negad|bloquead/i);
 await open('nutricao',390,'edit');
 await scan(drink);await item.first().waitFor();
 await item.locator('[name=unitCount]').fill('200');
 assert.equal(await item.locator('[name=kcal]').inputValue(),'88');
 await dialog.locator('[data-bar-more]').tap();
 await query.waitFor();
 await dialog.locator('[data-close]').tap();
 await stopped();assert.equal(await writes(),0);
 console.log('Portion changed to 200 mL, 88 kcal, cancelled without saving');
 await open('hoje',390,'cancel');
 await dialog.locator('[data-barcode-close]').tap();
 await stopped();assert.deepEqual(requests,[]);assert.equal(await writes(),0);
 console.log('Cancelled live camera, tracks ended, zero requests, zero writes');
}catch(error){
 console.error(errors,requests,await dialog.locator('[data-barcode-status]').allTextContents());
 await capture('failed');throw error;
}finally{await browser.close();}
