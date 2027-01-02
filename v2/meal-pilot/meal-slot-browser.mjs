// Run on a Pages build with LTS_MEAL_BUILD and optionally --published.
// The app uses a synthetic camera and an isolated diary in both modes.
// Published mode fetches and verifies only static public assets.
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
const width=390,height=844,dir=process.env.LTS_TEST_CAPTURE;
const build=(await readFile(path.join(root,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const today='2027-01-02',yesterday='2027-01-01',clock=today+'T16:06:00-03:00';
const log={build,base,engine:engine.name(),width,height,clock,assets:{},checks:[],screens:[],blocked:[],errors:[],
 isolation:'Synthetic account, journal, camera and photo responses. No account credentials or external writes.'};
if(dir)await mkdir(dir,{recursive:true});

const item={food:'Ovo cozido',grams:100,kcal:146,protein:13,carbs:1,fat:10,fiber:0};
const sample=(meal_slot,time,entry_date=today)=>({user_id:'synthetic-review-user',entry_id:'synthetic-'+entry_date+'-'+meal_slot,
 kind:'meal',entry_date,meal_slot,created_at:entry_date+'T'+time+':00-03:00',items:[item]});
const journal=[sample('breakfast','08:20'),sample('lunch','16:00'),sample('snack','16:02'),sample('dinner','19:00',yesterday)];

function isolate(){
 const client=window.supabase.createClient(),other=client.functions.invoke,from=client.from;
 window.visionCalls=[];
 client.functions.invoke=async(name,args)=>{
  if(name!=='health-meal-vision')return other(name,args);
  const {action,consent,image}=args.body;
  window.visionCalls.push(action);
  if(action==='status')return {data:{provider:'groq-free',configured:true,invalidKey:false,secretName:'LTS_MEAL_GROQ_FREE_'+'1'.repeat(32)}};
  if(action!=='analyze'||!consent||!image.startsWith('data:image/jpeg;'))throw Error('unexpected analysis');
  return {data:{items:[{food:'Ovo cozido',grams:100,unitCount:2,kcal:146,protein:13,carbs:1,fat:10,fiber:0,confidence:'alta'}]}};
 };
 client.from=table=>{
  const q=from(table);
  if(table==='health_meal_diary')q.upsert=(row,options)=>{
   if(row.user_id!=='synthetic-review-user'||!options.ignoreDuplicates||row.kind!=='meal')throw Error('unexpected write');
   window.__reviewWrites.push(row);
   window.__reviewDb.health_meal_diary.push({...row,created_at:new Date().toISOString()});
   return {abortSignal:async()=>({error:null})};
  };
  return q;
 };
 window.supabase.createClient=()=>client;
}
function media(){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 canvas.width=800;canvas.height=600;
 const draw=()=>{
  ctx.fillStyle='#e2f4ef';ctx.fillRect(0,0,800,600);
  ctx.fillStyle='#036050';ctx.textAlign='center';ctx.font='bold 48px system-ui';
  ctx.fillText('Imagem de teste',400,310);
 };
 draw();window.sample=canvas.toDataURL().split(',')[1];
 Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{async getUserMedia(opts){
  if(opts.audio!==false||opts.video?.facingMode?.ideal!=='environment')throw Error('incorrect camera');
  if(!canvas.captureStream)throw new DOMException('Denied','NotAllowedError');
  const stream=canvas.captureStream(12),id=setInterval(()=>stream.active?draw():clearInterval(id),80);
  return stream;
 }}});
}
const sdk=reviewService({health_meal_diary:journal})+';('+isolate.toString()+')();';
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
log.version=browser.version();
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex'),cached=new Map();
async function asset(route,url){
 const key=url.pathname.slice(new URL(base).pathname.length)||'index.html';
 const file=path.resolve(root,key);
 assert.ok(file.startsWith(root+path.sep));
 if(!live)return route.fulfill({path:file});
 if(!cached.has(url.href)){
  const response=await route.fetch({maxRedirects:0,maxRetries:2,timeout:20000});
  const bytes=await response.body(),digest=hash(bytes);
  log.assets[key]={status:response.status(),url:url.href,sha256:digest};
  assert.equal(response.status(),200,key);
  assert.equal(digest,hash(await readFile(file)),'Published asset differs from Pages build: '+key);
  cached.set(url.href,{body:bytes,contentType:response.headers()['content-type']});
 }
 return route.fulfill(cached.get(url.href));
}
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 try{
  if(req.method()==='GET'){
   if(url.protocol==='blob:'&&url.origin===new URL(base).origin)return route.continue();
   if(url.pathname.endsWith('/supabase.js')&&(url.href.startsWith(base)||url.origin==='https://cdn.jsdelivr.net'))
    return route.fulfill({body:sdk,contentType:'application/javascript'});
   if(url.href.startsWith(base))return await asset(route,url);
  }
 }catch(error){log.errors.push(error.message);}
 log.blocked.push(req.method()+' '+url.pathname);return route.abort();
});
const page=await context.newPage();
page.setDefaultTimeout(12000);
page.on('pageerror',e=>log.errors.push(e.message));
const dialog=page.locator('dialog.ltsMealPilot'),date=dialog.locator('[data-meal-date]'),time=dialog.locator('[data-meal-time]');
const confirm=dialog.locator('button[type=submit]'),scroller=dialog.locator('.meal-scroll');
const pick=key=>dialog.locator('[data-slot-pick='+key+']').tap();
const all={breakfast:'Café da manhã',lunch:'Almoço',dinner:'Jantar',snack:'Lanches'};
async function shot(name){
 if(!dir)return;
 const file=name+'.png';
 const bytes=await page.screenshot({path:path.join(dir,file),scale:'css',animations:'disabled'});
 assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[width,height]);
 log.screens.push({file,sha256:hash(bytes)});
}
async function check(step,expected,day=today){
 const group=dialog.getByRole('group',{name:'Refeição',exact:true});
 await group.waitFor();
 const choices=await group.getByRole('button').evaluateAll(nodes=>nodes.map(el=>{
  const r=el.getBoundingClientRect(),v=visualViewport;
  return {label:el.textContent,chosen:el.getAttribute('aria-pressed')==='true',
   visible:r.width>=44&&r.height>=44&&r.left>=0&&r.top>=0&&r.right<=v.width+1&&r.bottom<=v.height+1&&
    el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))&&el.scrollWidth<=el.clientWidth+1};
 }));
 assert.deepEqual(choices,Object.entries(all).map(([key,label])=>({label,chosen:key===expected,visible:true})),step);
 assert.equal(await date.inputValue(),day);
 log.checks.push({step,expected,day,time:await time.inputValue(),choices});await shot(step);
}
async function untouched(){
 assert.deepEqual(await page.evaluate(()=>[window.__reviewWrites,window.__reviewDenied,window.__reviewDb.health_meal_diary]),[[],[],journal]);
}
async function cancel(){await dialog.locator('[data-close]').tap();await dialog.waitFor({state:'detached'});await untouched();}
async function sections(scope,day=today){
 for(const key of Object.keys(all)){
  await page.locator('[data-meal-add='+key+']:enabled').tap();
  await check(scope+'-'+key,key,day);await cancel();
 }
}
async function go(route){
 await page.goto('about:blank');await page.goto(base+'#'+route,{timeout:60000});
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await page.locator('[data-meal-add=lunch]:enabled').waitFor();
}
try{
 await page.addInitScript(media);await page.clock.setFixedTime(new Date(clock));
 await go('hoje');
 await page.locator('.dayIntake [data-meal-open]:enabled').first().tap();
 await check('01-atrasado','lunch');
 await pick('dinner');await date.fill(yesterday);await time.fill('07:30');
 await check('02-mudanca-de-data-e-hora','dinner',yesterday);
 await pick('snack');
 await dialog.locator('[data-code-toggle]').tap();
 await dialog.locator('[data-barcode-input]').fill('7891025122067');
 await dialog.locator('[data-barcode-search]').tap();
 await dialog.locator('[data-items] section').waitFor();
 await scroller.evaluate(e=>e.scrollTop=e.scrollHeight);
 await check('03-codigo-rolado','snack',yesterday);
 await pick('breakfast');await check('04-codigo-ajustado','breakfast',yesterday);await cancel();
 await sections('hoje');
 await page.locator('[data-diary-step="-1"]').tap();
 await page.locator('[data-diary-view="'+yesterday+'"]').waitFor();
 await sections('ontem',yesterday);
 await go('nutricao');
 await page.locator('[data-fast-slot]').selectOption('dinner');
 await sections('nutricao');
 const chooser=page.waitForEvent('filechooser');
 await page.locator('.ltsNutritionProduct [data-image-toggle]').tap();
 const pic={name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(await page.evaluate(()=>sample),'base64')};
 await (await chooser).setFiles(pic);
 await dialog.locator('[data-analyze]').waitFor();
 await check('05-imagem','dinner');
 await pick('lunch');await dialog.locator('[data-analyze]').tap();
 await dialog.locator('[data-items] section').waitFor();
 await scroller.evaluate(e=>e.scrollTop=e.scrollHeight);
 await check('06-imagem-rolada','lunch');await cancel();
 await go('hoje');
 await page.locator('.dayHeading [data-snap-meal]:enabled').tap();
 if(await page.evaluate(()=>!!HTMLCanvasElement.prototype.captureStream))await dialog.locator('[data-snap-shutter]:enabled').tap();
 else await dialog.locator('[data-snap-native]').setInputFiles(pic);
 await dialog.locator('[data-snap-edit]').waitFor();
 await check('07-foto-rapida','lunch');
 await pick('snack');await check('08-foto-alterada','snack');
 await time.fill('11:30');await check('09-foto-hora','snack');
 await untouched();await confirm.tap();await dialog.waitFor({state:'detached'});
 const [writes,denied]=await page.evaluate(()=>[window.__reviewWrites,window.__reviewDenied]);
 assert.deepEqual(denied,[]);assert.equal(writes.length,1);
 const row=writes[0];
 assert.equal(row.meal_slot,'snack');assert.equal(row.photo_used,true);assert.equal(row.entry_date,today);
 assert.equal(row.items[0].mealRecordedAt,today+'T11:30:00-03:00');
 log.saved={slot:row.meal_slot,photoUsed:row.photo_used,at:row.items[0].mealRecordedAt};
 if(live)for(const key of ['index.html','src/core.js','release/health.css','release/health.js','release/week.js'])
  assert.equal(log.assets[key]?.status,200,key);
 assert.deepEqual(log.errors,[]);assert.deepEqual(log.blocked,[]);
 log.ok=true;
 console.log(build,engine.name(),log.checks.length,'checks passed. Synthetic diary only.');
}catch(error){log.ok=false;log.failure=error.message;await shot('failure').catch(()=>{});throw error;}
finally{if(dir)await writeFile(path.join(dir,'test.json'),JSON.stringify(log,null,2));await browser.close();}
