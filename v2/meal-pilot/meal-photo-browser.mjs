// Run the application with an isolated in-browser diary, no remote calls.
import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {reviewService} from '../synthetic-review-service.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const base='http://127.0.0.1:17534/v2/';
function setup(){
 const client=window.supabase.createClient(),other=client.functions.invoke,from=client.from;
 const rows=window.__reviewDb.health_meal_diary=JSON.parse(sessionStorage.getItem('synthetic-meals')||'[]');
 window.aiCalls=[];window.mode='off';
 client.functions.invoke=async(name,args)=>{
  if(name!=='health-meal-vision')return other(name,args);
  const {body}=args;
  if(body.provider!=='groq-free')throw Error('Unexpected provider');
  window.aiCalls.push(body);
  // Match Supabase's FunctionsHttpError.context without contacting a provider.
  const failure=(code,status)=>({data:null,error:{
    name:'FunctionsHttpError',message:'private-test-detail',
    context:new Response(JSON.stringify({error:code,message:'private-test-detail'}),
      {status,headers:{'content-type':'application/json'}})
  }});
  if(body.action==='status'&&window.mode==='expired')return failure('unauthorized',401);
  if(body.action==='status')return {data:{provider:'groq-free',invalidKey:window.mode==='bad_format',configured:!['off','bad_format'].includes(window.mode),secretName:'LTS_MEAL_GROQ_FREE_'+'1'.repeat(32)}};
  if(body.action!=='analyze'||!body.consent||window.mode==='off')throw Error('Unexpected transfer');
  const codes={provider_key:502,provider_quota:429,provider_timeout:504,
    provider_model:502,invalid_image:400,rate_limited:429};
  if(Object.hasOwn(codes,window.mode))return failure(window.mode,codes[window.mode]);
  if(window.mode==='invalid')return {data:{items:[{food:'Incompleto'}]}};
  if(window.mode==='invalid_estimate')return {data:{items:[{food:'Incompleto',grams:-4,confidence:'baixa',fiber:1}]}};
  if(window.mode==='empty')return {data:{items:[]}};
  if(window.mode==='failure')return {error:{message:'bad gateway'}};
  await new Promise(r=>setTimeout(r,150));
  if(window.mode==='plate'||window.mode==='plate-again'){
   const again=window.mode==='plate-again';
   return {data:{items:[
    {food:again?'Arroz branco cozido':'Arroz branco',grams:150,unitCount:null,kcal:192,protein:3.75,carbs:42.15,fat:0.3,fiber:2.4,confidence:'média'},
    {food:'Feijão carioca',grams:120,unitCount:null,kcal:91.2,protein:5.76,carbs:16.32,fat:0.6,fiber:10.2,confidence:'média'},
    again?{food:'Carne bovina de panela',grams:100,unitCount:null,kcal:215,protein:27.3,carbs:0,fat:10.9,fiber:0,confidence:'alta'}:
          {food:'Carne de porco',grams:100,unitCount:null,kcal:286,protein:26.3,carbs:0,fat:20.1,fiber:0,confidence:'alta'},
    again?{food:'Linguiça',grams:60,unitCount:null,kcal:177.6,protein:13.92,carbs:0,fat:13.14,fiber:0,confidence:'baixa'}:
          {food:'Salsicha',grams:60,unitCount:null,kcal:156,protein:7.2,carbs:2.4,fat:13.2,fiber:0,confidence:'baixa'}
   ]}};
  }
  return {data:{items:[
    {food:'Ovo cozido',grams:100,unitCount:2,kcal:146,protein:13,carbs:1,fat:10,fiber:0,confidence:'alta'},
    {food:'Arroz branco cozido',grams:100,unitCount:null,kcal:128,protein:2.5,carbs:28.1,fat:0.2,fiber:1.6,confidence:'média'},
    {food:'Feijão carioca',grams:100,unitCount:null,kcal:76,protein:4.8,carbs:13.6,fat:0.5,fiber:8.5,confidence:'baixa'}
  ]}};
 };
 client.from=table=>{
  const q=from(table);
  if(table==='health_meal_diary')q.upsert=(entry,opts)=>{
   if(entry.user_id!=='synthetic-review-user'||entry.kind!=='meal'||!opts.ignoreDuplicates)throw Error('Unexpected write');
   window.__reviewWrites.push(entry.entry_id);
   rows.push({...entry,created_at:new Date().toISOString()});
   sessionStorage.setItem('synthetic-meals',JSON.stringify(rows));
   return {abortSignal:async()=>({error:null})};
  };
  return q;
 };
 window.supabase.createClient=()=>client;
}
const sdk=reviewService({})+';('+setup.toString()+')();';
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch({...(engine===chromium?{args:['--disable-gpu','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}:{}),executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined});
const dir=process.env.LTS_TEST_CAPTURE;
const errors=[];
let page;
try{
 if(dir)await mkdir(dir,{recursive:true});
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',timezoneId:'America/Sao_Paulo'});
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()!=='GET'){errors.push('Unexpected network write');return route.abort();}
  if(u.protocol==='blob:'&&u.origin===new URL(base).origin)return route.continue();
  if(u.pathname.endsWith('/supabase.js'))return route.fulfill({body:sdk,contentType:'application/javascript'});
  if(!u.href.startsWith(base))return route.abort();
  const file=path.resolve(root,u.pathname.slice(4)||'index.html');
  if(!file.startsWith(root)||!await readFile(file).then(()=>true,()=>false))return route.abort();
  return route.fulfill({path:file});
 });
 page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
 const capture=async name=>{if(dir)await page.screenshot({path:path.join(dir,name+'-390.png'),scale:'css'});};
 await page.goto(base+'#hoje');
 const img=await page.evaluate(()=>{
  const c=document.createElement('canvas');c.width=1800;c.height=1350;
  const ctx=c.getContext('2d');ctx.fillStyle='#ecf6f3';ctx.fillRect(0,0,c.width,c.height);
  ctx.fillStyle='#146c60';ctx.textAlign='center';ctx.font='bold 132px system-ui';
  ctx.fillText('Teste de foto',900,650);ctx.font='86px system-ui';ctx.fillText('Resposta simulada',900,800);
  return c.toDataURL().split(',')[1];
 });
 const pic={name:'example-never-upload.png',mimeType:'image/png',buffer:Buffer.from(img,'base64')};
 const mode=value=>page.evaluate(m=>{window.mode=m;},value);
 const open=async value=>{
  await mode(value);
  await page.locator('.dayIntake [data-meal-open]:enabled').first().tap();
  await dialog.waitFor();
 };
 const dialog=page.locator('dialog.ltsMealPilot'),analyze=dialog.locator('[data-analyze]');
 const photo=()=>dialog.locator('[data-photo=camera]').setInputFiles(pic);
 const close=async()=>{
  await dialog.locator('[data-close]').tap();
  await dialog.waitFor({state:'detached'});
 };
 const writes=()=>page.evaluate(()=>window.__reviewWrites.length);
 const select=dialog.locator('[data-items] section').first(),field=k=>select.locator('[name='+k+']');
 const check=dialog.locator('[data-check]'),manual=dialog.locator('[data-photo-manual]');
 const query=dialog.locator('[data-food-query]');
 const calls=()=>page.evaluate(()=>window.aiCalls.map(c=>c.action));
 const expectIssue=async pattern=>{
   await check.filter({hasText:pattern}).waitFor();
   await manual.waitFor();
   assert.doesNotMatch(await check.innerText(),/private-test-detail|never-upload|data:image|LTS_MEAL_|OpenAI/i);
   assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&
     el.querySelector('.meal-scroll').scrollWidth<=el.clientWidth+1));
   assert.equal(await writes(),0);
 };
 const manualSearch=async term=>{
   await manual.tap();
   assert.ok(await query.evaluate(el=>el===document.activeElement),'Fallback focuses the existing search');
   await query.fill(term);
   const first=dialog.locator('[data-food-pick]:visible').first();
   await first.waitFor();
   return first;
 };
 // An unconfigured account must receive a reason, no Analyze action and a
 // working way to finish the same meal. A status retry never sends pixels.
 await open('off');await photo();
 await expectIssue(/IA desativada.*chave/i);
 assert.equal(await analyze.isVisible(),false);
 assert.deepEqual(await page.evaluate(()=>window.aiCalls),[{action:'status',provider:'groq-free'}]);
 await dialog.locator('[data-slot-pick=lunch]').tap();
 await capture('foto-sem-chave');
 const rice=await manualSearch('arroz branco');
 assert.match(await rice.innerText(),/arroz branco/i);
 await rice.tap();await field('grams').fill('145');await field('grams').blur();
 await mode('provider_quota');
 await dialog.locator('[data-photo-retry]').tap();
 await analyze.waitFor();
 assert.deepEqual(await calls(),['status','status']);
 assert.match(await dialog.locator('[data-permission]').innerText(),/Groq.*Supabase.*Free/i);
 await analyze.tap();await expectIssue(/Cota gratuita esgotada/i);
 assert.equal(await analyze.isVisible(),false);
 assert.equal(await dialog.locator('[data-photo-retry]').isVisible(),false);
 await capture('cota-gratuita');
 assert.deepEqual(await calls(),['status','status','analyze']);
 const beans=await manualSearch('feijao carioca');
 assert.match(await beans.innerText(),/feijão carioca/i);
 await capture('foto-busca-manual');
 await beans.tap();
 assert.equal(await dialog.locator('[data-items] section').count(),2);
 assert.match(await field('food').inputValue(),/arroz branco/i);
 assert.equal(await field('grams').inputValue(),'145');
 assert.equal(await dialog.locator('[data-slot-pick=lunch]').getAttribute('aria-pressed'),'true');
 assert.equal(await dialog.locator('[data-preview] img').count(),1);
 assert.ok(await dialog.locator('button[type=submit]').isEnabled());
 assert.equal(await writes(),0);
 await capture('foto-rascunho');
 await close();
 // One-time setup before choosing an image. It never receives a credential.
 const beforeSetup=await calls();
 await open('off');await dialog.locator('[data-configure]').tap();
 await expectIssue(/IA desativada.*chave/i);
 const setup=dialog.locator('[data-setup]');
 assert.ok(await setup.locator('[data-copy-name]').isVisible());
 assert.equal(await setup.locator('code').textContent(),'LTS_MEAL_GROQ_FREE_'+'1'.repeat(32));
 assert.equal(await setup.locator('input').count(),0);
 assert.equal(await dialog.locator('[data-preview] img').count(),0);
 assert.equal(await analyze.isVisible(),false);
 assert.doesNotMatch(await dialog.innerText(),/OpenAI|US\$|crédito/);
 await check.evaluate(el=>el.scrollIntoView({block:'start'}));
 await capture('ativar-groq');
 await mode('bad_format');await dialog.locator('[data-photo-retry]').tap();
 await expectIssue(/recusou a chave/i);
 await mode('ok');await dialog.locator('[data-photo-retry]').tap();
 await check.filter({hasText:/Chave encontrada/}).waitFor();
 assert.equal(await analyze.isVisible(),false);
 assert.deepEqual(await calls(),[...beforeSetup,'status','status','status']);
 await close();
 // Invalid local bytes never reach the availability check or the model.
 const beforeInvalid=await calls();
 await open('ok');
 await dialog.locator('[data-photo=gallery]').setInputFiles({
   name:'never-upload.jpg',mimeType:'image/jpeg',buffer:Buffer.from('not a photograph')
 });
 await expectIssue(/abrir a foto|imagem não abriu/i);
 assert.deepEqual(await calls(),beforeInvalid);
 await close();
 const beforeExpired=await calls();
 await open('expired');await photo();await expectIssue(/sessão/i);
 assert.deepEqual(await calls(),[...beforeExpired,'status']);
 assert.equal(await analyze.isVisible(),false);
 await close();
 for(const [value,message] of [
   ['provider_key',/recusou a chave/i],['provider_timeout',/demorou demais/i],
   ['provider_model',/modelo de visão/i],['rate_limited',/limite de solicitações/i],
   ['invalid_image',/imagem não pôde ser lida/i],['invalid',/resposta da IA/i],
   ['invalid_estimate',/porções ou nutrientes/i]
 ]){
   const before=await calls();
   await open(value);await photo();await analyze.tap();
   await expectIssue(message);
   if(value==='rate_limited')assert.equal(await analyze.isVisible(),false);
   assert.deepEqual(await calls(),[...before,'status','analyze'],'one analysis per consent');
   assert.equal(await dialog.locator('[data-items] section').count(),0);
   await close();
 }
 // Mixed local choices require one selection per food. No automatic rows or requests.
 const mixed=await page.evaluate(()=>{
   const c=document.createElement('canvas');c.width=c.height=120;
   const ctx=c.getContext('2d'),data=ctx.createImageData(120,120);
   const swatches=[[209,201,190],[153,107,86],[211,139,49],[99,130,63],[199,76,60]];
   for(let y=0;y<120;y++)for(let x=0;x<120;x++){
     const color=swatches[Math.floor(x/24)],delta=((x*23+y*13)%57)-28;
     data.data.set([...color.map((v,i)=>v+delta+((x+y*i*4)%11)),255],4*(y*120+x));
   }
   ctx.putImageData(data,0,0);return c.toDataURL().split(',')[1];
 });
 await open('off');
 await dialog.locator('[data-photo=gallery]').setInputFiles({name:'swatches.png',mimeType:'image/png',buffer:Buffer.from(mixed,'base64')});
 await expectIssue(/IA desativada/);
 assert.equal(await dialog.locator('[data-items] section').count(),0);
 await capture('foto-opcoes');
 await dialog.locator('[data-suggest=taco-3]').tap();
 await dialog.locator('[data-suggest=taco-328]').tap();
 await dialog.locator('[data-review-photo]').tap();
 assert.equal(await dialog.locator('[data-items] section').count(),2);
 await select.locator('[data-delete]').tap();
 assert.ok(await dialog.locator('[data-suggest=taco-3]').isEnabled());
 assert.equal(await writes(),0);await close();
 const previousCalls=(await calls()).length;
 await open('off');await photo();await expectIssue(/IA desativada/);
 await close();
 await open('empty');await photo();await analyze.tap();
 await dialog.getByText(/Não identifiquei/).waitFor();await close();assert.equal(await writes(),0);
 await open('failure');await photo();await analyze.tap();
 await dialog.getByText(/não foi concluída/).waitFor();await close();
 await open('ok');await photo();await analyze.waitFor();
 await capture('consentimento');
 await analyze.evaluate(b=>{b.click();b.click();});
 await dialog.getByText(/Confiança alta/).waitFor();
 assert.equal(await dialog.locator('[data-confidence]:visible').count(),3);
 assert.equal(await writes(),0);
 const sent=await page.evaluate(async()=>{
  const body=window.aiCalls.at(-1);
  const img=new Image();img.src=body.image;await img.decode();
  return [window.aiCalls.length,Object.keys(body).sort(),img.naturalWidth,img.naturalHeight,body.image.startsWith('data:image/jpeg;base64,')];
 });
 assert.deepEqual(sent,[previousCalls+7,['action','consent','image','provider'],1024,768,true]);
 await field('unitCount').fill('');await field('unitCount').fill('3');
 assert.equal(await field('grams').inputValue(),'150');
 assert.equal(await field('kcal').inputValue(),'219');
 assert.equal(await field('fiber').inputValue(),'0');
 await dialog.locator('[name=grams]').nth(1).fill('150');
 assert.equal(await dialog.locator('[name=fiber]').nth(1).inputValue(),'2.4');
 assert.match(await dialog.locator('[data-totals]').innerText(),/487 kcal/);
 await dialog.locator('[data-check]').evaluate(e=>{e.focus();e.scrollIntoView({block:'start'});document.activeElement.blur();});
 await capture('refeicao');
 assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.querySelector('.meal-scroll').scrollWidth<=el.clientWidth+1));
 const last=dialog.locator('[data-items] section').last();
 await last.locator('[data-swap]').tap();
 await last.locator('select').selectOption('');
 assert.equal(await last.locator('[name=kcal]').inputValue(),'');
 await last.locator('select').selectOption('taco-561');
 assert.equal(await last.locator('[name=fiber]').inputValue(),'8.5');
 await last.locator('[data-delete]').tap();
 await dialog.locator('[data-add]').tap();
 await last.locator('select').selectOption('taco-561');
 await last.locator('[name=fiber]').fill('8');
 assert.equal(await writes(),0);
 await dialog.locator('button[type=submit]').tap();
 await dialog.waitFor({state:'detached'});
 assert.equal(await writes(),1);
 const rows=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('synthetic-meals')));
 assert.equal(rows[0].items[0].unitCount,3);
 assert.equal(rows[0].items[2].fiber,8);
 assert.doesNotMatch(JSON.stringify(rows),/blob:|data:image|never-upload|confidence/);
 await page.reload();await open('ok');
 const chips=dialog.locator('[data-recent] button');
 await chips.first().waitFor();assert.equal(await chips.count(),3);await capture('porcoes');
 await photo();await analyze.tap();await dialog.locator('[data-usual]:visible').first().tap();
 assert.equal(await field('grams').inputValue(),'150');
 await close();assert.equal(await writes(),0);
 await page.goto(base+'#nutricao');await mode('off');
 await page.locator('[data-meal-capture]:enabled').first().tap();
 await dialog.waitFor();
 await dialog.locator('[data-configure]').tap();
 await expectIssue(/IA desativada.*Groq/i);
 assert.equal(await dialog.locator('[data-copy-name]').isVisible(),true);
 const startNutrition=(await calls()).length;
 await mode('rate_limited');await photo();
 await analyze.waitFor();
 assert.deepEqual((await calls()).slice(startNutrition),['status']);
 await analyze.tap();await expectIssue(/limite de solicitações/i);
 const beef=await manualSearch('carne bovina de panela');
 assert.match(await beef.innerText(),/acém/i);
 await beef.tap();
 assert.deepEqual((await calls()).slice(startNutrition),['status','analyze']);
 assert.equal(await writes(),0);
 await close();
 assert.deepEqual(errors,[]);
 console.log('390px / '+engine.name()+': Groq Free setup on Hoje + Nutrition without image, daily quota and 429 to search, disabled, unreadable image, session, key, quota, timeout, model, rate limit, invalid results, manual search retaining lunch and 145 g, zero writes before consent, 1024px JPEG, 3 estimates, units, grams, replace, delete, add, fiber, confirm once, reload and reuse passed with no external request.');
 // Start a separate synthetic diary. Nothing from the previous test can
 // influence the first estimate or pass the personal portion check on reload.
 await page.evaluate(()=>sessionStorage.clear());
 await page.goto(base+'#hoje');await page.reload();
 const plate=dialog.locator('[data-items] section'),part=i=>plate.nth(i);
 const value=(i,name)=>part(i).locator('[name='+name+']').inputValue();
 const num=async(i,name)=>Number((await value(i,name)).replace(',','.'));
 const plateGrams=()=>Promise.all([0,1,2,3].map(i=>num(i,'grams')));
 const initial=[150,120,100,60],adjusted=[200,180,150,70];
 const inspectPlate=async which=>{
  await open(which);await dialog.locator('[data-slot-pick=lunch]').tap();await photo();await analyze.tap();
  await part(3).waitFor();assert.equal(await plate.count(),4);
  assert.deepEqual(await plateGrams(),initial);
  assert.deepEqual(await calls(),['status','analyze']);
  assert.equal(await writes(),0);
 };
 const showPart=async(i,name)=>{
  await part(i).evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&
   el.querySelector('.meal-scroll').scrollWidth<=el.clientWidth+1),'no horizontal clipping');
  await capture(name);
 };
 const submit=dialog.locator('button[type=submit]');
 await inspectPlate('plate');
 const projection=dialog.locator('[data-totals]');
 assert.match(await projection.innerText(),/725 kcal[\s\S]*43 g/);
 assert.equal(await submit.innerText(),'Revisar alimentos');
 assert.equal(await plate.locator('[data-usual]:visible').count(),0);
 for(const i of [0,1,3]){
  const range=part(i).locator('[data-range]');
  assert.ok(await range.isVisible());
  assert.match(await range.innerText(),/\d+\D+\d+\s*g/i);
 }
 await submit.tap();
 assert.equal(await writes(),0,'An unreviewed plate cannot be saved');
 assert.ok(await dialog.isVisible());
 await showPart(0,'foto-porcoes');
 await showPart(2,'foto-carnes');
 // A confidently misidentified food must also be replaceable. The new
 // nutrient basis must be used for the subsequent resize.
 const basis=[];
 for(const [i,kind,food] of [[2,'beef','Carne bovina de panela'],[3,'linguica','Linguiça']]){
  const before=await num(i,'kcal');
  await part(i).locator('[data-kind='+kind+']').tap();
  assert.equal(await value(i,'food'),food);
  assert.notEqual(await num(i,'kcal'),before);
  basis[i]={grams:await num(i,'grams'),kcal:await num(i,'kcal'),protein:await num(i,'protein')};
 }
 for(const [i,g] of adjusted.entries()){
  await part(i).locator('[data-size=G]').tap();
  assert.equal(await num(i,'grams'),g);
  if(i<2)continue;
  for(const key of ['kcal','protein']){
   const expected=basis[i][key]*g/basis[i].grams;
   assert.ok(Math.abs(await num(i,key)-expected)<0.16,'Resized '+key+' uses corrected food');
  }
 }
 assert.deepEqual(await plateGrams(),adjusted);
 assert.equal(await num(0,'kcal'),256);assert.equal(await num(0,'protein'),5);
 assert.equal(await num(1,'kcal'),136.8);
 const grams=field('grams');
 await grams.fill('175');await grams.blur();
 assert.equal(await num(0,'kcal'),224);
 await grams.fill('200');await grams.blur();
 assert.equal(await num(0,'kcal'),256);
 assert.match(await projection.innerText(),/923 kcal[\s\S]*71 g/);
 assert.equal(await submit.innerText(),'Confirmar refeição');
 await showPart(2,'foto-carnes-ajustadas');
 await showPart(0,'foto-porcoes-ajustadas');
 assert.equal(await writes(),0);
 await submit.tap();await dialog.waitFor({state:'detached'});
 assert.equal(await writes(),1);
 const savedPlate=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('synthetic-meals')));
 const confirmed=await savedPlate();
 assert.equal(confirmed.length,1);
 assert.deepEqual(confirmed[0].items.map(item=>item.grams),adjusted);
 assert.deepEqual(confirmed[0].items.map(item=>item.food),['Arroz branco','Feijão carioca','Carne bovina de panela','Linguiça']);
 assert.doesNotMatch(JSON.stringify(confirmed),/blob:|data:image|never-upload|confidence/);
 await page.reload();await inspectPlate('plate-again');
 assert.equal(await value(0,'food'),'Arroz branco cozido');
 await showPart(0,'foto-porcao-pessoal');
 for(const [i,g] of adjusted.entries()){
  await part(i).locator('[data-usual]').tap();
  assert.equal(await num(i,'grams'),g);
 }
 await close();
 assert.equal(await writes(),0);
 assert.deepEqual(await savedPlate(),confirmed,'Cancel keeps exactly the previously confirmed meal');
 assert.deepEqual(errors,[]);
 console.log('390px / '+engine.name()+': synthetic plate ranges, review gate, two meat corrections, four large portions, direct gram edits, nutrient recalculation, one confirmation, rice alias and three other personal portions after reload, cancellation without writes passed.');
 // Quick photo. No method in this test can reach a real camera or diary:
 // Chromium uses a fake capture device, WebKit exercises gallery/denial.
 await page.clock.setFixedTime(new Date('2026-12-30T12:30:00-03:00'));
 const direct=page.locator('[data-snap-meal]:enabled').first();
 const shutter=dialog.locator('[data-snap-shutter]:enabled');
 const visibleNow=async loc=>assert.ok(await loc.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&
    el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
 }));
 async function resetPhoto(route,scenario,deny=false){
  await page.evaluate(()=>sessionStorage.clear());
  await page.goto(base+'#'+route);
  await page.reload();await direct.waitFor();await mode(scenario);
  await page.evaluate(deny=>{
   window.steps=[];window.liveTracks=[];
   window.addEventListener('click',e=>{
    if(e.isTrusted)window.steps.push(e.target.closest('button')?.getAttributeNames().find(k=>k.startsWith('data-'))||e.target.type);
   },true);
   const camera=deny?null:navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{async getUserMedia(arg){
    if(!arg.video||arg.audio!==false)throw Error('Unexpected constraints');
    if(deny)throw new DOMException('Synthetic denial','NotAllowedError');
    const stream=await camera(arg);
    window.liveTracks.push(...stream.getTracks());
    return stream;
   }}});
  },deny);
  await visibleNow(direct);
 }
 const review=dialog.locator('[data-snap-edit]');
 const ended=async()=>assert.equal(await page.evaluate(()=>liveTracks.every(t=>t.readyState==='ended')),true);
 if(engine===chromium){
  for(const route of ['hoje','nutricao']){
   await resetPhoto(route,'plate-again');await capture(route+'-shortcut');
   await direct.tap();await shutter.waitFor();await visibleNow(shutter);
   assert.deepEqual(await calls(),[]);assert.equal(await writes(),0);
   assert.equal(await page.evaluate(()=>liveTracks.length),1);
   await shutter.tap();await review.nth(3).waitFor();
   await ended();assert.deepEqual(await calls(),['status','analyze']);assert.equal(await writes(),0);
   assert.equal(await analyze.isVisible(),false);assert.deepEqual(await plateGrams(),initial);
   assert.equal(await dialog.locator('[data-slot-pick=lunch]').getAttribute('aria-pressed'),'true');
   await visibleNow(review.nth(3));await visibleNow(submit);await capture(route+'-ready');
   await submit.tap();await dialog.waitFor({state:'detached'});
   const receipt=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('synthetic-meals')));
   assert.equal(await writes(),1);assert.equal(receipt.length,1);
   assert.equal(receipt[0].meal_slot,'lunch');assert.equal(receipt[0].items.length,4);
   assert.doesNotMatch(JSON.stringify(receipt),/blob:|data:image|never-upload|confidence/);
   const taps=await page.evaluate(()=>steps);
   assert.deepEqual(taps,['data-snap-meal','data-snap-shutter','submit']);
   console.log('Quick camera',route,'390px',taps,'1 simulated analysis, 1 in-memory meal, 0 premature writes');
  }
  await resetPhoto('hoje','ok');
  await direct.tap();await shutter.waitFor();
  await dialog.locator('[data-snap-close]').tap();await ended();
  assert.deepEqual(await calls(),[]);assert.equal(await writes(),0);
 }
 await resetPhoto('nutricao','plate',true);
 await direct.tap();await dialog.locator('[data-snap-fallback]').waitFor();
 assert.deepEqual(await calls(),[]);
 await dialog.locator('[data-snap-gallery]').setInputFiles(pic);
 await review.nth(3).waitFor();assert.equal(await writes(),0);
 assert.deepEqual(await calls(),['status','analyze']);
 await dialog.locator('[data-slot-pick=dinner]').tap();
 await review.first().tap();await field('grams').fill('200');await field('grams').blur();
 await review.first().tap();
 await review.nth(2).tap();await part(2).locator('[data-kind=beef]').tap();
 assert.match(await review.nth(2).innerText(),/bovina/i);
 await submit.tap();await dialog.waitFor({state:'detached'});
 const changed=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('synthetic-meals')));
 assert.equal(changed.length,1);assert.equal(changed[0].meal_slot,'dinner');
 assert.equal(changed[0].items[0].grams,200);
 assert.match(changed[0].items[2].food,/bovina/i);
 await resetPhoto('hoje','provider_quota',true);
 await direct.tap();await dialog.locator('[data-snap-gallery]').setInputFiles(pic);
 await expectIssue(/Cota gratuita/);
 const result=await manualSearch('arroz');
 assert.match(await result.innerText(),/arroz/i);await close();
 assert.equal(await writes(),0);assert.deepEqual(errors,[]);
 console.log('Quick gallery, alternate slot, editable portions and food, permission denial, quota fallback and manual autocomplete passed on '+engine.name());
}catch(error){
 if(page){
   if(dir)await page.screenshot({path:path.join(dir,'qa-failure-390.png'),scale:'css'}).catch(()=>{});
   console.error('Isolated photo state:',await page.evaluate(()=>({
     check:document.querySelector('dialog [data-check]')?.textContent,
     actions:window.aiCalls?.map(c=>c.action),mode:window.mode,
     count:document.querySelectorAll('dialog [data-items] section').length,
     writes:window.__reviewWrites?.length
   })).catch(()=>null),errors);
 }
 throw error;
}finally{await browser.close();}

