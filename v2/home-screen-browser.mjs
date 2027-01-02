import {reviewService} from './synthetic-review-service.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {createServer} from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,webkit} from 'playwright';
import {makeDashboardFixture} from '../preview/compact-evidence/tests/health-dashboard-render-test.mjs';
import {sourceWindowService} from '../preview/compact-evidence/tests/source-window-service-fixture.mjs';
import {languageDatabase} from '../preview/compact-evidence/tests/consumer-language-fixture.mjs';
import {consumerRouteSettled} from '../preview/compact-evidence/tests/consumer-language-readiness.mjs';
const base='http://127.0.0.1:4173/v2/',origin=new URL(base),dir='health-home-screen-visual',results=[];
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8'),current=html.match(/name="lts-build" content="([^"]+)"/)[1],next=current.replace(/\.(\d+)$/,(_,n)=>'.'+(Number(n)+1)),previous=current.replace(/\.(\d+)$/,(_,n)=>'.'+Math.max(0,Number(n)-1));
const signedOut=`window.__pwaWrites=[];window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from(){window.__pwaWrites.push('table');throw Error('No data before login')},rpc(){window.__pwaWrites.push('rpc');throw Error('No writes')},functions:{invoke(){window.__pwaWrites.push('invoke');throw Error('No functions before login')}}})};`;
mkdirSync(dir,{recursive:true});
async function fit(page){
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page fits screen');
 const dialog=page.locator('#healthInstallGuide');if(await dialog.isVisible()){
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'guide fits its modal');
  const b=await dialog.boundingBox();assert.ok(b.x>=0&&b.x+b.width<=page.viewportSize().width+1);assert.ok(b.y>=0&&b.y+b.height<=page.viewportSize().height+1);
  assert.ok(await dialog.locator('button').evaluate(el=>{const b=el.getBoundingClientRect();return b.width>=44&&b.height>=44;}));
 }
}
// The browser and standalone layouts use different grid rows. Exercise both
// browser heights with a real CSS env() override, including a collapsed toolbar.
async function checkBrowserInset(page){
 const session=await page.context().newCDPSession(page);
 try{
  try{await session.send('Emulation.setSafeAreaInsetsOverride',{insets:{bottom:34}});}
  catch(error){
   if(!/wasn't found|method not found/i.test(error.message))throw error;
   console.log('Safe-area override unavailable in this Chromium build.');
   return;
  }
  for(const [width,height] of [[390,844],[393,650]]){
   await page.setViewportSize({width,height});
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('#mobileNav')).paddingBottom==='34px');
   const frame=await page.evaluate(()=>{
    const nav=document.querySelector('#mobileNav'),bar=nav.getBoundingClientRect();
    const buttons=[...nav.querySelectorAll('button')].map(el=>el.getBoundingClientRect());
    return {bottom:bar.bottom,hostBottom:document.querySelector('#screenHost').getBoundingClientRect().bottom,top:bar.top,
     fits:buttons.length===6&&buttons.every(b=>b.bottom<=innerHeight-34+1&&b.width>=44&&b.height>=44&&b.left>=0&&b.right<=innerWidth+1)};
   });
   assert.ok(frame.bottom<=height+1&&frame.hostBottom<=frame.top+1&&frame.fits,
     'browser navigation must fit above the home indicator at '+width+'x'+height+' '+JSON.stringify(frame));
   results.push({engine:'chromium',width,height,browserInset:34,route:new URL(page.url()).hash});
  }
 }finally{await session.detach();}
}
async function verifyWater(page,engine,installed){
 await page.setViewportSize({width:390,height:844});
 const override=installed?await page.addStyleTag({content:':root{--health-safe-top:47px;--health-safe-bottom:34px}'}):null;
 for(const route of ['hoje','nutricao']){
  await page.locator('#mobileNav [data-route="'+route+'"]').click();
  await page.locator(route==='hoje'?'[data-today-verdict]':'[data-nutrition-verdict]').first().waitFor();
  const home=route==='hoje';
  const surface=page.locator(home?'#quickWater':'[data-nutrition-water]');
  await surface.locator(home?'[data-quick-add="700"]:enabled':'[data-card-water="700"]:enabled').waitFor();
  assert.equal(await page.locator('#quickWater').isVisible(),home,'only Hoje pins water');
  await page.evaluate(async()=>{await document.fonts.ready;document.querySelector('#screenHost').scrollTo({top:0,behavior:'instant'});});
  const measure=()=>surface.evaluate((container,home)=>{
   const add=container.querySelector(home?'[data-quick-add]':'[data-card-water="700"]');
   const status=container.querySelector(home?'[data-quick-open]':'[data-card-water="other"]');
   const host=document.querySelector('#screenHost').getBoundingClientRect(),r=add.getBoundingClientRect();
   const fits=[add,status].every(el=>{const box=el.getBoundingClientRect();return !el.disabled&&box.height>=44&&box.width>=44&&box.left>=0&&box.right<=innerWidth+1
    &&(home?box.bottom<=host.top+1:box.top>=host.top-1&&box.bottom<=host.bottom+1)
    &&el.scrollWidth<=el.clientWidth+1&&el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));});
   return {fits,top:r.top,recognizable:/Água/.test(home?add.innerText:container.innerText)&&add.innerText.includes('+700 mL')&&status.getAttribute('aria-controls')==='quickWaterPanel'};
  },home);
  const m=await measure();
  assert.ok(m.fits&&m.recognizable&&m.top>=(installed?47:0),engine+' '+route+' water controls must be visible and tappable '+JSON.stringify(m));
  await page.screenshot({path:dir+'/'+engine+'-'+route+'-390-'+(installed?'app':'browser')+'.png'});
  await page.evaluate(()=>document.querySelector('#screenHost').scrollTo({top:600,behavior:'instant'}));
  if(home)assert.deepEqual(await measure(),m,'pinned action stays in the first row when scrolling');
  else{
   assert.equal(await page.locator('#quickWater').isVisible(),false,'no duplicate appears on scroll');
   assert.equal(await page.locator('[data-card-water="700"]:visible,[data-quick-add="700"]:visible').count(),1);
   await page.evaluate(()=>document.querySelector('#screenHost').scrollTo({top:0,behavior:'instant'}));
   assert.deepEqual(await measure(),m,'the only water card is still reachable on return');
  }
  results.push({engine,installed,width:390,route,water:true,safeTop:m.top});
 }
 if(override)await override.evaluate(el=>el.remove());

}
for(const [engine,type] of [['chromium',chromium],['webkit',webkit]]){
 const browser=await type.launch({headless:true});
 try{
  for(const [width,height] of [[320,740],[393,650],[1536,864]]){
   const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'}),page=await context.newPage(),blocked=[],errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await context.route('**/*',route=>{const r=route.request(),u=new URL(r.url());if(u.hostname==='cdn.jsdelivr.net'&&['/npm/@supabase/supabase-js@2','/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js'].includes(u.pathname))return route.fulfill({contentType:'application/javascript',body:signedOut});if(u.origin===origin.origin&&['GET','HEAD'].includes(r.method()))return route.continue();blocked.push({method:r.method(),origin:u.origin});return route.abort();});
   await page.goto(base);await page.locator('#login:not(.hidden)').waitFor();
   const manifest=await page.evaluate(async()=>{const url=document.querySelector('link[rel="manifest"]').href;return {url,data:await(await fetch(url)).json()};});
   assert.equal(new URL(manifest.data.start_url,manifest.url).href,base+'#hoje');assert.equal(new URL(manifest.data.start_url,manifest.url).search,'');assert.equal(manifest.data.display,'standalone');
   await page.locator('#email').fill('synthetic-unsaved@example.invalid');await page.locator('#login [data-health-install]').click();assert.ok(await page.locator('#healthInstallGuide').isVisible());
   assert.match(await page.locator('#healthInstallGuide').innerText(),/Safari.*Compartilhar.*Adicionar à Tela de Início.*Abrir como App da Web/s);await fit(page);
   const icon=await page.locator('#healthInstallGuide img').evaluate(async image=>{await image.decode();return {width:image.naturalWidth,height:image.naturalHeight,src:image.currentSrc,apple:document.querySelector('link[rel="apple-touch-icon"]').href};});
   assert.equal(icon.width,180);assert.equal(icon.height,180);assert.equal(icon.src,icon.apple);assert.equal(new URL(icon.src).searchParams.get('v'),'heart-pulse-20261029','the new health icon loads in the actual installation guide');
   await page.screenshot({path:`${dir}/${engine}-${width}-guide.png`});await page.locator('[data-health-install-close]').click();assert.equal(await page.locator('#email').inputValue(),'synthetic-unsaved@example.invalid');assert.equal(await page.locator('#healthInstallGuide').isVisible(),false);
   assert.deepEqual(await page.evaluate(()=>window.__pwaWrites),[]);assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);results.push({engine,width,height,guide:true,stableStart:true,zeroWrites:true});await context.close();
  }
  // The installed-display layout and More action run through normal app routing.
  for(const installed of [false,true]){
   const f=makeDashboardFixture(),sdk=sourceWindowService(languageDatabase(f.data),{connectionStatusReads:true}),context=await browser.newContext({viewport:{width:393,height:650},serviceWorkers:'block'}),page=await context.newPage();
   if(installed)await context.addInitScript(()=>Object.defineProperty(navigator,'standalone',{get:()=>true}));
   await context.route('**/*',route=>{const r=route.request(),u=new URL(r.url());if(u.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'application/javascript',body:sdk});if(u.origin===origin.origin&&['GET','HEAD'].includes(r.method()))return route.continue();return route.abort();});
   await page.clock.setFixedTime(new Date(f.today+'T15:00:00Z'));await page.goto(base+'#hoje');
   await page.locator('[data-week-pane="legacy"]').waitFor();
   const water=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),session=await water.newPage();
   if(installed)await water.addInitScript(()=>Object.defineProperty(navigator,'standalone',{get:()=>true}));
   const diary=reviewService({...languageDatabase(f.data),health_water_diary:[],health_meal_diary:[]});
   await water.route('**/*',route=>{
    const r=route.request(),u=new URL(r.url());
    if(u.hostname==='cdn.jsdelivr.net'&&r.method()==='GET')return route.fulfill({contentType:'application/javascript',body:diary});
    if(u.origin===origin.origin&&r.method()==='GET')return route.continue();
    return route.abort();
   });
   await session.clock.setFixedTime(new Date(f.today+'T15:00:00Z'));
   await session.goto(base+'#hoje');
   await verifyWater(session,engine,installed);
   assert.deepEqual(await session.evaluate(()=>[...window.__reviewWrites,...window.__reviewDenied]),[]);
   await water.close();
   if(engine==='chromium'&&!installed)await checkBrowserInset(page);
   await page.locator('[data-week-pane="legacy"]').click();
   await page.evaluate(async()=>{const {state}=await import('./src/core.js'),{isRouteReady}=await import('./src/data-layer.js');window.__languageApp={state,isRouteReady};});
   await page.waitForFunction(consumerRouteSettled,{route:'hoje',selector:'[data-health-dashboard]'});
   assert.equal(await page.locator('[data-dashboard-card]').count(),7);
   await page.locator('#mobileNav [data-route="mais"]').click();await page.locator('#moreSheet:not(.hidden)').waitFor();
   assert.equal(await page.locator('#moreSheet [data-health-install]').count(),0);
   assert.equal(await page.locator('#moreSheet [data-route]').count(),5);
   if(!installed){
    await page.locator('#moreSheet [data-route="dados"]').click();
    await page.locator('#screenHost [data-health-install]').click();
    await fit(page);await page.locator('[data-health-install-close]').click();
    if(engine==='chromium')await checkBrowserInset(page);
   }
   else{
    assert.equal(await page.locator('#dataInstallHelp').isVisible(),false);
    await page.locator('#closeMore').click();await page.addStyleTag({content:':root{--health-safe-top:38px;--health-safe-bottom:24px;--health-safe-left:12px;--health-safe-right:12px}body[data-product-route="hoje"] #screenHost{padding-top:44px!important}'});
    const layout=await page.evaluate(()=>{const header=document.querySelector('.topbar'),host=document.querySelector('#screenHost'),nav=document.querySelector('#mobileNav');return {top:parseFloat(getComputedStyle(document.querySelector('#app')).paddingTop),headerBottom:header.getBoundingClientRect().bottom,hostTop:host.getBoundingClientRect().top,hostBottom:host.getBoundingClientRect().bottom,navTop:nav.getBoundingClientRect().top,navBottom:nav.getBoundingClientRect().bottom,navHeight:nav.getBoundingClientRect().height,hostPadding:parseFloat(getComputedStyle(host).paddingTop)};});
    assert.ok(layout.top>=38,'installed shell reserves the simulated status area');assert.ok(layout.hostTop>=38,'the cockpit begins below the simulated status area even with a hidden header');assert.ok(layout.headerBottom<=layout.hostTop+1,'header does not cover the cockpit');assert.ok(layout.hostBottom<=layout.navTop+1,'navigation does not cover content');assert.ok(layout.navBottom<=650.5,'the home indicator inset stays within the installed viewport');assert.ok(layout.navHeight>=84,'bottom inset has its own grid space');assert.equal(layout.hostPadding,6,'legacy Home safe-area padding is not counted twice');
    await fit(page);await page.screenshot({path:`${dir}/${engine}-standalone-safe-area.png`});
    await page.locator('#mobileNav [data-route="treinos"]').click();await page.waitForFunction(consumerRouteSettled,{route:'treinos',selector:'.ltsRefTrainPrimaryTabs'});
    const detailFrame=await page.evaluate(()=>{const host=document.querySelector('#screenHost').getBoundingClientRect(),nav=document.querySelector('#mobileNav').getBoundingClientRect();return {bottom:nav.bottom,hostBottom:host.bottom,navTop:nav.top};});assert.ok(detailFrame.bottom<=650.5&&detailFrame.hostBottom<=detailFrame.navTop+1,'detail routes retain a visible bottom navigation');await fit(page);
   }
   assert.deepEqual(await page.evaluate(()=>window.__historyQA.writes),[]);results.push({engine,installed,actualRoutes:true,safeArea:installed,zeroWrites:true});await context.close();
  }
 }finally{await browser.close();}
}
// An actual worker sees a real loopback-server outage, independent of browser offline emulation.
let serverOffline=false,servedBuild=current,serverFailures=0,coldRequests=0,staleHome=false;
const appDirectory=fileURLToPath(new URL('../',import.meta.url));
const server=createServer((request,response)=>{
 const url=new URL(request.url,'http://127.0.0.1');
 if(serverOffline&&url.pathname==='/v2/'){serverFailures++;request.socket.destroy();return;}
 if(url.pathname==='/v2/'&&url.searchParams.has('health_shell'))coldRequests++;
 const file=path.resolve(appDirectory,'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(appDirectory)||!url.pathname.startsWith('/v2/')){response.writeHead(404);response.end();return;}
 try{
  const target=statSync(file).isDirectory()?path.join(file,'index.html'):file;
  const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png'};
  let body=readFileSync(target);
  if(url.pathname==='/v2/'){
   const stale=staleHome&&!url.searchParams.has('health_shell')&&!url.searchParams.has('health_refresh');
   body=Buffer.from(body.toString().replaceAll(current,stale?previous:servedBuild));
  }
  response.writeHead(200,{'Content-Type':types[path.extname(target)]||'application/octet-stream','Cache-Control':'no-store'});response.end(body);
 }catch{response.writeHead(404);response.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const lifecycleBase=`http://127.0.0.1:${server.address().port}/v2/`,lifecycleOrigin=new URL(lifecycleBase).origin;
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:393,height:650},serviceWorkers:'allow'}),page=await context.newPage();let navigations=0;
 await context.addInitScript(()=>Object.defineProperty(navigator,'standalone',{get:()=>true}));
 await context.route('**/*',route=>{const r=route.request(),u=new URL(r.url());if(u.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'application/javascript',body:signedOut});if(u.origin===lifecycleOrigin&&['GET','HEAD'].includes(r.method()))return route.continue();return route.abort();});
 await page.goto(lifecycleBase+'manifest.webmanifest');await page.evaluate(async()=>{await(await caches.open('lts-health-shell-synthetic-old')).put('./old-shell',new Response('old synthetic shell'));await(await caches.open('lts-wealth-sentinel')).put('./wealth-sentinel',new Response('unrelated synthetic app'));localStorage.setItem('synthetic-auth-sentinel','preserve');});
 page.on('request',request=>{if(request.isNavigationRequest())navigations++;});await page.goto(lifecycleBase);await page.locator('#login:not(.hidden)').waitFor();
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;return true;});await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
 assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller.scriptURL),lifecycleBase+'sw.js?v='+current);
 assert.deepEqual(await page.evaluate(()=>caches.keys()),['lts-wealth-sentinel']);assert.equal(await page.evaluate(()=>localStorage.getItem('synthetic-auth-sentinel')),'preserve');
 serverOffline=true;const offlineResponse=await page.goto(lifecycleBase+'?offline-check=1',{waitUntil:'domcontentloaded'});
 assert.equal(offlineResponse.status(),503);assert.equal(offlineResponse.fromServiceWorker(),true);assert.ok(serverFailures>0,'the server actually rejected the worker network request');
 assert.match(await page.locator('h1').innerText(),/sem conexão/);assert.equal(await page.locator('[data-health-dashboard]').count(),0);await page.screenshot({path:`${dir}/offline.png`});
 serverOffline=false;await page.goto(lifecycleBase);await page.locator('#login:not(.hidden)').waitFor();await page.locator('#email').fill('synthetic-unsaved@example.invalid');await page.waitForLoadState('networkidle');const count=navigations;
 servedBuild=previous;await page.clock.setFixedTime(new Date(Date.now()+120000));await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.waitForLoadState('networkidle');assert.equal(await page.locator('#healthAppUpdate').isVisible(),false,'a stale response is not offered as an update');
 servedBuild=next;await page.clock.setFixedTime(new Date(Date.now()+240000));await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.locator('#healthAppUpdate:not([hidden])').waitFor();
 assert.equal(navigations,count,'an update does not reload an unfinished form');assert.equal(await page.locator('#email').inputValue(),'synthetic-unsaved@example.invalid');
 await page.screenshot({path:`${dir}/update-available.png`});await page.locator('[data-health-update]').click();await page.waitForFunction(expected=>document.querySelector('meta[name="lts-build"]')?.content===expected,next);await page.locator('#login:not(.hidden)').waitFor();
 await page.waitForFunction(()=>!location.search&&document.documentElement.dataset.healthDisplay==='standalone');
 assert.equal(await page.locator('#healthAppUpdate').isVisible(),false);assert.equal(new URL(page.url()).search,'','reopening uses a stable URL');assert.equal(await page.evaluate(()=>localStorage.getItem('synthetic-auth-sentinel')),'preserve');assert.deepEqual(await page.evaluate(()=>window.__pwaWrites),[]);
 const newest=next.replace(/\.(\d+)$/,(_,n)=>'.'+(Number(n)+1));
 const coldCount=coldRequests;
 staleHome=true;
 await page.goto(lifecycleBase+'#nutricao');
 await page.reload();
 await page.locator('#login:not(.hidden)').waitFor();
 await page.waitForLoadState('networkidle');
 assert.equal(await page.locator('meta[name="lts-build"]').getAttribute('content'),next,'new navigation bypasses stale unversioned HTML');
 assert.ok(coldRequests>coldCount,'worker always asks for fresh shell HTML');
 const beforeUpgrade=navigations;
 servedBuild=newest;
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await page.waitForFunction(expected=>document.querySelector('meta[name="lts-build"]')?.content===expected,newest);
 await page.locator('#login:not(.hidden)').waitFor();
 await page.waitForLoadState('networkidle');
 assert.equal(new URL(page.url()).search,'','upgrade leaves no version pin');
 assert.equal(navigations,beforeUpgrade+1,'one automatic upgrade on a clean resume, without a loop');
 assert.equal(await page.evaluate(()=>localStorage.getItem('synthetic-auth-sentinel')),'preserve');
 assert.deepEqual(await page.evaluate(()=>window.__pwaWrites),[]);
 assert.deepEqual(await page.evaluate(()=>caches.keys()),['lts-wealth-sentinel']);
 results.push({engine:'chromium',actualServiceWorker:true,otherAppCachePreserved:true,sessionSentinelPreserved:true,realServerOutage:true,offlineReconnect:true,autoUpdateOnIdleResume:true,updatedWithoutReinstall:true,unfinishedFormRequiresExplicitAction:true,stableUrl:true,zeroWrites:true});await context.close();
}finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));writeFileSync(dir+'/results.json',JSON.stringify(results,null,2));}
console.log('Home Screen story passed: Chromium/WebKit guide, mobile/desktop, normal routing, simulated standalone safe areas, actual network-only worker, preserved other-app cache/session sentinel, real server outage/reconnect, water on both 390px routes, idle auto-update and protected edits with no writes.');
