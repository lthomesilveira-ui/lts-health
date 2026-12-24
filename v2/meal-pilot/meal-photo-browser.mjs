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
  window.aiCalls.push(body);
  if(body.action==='status')return {data:{configured:window.mode!=='off',secretName:'LTS_MEAL_OPENAI_'+'1'.repeat(32)}};
  if(body.action!=='analyze'||!body.consent||window.mode==='off')throw Error('Unexpected transfer');
  if(window.mode==='empty')return {data:{items:[]}};
  if(window.mode==='failure')return {error:{message:'bad gateway'}};
  await new Promise(r=>setTimeout(r,150));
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
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined});
const dir=process.env.LTS_TEST_CAPTURE;
const errors=[];
try{
 if(dir)await mkdir(dir,{recursive:true});
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',timezoneId:'America/Sao_Paulo'});
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()!=='GET'){errors.push('Unexpected network write');return route.abort();}
  if(u.pathname.endsWith('/supabase.js'))return route.fulfill({body:sdk,contentType:'application/javascript'});
  if(!u.href.startsWith(base))return route.abort();
  const file=path.resolve(root,u.pathname.slice(4)||'index.html');
  if(!file.startsWith(root)||!await readFile(file).then(()=>true,()=>false))return route.abort();
  return route.fulfill({path:file});
 });
 const page=await context.newPage();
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
 const open=async mode=>{
  await page.evaluate(mode=>window.mode=mode,mode);
  await page.locator('[data-meal-open]:enabled').first().tap();
 };
 const dialog=page.locator('dialog.ltsMealPilot'),analyze=dialog.locator('[data-analyze]');
 const photo=()=>dialog.locator('[data-photo=camera]').setInputFiles(pic);
 const close=()=>dialog.locator('[data-close]').tap();
 const writes=()=>page.evaluate(()=>window.__reviewWrites.length);
 const select=dialog.locator('section').first(),field=k=>select.locator('[name='+k+']');
 await open('off');await photo();
 await dialog.getByText(/IA desativada/).waitFor();
 assert.equal(await analyze.isVisible(),false);
 assert.deepEqual(await page.evaluate(()=>window.aiCalls),[{action:'status'}]);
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
 assert.deepEqual(sent,[7,['action','consent','image'],1024,768,true]);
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
 const last=dialog.locator('section').last();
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
 assert.deepEqual(errors,[]);
 console.log('390px / '+engine.name()+': opt-in, disabled, no food, failure, 1024px JPEG, 3 estimates, units, grams, replace, delete, add, fiber, confirm once, reload and reuse passed with no external request.');
}finally{await browser.close();}

