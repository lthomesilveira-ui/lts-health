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
const width=Number(process.env.LTS_TEST_WIDTH||390),height=width===320?568:width===375?667:844;
const dir=process.env.LTS_TEST_CAPTURE;
const build=(await readFile(new URL('../index.html',import.meta.url),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const log={build,base,engine:engine.name(),width,height,assets:{},checks:[],blocked:[],errors:[]};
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
  if(window.analysisCalls.filter(x=>x==='analyze').length===2)
   return {data:{items:[{food:'Feijão carioca',grams:100,unitCount:null,kcal:76,protein:4.8,carbs:13.6,fat:0.5,fiber:8.5,confidence:'alta'}]}};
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
const sdk=reviewService({})+';('+isolatedVision.toString()+')();';
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
const code='4006381333931';
let lookups=0;
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()==='GET'){
  if(url.protocol==='blob:'&&url.origin===new URL(base).origin)return route.continue();
  if(url.origin==='https://world.openfoodfacts.org'&&url.pathname==='/api/v2/product/'+code+'.json'){
   lookups++;
   return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{status:1,product:{code,product_name_pt:'Aveia de teste',
    serving_size:'50 g',nutriments:{'energy-kcal_100g':350,proteins_100g:20,carbohydrates_100g:45,fat_100g:10}}}});
  }
  if(url.pathname.endsWith('/supabase.js')&&(url.href.startsWith(base)||url.origin==='https://cdn.jsdelivr.net'))
   return route.fulfill({body:sdk,contentType:'application/javascript'});
  if(url.href.startsWith(base)){
   if(live)return route.continue();
   const local=path.resolve(root,url.pathname.slice(4)||'index.html');
   if(local.startsWith(root+path.sep))return route.fulfill({path:local});
  }
 }
 log.blocked.push(req.method()+' '+url.pathname);return route.abort();
});
const page=await context.newPage();
page.setDefaultTimeout(12000);
page.on('pageerror',e=>log.errors.push(e.message));
const assets=[];
page.on('response',r=>{
 const url=new URL(r.url());
 if(!url.href.startsWith(base)||!/\/release\/(health\.js|health\.css|week\.js)$/.test(url.pathname))return;
 assets.push(r.body().then(bytes=>{log.assets[path.basename(url.pathname)]={status:r.status(),url:url.href,sha256:createHash('sha256').update(bytes).digest('hex')};}));
});
const shot=async name=>{if(dir)await page.screenshot({path:path.join(dir,name+'.png'),scale:'css'});};
const dialog=page.locator('dialog.ltsMealPilot'),inline=page.locator('.ltsNutritionProduct .mealFast');
const query=dialog.locator('[data-food-query]');
const action=(root,name)=>root.locator('.mfCapture').getByRole('button',{name,exact:true});
const labels=['Foto','Imagem','Código de barras'];
async function verifyButtons(root,stage){
 const sizes=[];
 for(const name of labels){
  const b=action(root,name);
  await b.waitFor();
  assert.equal(await b.isEnabled(),true);
  assert.equal(await b.locator('svg').isVisible(),true);
  const box=await b.evaluate(el=>{
   const r=el.getBoundingClientRect(),v=window.visualViewport;
   return {w:Math.round(r.width),h:Math.round(r.height),top:Math.round(r.top),
    visible:r.left>=0&&r.right<=v.width+1&&r.top>=0&&r.bottom<=v.height+1&&
     el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))&&el.scrollWidth<=el.clientWidth+1};
  });
  assert.ok(box.w>=44&&box.h>=44&&box.visible,stage+' '+name+' '+JSON.stringify(box));
  sizes.push({name,...box});
 }
 assert.equal(new Set(sizes.map(b=>b.top)).size,1);
 log.checks.push({stage,sizes});
}
async function gallery(root){
 const chooser=page.waitForEvent('filechooser');
 await action(root,'Imagem').tap();
 const picker=await chooser;
 assert.equal(await picker.element().getAttribute('accept'),'image/*');
 assert.equal(await picker.element().getAttribute('capture'),null);
 return picker;
}
const stopped=async()=>assert.ok(await page.evaluate(()=>tracks.every(t=>t.readyState==='ended')));
try{
 await page.addInitScript(media);
 const response=await page.goto(base+'#nutricao',{timeout:60000});
 assert.equal(response.status(),200);
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await inline.locator('[data-fast-search]:enabled').waitFor();
 await page.evaluate(()=>document.fonts.ready);
 const sample={name:'teste.png',mimeType:'image/png',buffer:Buffer.from(await page.evaluate(()=>sample),'base64')};
 await verifyButtons(inline,'nutrition');
 await shot('Nutricao');
 await inline.locator('[data-fast-slot]').selectOption('dinner');
 await inline.locator('[data-fast-search]').fill('banana');
 for(const [label,exit] of [['Foto','[data-snap-close]'],['Código de barras','[data-barcode-close]']]){
  await action(inline,label).tap();await dialog.locator(exit).tap();await stopped();
  assert.equal(await dialog.count(),0);
  assert.equal(await inline.locator('[data-fast-search]').inputValue(),'banana');
 }
 await (await gallery(inline)).setFiles(sample);
 await dialog.locator('[data-analyze]').waitFor();
 assert.equal(await dialog.locator('[data-slot-pick=dinner]').getAttribute('aria-pressed'),'true');
 await dialog.locator('[data-close]').tap();
 assert.equal(await inline.locator('[data-fast-search]').inputValue(),'banana');
 await inline.locator('[data-fast-search]').fill('');
 await page.locator('[data-meal-add=lunch]').tap();
 await query.waitFor();await verifyButtons(dialog,'editor');
 assert.equal(await dialog.locator('.meal-scroll').evaluate(el=>el.scrollTop),0);
 await shot('Buscar-alimento');
 await query.fill('arroz');
 await dialog.locator('[data-food-pick]').first().waitFor();
 await verifyButtons(dialog,'results');await shot('Busca-com-resultados');
 await dialog.locator('[data-food-pick]').first().tap();
 await dialog.locator('[name=grams]').first().fill('145');
 await query.fill('feijao');
 const sameDraft=async()=>{
  assert.equal(await query.inputValue(),'feijao');
  assert.equal(await dialog.locator('[data-slot-pick=lunch]').getAttribute('aria-pressed'),'true');
  assert.equal(await dialog.locator('[name=grams]').first().inputValue(),'145');
  assert.equal(await dialog.locator('[name=food]').first().inputValue(),'Arroz branco cozido');
  await stopped();
 };
 const video=await page.evaluate(()=>!!HTMLCanvasElement.prototype.captureStream);
 await action(dialog,'Foto').tap();
 await dialog.locator(video?'[data-snap-shutter]:enabled':'[data-snap-fallback]').waitFor();
 await shot('Foto');await dialog.locator('[data-snap-close]').tap();await sameDraft();
 await (await gallery(dialog)).setFiles([]);await sameDraft();
 await (await gallery(dialog)).setFiles(sample);
 await dialog.locator('[data-analyze]').waitFor();
 assert.deepEqual(await page.evaluate(()=>analysisCalls),['status','status']);
 await shot('Imagem');await dialog.locator('[data-remove-photo]').tap();await sameDraft();
 await action(dialog,'Código de barras').tap();
 await dialog.locator('[data-barcode-status]').filter({hasText:/Centralize|sem permissão/}).waitFor();
 await shot('Codigo-de-barras');await dialog.locator('[data-barcode-close]').tap();await sameDraft();
 log.checks.push('camera, gallery and barcode cancelled: lunch, query and 145 g intact');
 await action(dialog,'Código de barras').tap();
 await dialog.locator('[data-barcode-input]').fill(code);
 await dialog.locator('[data-barcode-search]').tap();
 await dialog.locator('[data-items] section').nth(1).waitFor();await sameDraft();
 assert.equal(lookups,1);
 assert.equal(await dialog.locator('[name=food]').nth(1).inputValue(),'Aveia de teste');
 await (await gallery(dialog)).setFiles(sample);
 await dialog.locator('[data-analyze]').tap();
 await dialog.locator('[data-items] section').nth(2).waitFor();await sameDraft();
 assert.equal(await dialog.locator('[name=food]').nth(2).inputValue(),'Ovo cozido');
 await action(dialog,'Foto').tap();
 if(video)await dialog.locator('[data-snap-shutter]:enabled').tap();
 else await dialog.locator('[data-snap-native]').setInputFiles(sample);
 await dialog.locator('[data-snap-edit]').first().waitFor();await sameDraft();
 assert.equal(await dialog.locator('[data-items] section').count(),4);
 assert.equal(await dialog.locator('[data-items] section').nth(3).locator('[name=food]').inputValue(),'Feijão carioca');
 assert.equal(await dialog.locator('[data-items] section:visible').count(),4);
 assert.equal(await dialog.locator('[data-items] section').nth(2).locator('[name=grams]').isVisible(),true);
 assert.match(await dialog.locator('[data-totals]').innerText(),/583 kcal/);
 await shot('Revisao');log.checks.push('barcode lookup, gallery review and '+(video?'shutter':'native fallback')+': four draft items');
 await dialog.locator('[data-close]').tap();
 await page.locator('[data-meal-add=lunch]').tap();
 assert.equal(await dialog.locator('[data-items] section').count(),0);
 assert.equal(await query.inputValue(),'');
 log.writes=await page.evaluate(()=>window.__reviewWrites.length);
 assert.equal(log.writes,0);assert.deepEqual(await page.evaluate(()=>window.__reviewDenied),[]);
 log.vision=await page.evaluate(()=>analysisCalls);
 assert.deepEqual(log.vision,['status','status','status','analyze','status','analyze']);
 assert.deepEqual(log.errors,[]);assert.deepEqual(log.blocked,[]);
 await Promise.all(assets);
 if(live)for(const key of ['health.js','health.css','week.js']){
  assert.equal(log.assets[key]?.status,200);
  assert.equal(new URL(log.assets[key].url).searchParams.get('v'),build);
 }
 console.log(JSON.stringify(log));
 if(dir)await writeFile(path.join(dir,'test.json'),JSON.stringify(log,null,2));
}catch(e){
 await shot('Failure').catch(()=>{});console.error(log,await page.locator('body').innerText().then(x=>x.slice(-550)).catch(()=>''));throw e;
}finally{await browser.close();}
