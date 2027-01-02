// Run against a local Pages build, or pass --published for the public assets.
// A fresh browser gets synthetic data and camera frames. No network writes.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {chromium,webkit,devices} from 'playwright';
import {reviewService} from '../synthetic-review-service.mjs';

const live=process.argv.includes('--published');
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17549/v2/';
const root=path.resolve(process.env.LTS_MEAL_BUILD||fileURLToPath(new URL('../',import.meta.url)));
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const width=390,height=844;
const dir=process.env.LTS_TEST_CAPTURE;
const build=(await readFile(path.join(root,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const log={build,base,engine:engine.name(),width,height,assets:{},blocked:[],errors:[]};
if(dir)await mkdir(dir,{recursive:true});

function isolatedVision(){
 const client=window.supabase.createClient(),other=client.functions.invoke;
 window.analysisCalls=[];
 client.functions.invoke=async(name,args)=>{
  if(name!=='health-meal-vision')return other(name,args);
  const {action,consent,image}=args.body;
  window.analysisCalls.push(action);
  if(action==='status')return {data:{provider:'groq-free',configured:true,invalidKey:false,secretName:'LTS_MEAL_GROQ_FREE_'+'1'.repeat(32)}};
  if(action!=='analyze'||!consent||!image.startsWith('data:image/jpeg;'))throw Error('unexpected analysis');
  return {data:{items:[{food:'Ovo cozido',grams:100,unitCount:2,kcal:146,protein:13,carbs:1,fat:10,fiber:0,confidence:'alta'}]}};
 };
 window.supabase.createClient=()=>client;
}
function media(){
 window.tracks=[];
 const canvas=document.createElement('canvas');
 canvas.width=800;canvas.height=600;
 const ctx=canvas.getContext('2d');
 function draw(){
  ctx.fillStyle='#e2f4ef';ctx.fillRect(0,0,800,600);
  ctx.fillStyle='#036050';ctx.textAlign='center';ctx.font='bold 48px system-ui';
  ctx.fillText('Imagem de teste',400,310);
 }
 draw();
 window.sample=canvas.toDataURL().split(',')[1];
 Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{async getUserMedia(opts){
  if(opts.audio!==false||opts.video?.facingMode?.ideal!=='environment')throw Error('incorrect camera');
  if(window.deny||!canvas.captureStream)throw new DOMException('Denied','NotAllowedError');
  const stream=canvas.captureStream(12);
  window.tracks.push(...stream.getTracks());
  const id=setInterval(()=>stream.active?draw():clearInterval(id),80);
  return stream;
 }}});
}
const today='2027-01-02', yesterday='2027-01-01', clock='2027-01-02T08:20:00-03:00';
const yopro='7891025122067', unknown='7899999999999', personal='7899998726534', incomplete='4006381333931';
const milk={food:'Iogurte integral de manga · Aurora',unitOnly:true,grams:null,unitCount:200,unitLabel:'ml',kcal:120,protein:8,carbs:17,fat:2};
const fixture=(date,time,slot,item)=>({user_id:'synthetic-review-user',entry_id:'synthetic-'+date,entry_date:date,
 kind:'meal',meal_slot:slot,created_at:date+'T'+time+':00-03:00',items:[item]});
const journal=[
 fixture(today,'08:15','breakfast',{food:'YoPro iogurte proteico morango 15g',unitOnly:true,grams:null,unitCount:200,
  unitLabel:'ml',kcal:120,protein:12,carbs:13.6,fat:2.4}),
 fixture(yesterday,'19:30','dinner',{food:'Arroz branco cozido',grams:100,kcal:128,protein:2.5,carbs:28,fat:0.2})];
const sdk=reviewService({health_meal_diary:journal})+';('+isolatedVision.toString()+')();';
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
Object.assign(log,{browser:browser.version(),clock,zone:'America/Sao_Paulo',cases:[],mocks:[],screens:[],
 isolation:'Synthetic journal, camera and Open Food Facts responses. No account credentials or remote writes.'});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const assets=new Map(),baseURL=new URL(base);
async function asset(route,url){
 const key=url.pathname.slice(baseURL.pathname.length)||'index.html';
 const file=path.resolve(root,key);
 assert.ok(file.startsWith(root+path.sep));
 if(!live)return route.fulfill({path:file});
 if(!assets.has(url.href)){
  const response=await route.fetch({maxRedirects:0,maxRetries:2,timeout:20000});
  const bytes=await response.body(),digest=hash(bytes);
  log.assets[key]={status:response.status(),url:url.href,sha256:digest,bytes:bytes.length};
  assert.equal(response.status(),200,key);
  assert.equal(digest,hash(await readFile(file)),'Published asset differs from Pages build: '+key);
  assets.set(url.href,{body:bytes,contentType:response.headers()['content-type']});
 }
 return route.fulfill(assets.get(url.href));
}
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 try{
  if(req.method()==='GET'){
   if(url.protocol==='blob:'&&url.origin===baseURL.origin)return route.continue();
   if(url.origin==='https://world.openfoodfacts.org'){
    const code=url.pathname.match(/^\/api\/v2\/product\/(\d+)\.json$/)?.[1];
    const headers={'access-control-allow-origin':'*'};
    assert.ok([unknown,personal,incomplete].includes(code),'Unexpected lookup '+code);
    for(const name of ['cookie','referer','authorization'])assert.ok(!req.headers()[name]);
    log.mocks.push(code);
    if(code===unknown)return route.fulfill({headers,status:404,json:{status:0,code}});
    return route.fulfill({headers,json:{status:1,code,product:{code,quantity:'200 ml',serving_size:'200 ml',
     brands:code===personal?'Aurora':'Fictícia',product_name_pt:code===personal?'Iogurte integral de manga':'Bebida de cacau',
     nutriments:{'energy-kcal_100g':60}}}});
   }
   if(url.pathname.endsWith('/supabase.js')&&(url.href.startsWith(base)||url.origin==='https://cdn.jsdelivr.net'))
    return route.fulfill({body:sdk,contentType:'application/javascript'});
   if(url.href.startsWith(base))return await asset(route,url);
  }
 }catch(error){log.errors.push(error.message);console.error(error.message);}
 log.blocked.push(req.method()+' '+url.pathname);
 return route.abort();
});
const page=await context.newPage();
page.setDefaultTimeout(8000);
page.on('pageerror',e=>log.errors.push(e.message));
const dialog=page.locator('dialog.ltsMealPilot'),inline=page.locator('.ltsNutritionProduct .mealFast');
const query=dialog.locator('[data-food-query]'),rows=dialog.locator('[data-items] section');
const status=dialog.locator('[data-barcode-status]'),calendar=page.locator('[data-diary-date]');
const center=loc=>loc.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
let current;
async function shot(step){
 if(!dir)return;
 const file=current.id+'-'+step+'.png';
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
 const bytes=await page.screenshot({path:path.join(dir,file),scale:'css',animations:'disabled'});
 assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[width,height]);
 log.screens.push({file,sha256:hash(bytes)});
}
const stopped=async()=>assert.ok(await page.evaluate(()=>tracks.every(t=>t.readyState==='ended')));
async function intact(){
 const db=await page.evaluate(()=>({writes:window.__reviewWrites,denied:window.__reviewDenied,rows:window.__reviewDb.health_meal_diary}));
 assert.deepEqual(db,{writes:[],denied:[],rows:journal});
 current.writes=db.writes.length;
}
async function go(hash){
 await page.goto('about:blank');
 const response=await page.goto(base+'#'+hash,{timeout:60000});
 assert.equal(response.status(),200);
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
}
async function state(){
 return dialog.evaluate(el=>{
  const value=sel=>el.querySelector(sel).value;
  return {date:value('[data-meal-date]'),time:value('[data-meal-time]'),
   slot:el.querySelector('[data-slot-pick][aria-pressed=true]').dataset.slotPick,
   query:value('[data-food-query]'),items:[...el.querySelectorAll('[data-items] section')].map(row=>
    Object.fromEntries(['food','grams','unitCount','kcal','protein','carbs','fat'].map(key=>[key,row.querySelector('[name='+key+']').value])))};
 });
}
const prefix=async expected=>{
 const result=await state();
 assert.deepEqual({...result,items:result.items.slice(0,expected.items.length)},expected);
 return result;
};
function nutrition(item){
 return ['unitCount','kcal','protein','carbs','fat'].map(k=>Number(item[k].replace(',','.')));
}
async function assertProduct(expected,name,values){
 const row=rows.nth(expected.items.length);
 await row.waitFor();
 const result=await prefix(expected);
 assert.equal(result.items.length,expected.items.length+1);
 const item=result.items.at(-1);
 assert.match(item.food,name);
 assert.equal(item.grams,'');
 assert.deepEqual(nutrition(item),values);
 assert.equal(await row.locator('[name=grams]').isVisible(),false);
 assert.equal(await row.locator('[name=unitCount]').isEditable(),true);
 assert.match(await row.innerText(),/ml/i);
 if(!await row.locator('[data-macros]').isVisible())await row.locator('[data-more]').tap();
 await row.locator('[name=fat]').waitFor();
 await row.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
 await page.waitForTimeout(180); // Let the tap highlight fade before capturing the fields.
 await stopped();
 return result;
}
async function scanner(button){
 await button.tap();
 await status.filter({hasText:/Centralize|sem permissão/}).waitFor();
 await dialog.locator('[data-barcode-input]').waitFor();
 assert.equal(await dialog.getAttribute('aria-label'),'Código de barras');
}
async function enter(code){
 await dialog.locator('[data-barcode-input]').fill(code);
 await dialog.locator('[data-barcode-search]').tap();
}
// The two controls are rendered by snapMealButton (week-view.js) and
// quickMarkup (meal-fast.js). Exercise each host and the post-photo editor.
const entries=[
 ['hoje','hoje','Hoje'],['diario','hoje','Diário'],['nutricao','nutricao','Nutrição'],
 ['buscar','buscar-alimento','Buscar alimento'],['registrar','hoje','Registrar refeição'],
 ['opcoes','nutricao','Mais opções'],['foto','hoje','Conferir refeição após foto']
];
async function prepare(id,hash){
 await go(hash);
 if(hash==='hoje'){
  await calendar.waitFor();
  assert.equal(await calendar.inputValue(),today);
  if(['diario','registrar'].includes(id)){
   await page.locator('[data-diary-step="-1"]').tap();
   await page.locator('[data-diary-view="'+yesterday+'"]').waitFor();
   assert.equal(await calendar.inputValue(),yesterday);
  }
 }
 if(id==='hoje'||id==='diario')return page.locator('.dayHeading [data-scan-meal]:enabled');
 if(hash==='nutricao')await inline.locator('[data-fast-search]:enabled').waitFor();
 if(id==='nutricao'){
  await inline.locator('[data-fast-slot]').selectOption('dinner');
  await inline.locator('[data-fast-search]').fill('banana');
  return inline.locator('[data-scan-meal]');
 }
 if(id==='opcoes')await page.locator('[data-meal-capture]').tap();
 if(id==='registrar')await page.locator('[data-meal-add=snack]').tap();
 if(id==='foto'){
  await page.locator('.dayHeading [data-snap-meal]:enabled').tap();
  if(await page.evaluate(()=>!!HTMLCanvasElement.prototype.captureStream))await dialog.locator('[data-snap-shutter]:enabled').tap();
  else await dialog.locator('[data-snap-native]').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from(await page.evaluate(()=>sample),'base64')});
  await dialog.locator('[data-snap-edit]').first().tap();
 }
 await query.waitFor();
 await dialog.locator('[data-meal-date]').fill(yesterday);
 await dialog.locator('[data-meal-time]').fill('16:37');
 await dialog.locator('[data-slot-pick=snack]').tap();
 if(id!=='buscar'){
  if(id!=='foto'){
   await query.fill('arroz');
   await dialog.locator('[data-food-pick]').first().tap();
  }
  await rows.first().locator('[name=grams]').fill('145');
 }
 await query.fill('feijao');
 await dialog.locator('[data-food-pick]').first().waitFor();
 return dialog.locator('[data-code-toggle]');
}
async function surface(id,direct){
 if(!direct)return state();
 assert.equal(await dialog.count(),0);
 if(id==='nutricao')return {slot:await inline.locator('[data-fast-slot]').inputValue(),query:await inline.locator('[data-fast-search]').inputValue()};
 return {date:await calendar.inputValue()};
}
async function exercise([id,hash,title]){
 current={id,hash,title};log.cases.push(current);console.log('Testing',id);
 const direct=['hoje','diario','nutricao'].includes(id);
 const button=await prepare(id,hash);
 await button.waitFor();
 assert.equal(await button.count(),1);
 current.before=await surface(id,direct);
 if(!direct){
  assert.deepEqual([current.before.date,current.before.time,current.before.query,current.before.slot],[yesterday,'16:37','feijao','snack']);
  assert.equal(current.before.items.length,id==='buscar'?0:1);
  if(id!=='buscar')assert.equal(current.before.items[0].grams,'145');
 }
 await center(button);await shot('01-origem');
 if(current.before.items?.length){await center(rows.first());await shot('01-porcao');await center(button);}
 await scanner(button);
 const expected=await state();
 current.opened=expected;
 if(direct)assert.deepEqual(expected,{date:id==='diario'?yesterday:today,time:id==='diario'?'':'08:20',
  slot:id==='nutricao'?'dinner':'snack',query:id==='nutricao'?'banana':'',items:[]});
 else assert.deepEqual(expected,current.before);
 await shot('02-leitor');
 await dialog.locator('[data-barcode-close]').tap();
 await stopped();
 current.cancelled=await surface(id,direct);
 assert.deepEqual(current.cancelled,current.before);
 await center(button);await shot('03-cancelado');
 if(current.before.items?.length){await center(rows.first());await shot('03-porcao');await center(button);}
 await scanner(button);
 await enter(unknown);
 await status.filter({hasText:'Código não encontrado nesta base.'}).waitFor();
 assert.equal(await dialog.locator('[data-barcode-manual]').innerText(),'Buscar por nome');
 current.missing=await status.innerText();
 await shot('04-ausente');
 await dialog.locator('[data-barcode-manual]').tap();
 await query.waitFor();await stopped();
 current.returned=await state();
 assert.deepEqual(current.returned,expected);
 await shot('05-retorno');
 if(current.returned.items.length){await center(rows.first());await shot('05-porcao');}
 if(direct)await dialog.locator('[data-close]').tap();
 await center(button);await scanner(button);
 await dialog.locator('[data-barcode-input]').fill(yopro);
 await shot('06-ean');
 await dialog.locator('[data-barcode-search]').tap();
 await rows.nth(expected.items.length).waitFor();
 if(direct)await shot('07-contexto');
 current.found=await assertProduct(expected,/yopro.*morango/i,[250,150,15,17,3]);
 assert.match(await rows.last().locator('[data-confidence]').innerText(),/7891025122067/);
 await shot('07-yopro');
 await rows.last().locator('[name=unitCount]').fill('300');
 current.edited=await assertProduct(expected,/yopro.*morango/i,[300,180,18,20.4,3.6]);
 await shot('08-ajuste');
 await intact();await dialog.locator('[data-close]').tap();
 if(direct)assert.deepEqual(await surface(id,true),current.before);
 current.ok=true;
}
try{
 await page.clock.setFixedTime(new Date(clock));
 await page.addInitScript(media);
 await page.addInitScript(milk=>{
  const key='lts-health-foods-v1:synthetic-review-user';
  if(location.protocol.startsWith('http')&&!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify([milk]));
 },milk);
 for(const entry of entries)await exercise(entry);
 await fallbacks();
 assert.deepEqual(log.mocks,[...entries.map(()=>unknown),personal,incomplete]);
 if(live)for(const asset of ['index.html','release/health.js','release/health.css','release/week.js','src/core.js'])
  assert.equal(log.assets[asset]?.status,200,asset);
 assert.deepEqual(log.errors,[]);assert.deepEqual(log.blocked,[]);
 log.ok=true;
 console.log(build,log.engine,log.browser,log.cases.length,'cases passed,',log.screens.length,'captures');
}catch(error){
 log.ok=false;log.failure=error.message;
 console.error(error.message,JSON.stringify(current));
 console.error((await page.locator('body').innerText().catch(()=>'' )).slice(-1200));
 if(current)await shot('error').catch(()=>{});
 throw error;
}finally{
 if(dir)await writeFile(path.join(dir,'test.json'),JSON.stringify(log,null,2));
 await browser.close();
}

