import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const {chromium,webkit,devices}=createRequire(import.meta.url)('playwright');
const root=new URL('./',import.meta.url);
const server=createServer(async(req,res)=>{
 try{
  const name=req.url.slice(1).split('?')[0]||'harness.html';
  if(!/^[\w.-]+$/.test(name))throw Error();
  res.setHeader('content-type',name.endsWith('.js')?'text/javascript':'text/html');
  res.end(await readFile(new URL(name,root)));
 }catch{res.statusCode=404;res.end('not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port;
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
let browser;
try{
 browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined});
 const page=await browser.newPage({...devices['iPhone 13']});
 page.setDefaultTimeout(6500);
 const outside=[],errors=[];
 await page.route('**/*',route=>{
  const r=route.request();
  if((r.url().startsWith(url+'/')||r.url().startsWith('blob:'+url+'/'))&&r.method()==='GET')return route.continue();
  outside.push(r.url());return route.abort();
 });
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);
 const img=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=120;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,120,120);
  for(let y=0;y<120;y++)for(let x=0;x<120;x++){
   if(Math.hypot(x-60,y-60)>36)continue;
   const d=(x+y)%2?18:-18;
   ctx.fillStyle='rgb('+(226+d)+','+(222+d)+','+(211+d)+')';ctx.fillRect(x,y,1,1);
  }
  return canvas.toDataURL().split(',')[1];
 });
 const synthetic={name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(img,'base64')};
 const dialog=page.locator('dialog.ltsMealPilot'),save=dialog.locator('button[type=submit]');
 const open=()=>page.locator('#open').tap();
 const output=()=>page.locator('#result').innerText();
 const field=name=>dialog.locator('[name='+name+']').first();
 async function scrollAndTap(){
  const scroll=dialog.locator('.meal-scroll');
  await scroll.evaluate(node=>node.scrollTop=node.scrollHeight);
  assert.ok(await scroll.evaluate(node=>node.scrollTop>0));
  await page.waitForFunction(()=>{
   const button=document.querySelector('dialog button[type=submit]');
   const rect=button.getBoundingClientRect(),view=window.visualViewport;
   return rect.bottom<=view.height+view.offsetTop&&rect.top>=view.offsetTop&&
    document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)===button;
  });
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=390+1));
  await save.tap();
 }
 await open();
 await dialog.locator('[data-photo=gallery]').setInputFiles(synthetic);
 const suggest=dialog.locator('[data-suggest="taco-3"]');
 await suggest.waitFor().catch(async err=>{
   console.log('Synthetic preview',await page.evaluate(()=>{
     const img=document.querySelector('[data-preview] img');
     return {image:!!img,decoded:img?.complete,width:img?.naturalWidth,suggested:[...document.querySelectorAll('[data-suggest]')].map(b=>b.dataset.suggest),status:document.querySelector('[data-status]')?.textContent};
   }),errors);
   throw err;
 });
 assert.equal(await field('food').inputValue(),'');
 assert.match(await suggest.innerText(),/100 g.*128 kcal/);
 assert.match(await dialog.innerText(),/peso, o óleo nem o molho/);
 await suggest.tap();
 await field('food').fill('Arroz sintético');
 await field('grams').fill('150');
 assert.equal(await field('food').inputValue(),'Arroz sintético');
 assert.equal(await field('kcal').inputValue(),'192');
 await field('kcal').fill('200');
 await field('protein').fill('4,5');
 await field('protein').press('Enter');
 assert.equal(await output(),'');
 await scrollAndTap();
 await dialog.waitFor({state:'detached'});
 const a=JSON.parse(await output());
 assert.equal(a.photoUsed,true);
 assert.equal(a.totals.kcal,200);
 assert.equal(a.totals.protein,4.5);
 assert.equal(a.items[0].uncertainty.oil,true);
 assert.doesNotMatch(JSON.stringify(a),/blob:|data:image|synthetic\.png/);

 // Reopen with the long first result still rendered. It previously widened
 // a 390px document to 575px and displaced the confirm button off-screen.
 await open();
 await field('food').fill('Alimento sintético');await field('grams').fill('100');
 for(const [k,v] of Object.entries({kcal:'100',protein:'10',carbs:'10',fat:'2'}))await field(k).fill(v);
 await scrollAndTap();
 await dialog.waitFor({state:'detached'});
 const b=JSON.parse(await output());
 assert.equal(b.photoUsed,false);assert.equal(b.totals.kcal,100);assert.notEqual(a.entry_id,b.entry_id);
 await open();
 assert.equal(await dialog.locator('[data-photo=camera]').getAttribute('capture'),'environment');
 await dialog.locator('[data-photo=camera]').setInputFiles(synthetic);
 await suggest.waitFor();
 await dialog.locator('[data-remove-photo]').tap();
 assert.equal(await suggest.count(),0);
 await dialog.locator('[data-close]').tap();
 assert.deepEqual(JSON.parse(await output()),b);

 // Simulate an acknowledgement lost after a write. This isolated page has
 // no account connection. Only the test fixture uses browser storage.
 await page.evaluate(async()=>{
  const {openMealPilot}=await import('./meal-ui.js');
  openMealPilot({onConfirm:async row=>{
   const rows=JSON.parse(sessionStorage.getItem('testMeals')||'{}');
   rows[row.entry_id]=row;
   sessionStorage.setItem('testMeals',JSON.stringify(rows));
   if(!sessionStorage.getItem('failed')){
    sessionStorage.setItem('failed','1');
    throw Error('synthetic acknowledgement loss');
   }
  }});
 });
 await dialog.locator('select').selectOption('taco-3');
 await field('grams').fill('150');
 await dialog.locator('[data-estimate]').tap();
 await field('kcal').fill('201');
 await page.setViewportSize({width:375,height:489});
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('testMeals')),null);
 await scrollAndTap();
 assert.equal(await field('grams').isDisabled(),true);
 await scrollAndTap();
 await dialog.waitFor({state:'detached'});
 await page.reload();
 const entries=await page.evaluate(()=>Object.values(JSON.parse(sessionStorage.getItem('testMeals'))));
 assert.equal(entries.length,1);assert.equal(entries[0].items.length,1);assert.equal(entries[0].totals.kcal,201);
 assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
 console.log('Synthetic iPhone 13 / '+engine.name()+': local photo, editable suggestion, manual reentry, scroll and tap, cancel, retry and reload with one meal and no network transfer passed.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