async function fallbacks(){
 current={id:'fallback',title:'Tabela incompleta'};log.cases.push(current);
 const button=await prepare('registrar','hoje');
 current.before=await state();
 await scanner(button);await enter(personal);
 await status.filter({hasText:'Tabela nutricional incompleta.'}).waitFor();
 assert.deepEqual(await state(),current.before);
 const suggestion=dialog.locator('[data-barcode-match]');
 assert.equal(await suggestion.count(),1);
 assert.match(await suggestion.innerText(),/manga.*200 ml.*120 kcal.*Meus alimentos/i);
 await shot('01-pessoal');
 await suggestion.tap();
 current.matched=await assertProduct(current.before,/manga/i,[200,120,8,17,2]);
 await shot('02-conferido');
 await scanner(button);await enter(incomplete);
 await status.filter({hasText:'Tabela nutricional incompleta.'}).waitFor();
 assert.deepEqual(await state(),current.matched);
 assert.equal(await suggestion.count(),0);
 await shot('03-incompleto');
 const create=dialog.locator('[data-barcode-create]'),creator=page.locator('dialog[data-fast-create]');
 const field=key=>creator.locator('[name='+key+']');
 await create.tap();await creator.waitFor();
 assert.match(await field('food').inputValue(),/bebida de cacau/i);
 for(const key of ['kcal','protein','carbs','fat'])assert.equal(await field(key).inputValue(),'');
 await shot('04-rotulo');
 await creator.locator('[data-dismiss]').last().tap();
 assert.deepEqual(await state(),current.matched);
 await create.tap();
 await field('unit').selectOption('ml');
 for(const [key,value] of Object.entries({amount:200,kcal:120,protein:6,carbs:15,fat:4}))await field(key).fill(String(value));
 await shot('05-preenchido');await creator.locator('[type=submit]').tap();
 current.created=await assertProduct(current.matched,/bebida de cacau/i,[200,120,6,15,4]);
 await shot('06-criado');
 await dialog.locator('[data-close]').tap();
 await intact();
 const next=await prepare('registrar','hoje');
 assert.deepEqual(await state(),current.before);
 await scanner(next);await enter(incomplete);
 current.reused=await assertProduct(current.before,/bebida de cacau/i,[200,120,6,15,4]);
 await shot('07-releitura');
 await intact();current.ok=true;
}
