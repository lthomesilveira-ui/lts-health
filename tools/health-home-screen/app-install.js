// Home Screen shell only. It never imports the health client or reads sessions.
// Resolve the app scope from the page even when this module is bundled under release/.
const root=new URL('./',document.baseURI);
const build=document.querySelector('meta[name="lts-build"]')?.content;
const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const mode=()=>{document.documentElement.dataset.healthDisplay=standalone()?'standalone':'browser';};
mode();window.matchMedia('(display-mode: standalone)').addEventListener?.('change',mode);
const guide=document.getElementById('healthInstallGuide');
for(const button of document.querySelectorAll('[data-health-install]'))button.addEventListener('click',()=>guide?.showModal());
document.querySelector('[data-health-install-close]')?.addEventListener('click',()=>guide?.close());
const update=document.getElementById('healthAppUpdate');
const version=/^health-integrated-(\d{8})\.(\d+)$/;
const opened=new URL(location.href),attempted=opened.searchParams.get('health_upgrade');
if(version.test(attempted||'')){
  // A failed rollout can serve old HTML even on a fresh request. Try once
  // per build and keep the stable install URL, the route and the app state.
  opened.searchParams.delete('health_upgrade');
  history.replaceState(history.state,'',opened.href);
}
let lastCheck=-Infinity,checking=false,offered=null,later=null,navigating=false;
function newerBuild(value){
  const a=version.exec(value||''),b=version.exec(build||'');
  return Boolean(a&&b&&(Number(a[1])>Number(b[1])||a[1]===b[1]&&Number(a[2])>Number(b[2])));
}
// Leave callback links, test scopes and unknown query parameters alone.
function appPage(){
  const u=new URL(location.href);
  return (!u.hash||/^#[a-z]+$/i.test(u.hash))&&(!u.search||u.search==='?quick=water');
}
const edited=new WeakSet();
for(const name of ['input','change'])document.addEventListener(name,e=>edited.add(e.target),true);
let holdUntil=0;
for(const name of ['pointerdown','keydown','submit','click'])document.addEventListener(name,()=>{
  holdUntil=performance.now()+6000;
},true);
function activeTask(){
  if(document.querySelector('dialog[open],#entryModal:not(.hidden),#moreSheet:not(.hidden),#quickWaterNotice:not([hidden]),[aria-busy=true],#confirmReferences button:disabled,[data-register-protocol]:disabled'))return true;
  return [...document.querySelectorAll('input,select,textarea,[contenteditable=true]')].some(field=>
    edited.has(field)||field===document.activeElement&&field.matches(':focus')&&field.getClientRects().length||
    field.matches('input[type=email],input[type=password],input[type=file]')&&field.value);
}
function upgrade(){
  if(!offered||navigating||document.hidden||!navigator.onLine||!appPage())return;
  const u=new URL(location.href);
  u.searchParams.set('health_upgrade',offered);
  navigating=true;
  location.replace(u.href);
}
document.querySelector('[data-health-update]')?.addEventListener('click',upgrade);
document.querySelector('[data-health-update-later]')?.addEventListener('click',()=>{
  later=offered;update.hidden=true;
});
async function checkVersion(force=false){
  if(!navigator.onLine||document.hidden||navigating||checking||!appPage()||(!force&&Date.now()-lastCheck<60000))return;
  checking=true;lastCheck=Date.now();
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000);
  try{
    const url=new URL('./',root);url.searchParams.set('health_refresh',String(Date.now()));
    const response=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal});
    if(!response.ok)return;
    const text=await response.text();
    const latest=text.match(/<meta name="lts-build" content="(health-integrated-\d{8}\.\d+)"/)?.[1];
    if(!newerBuild(latest)||latest===later||document.hidden||!appPage())return;
    offered=latest;
    // Only installed, idle apps flip builds automatically. Do not interrupt
    // callbacks, uploads, edits, explicit confirmations or the water undo.
    if(standalone()&&latest!==attempted&&performance.now()>=holdUntil&&!activeTask()){
      upgrade();
    }else if(update){
      update.hidden=false;
    }
  }catch{}finally{clearTimeout(timer);checking=false;}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkVersion(standalone());});
window.addEventListener('pageshow',event=>{if(event.persisted)void checkVersion(true);});
window.addEventListener('online',()=>void checkVersion(true));
if(standalone())void checkVersion(true);
if(isSecureContext&&'serviceWorker' in navigator&&!new URL(location.href).searchParams.has('fixture')){
  if(standalone())navigator.serviceWorker.addEventListener('controllerchange',()=>void checkVersion());
  // Only the Health legacy registration is retired; other apps are untouched.
  navigator.serviceWorker.getRegistrations().then(registrations=>{
    const oldScope=new URL('../',root).href;
    for(const registration of registrations)if(registration.scope===oldScope)registration.update().catch(()=>{});
  }).catch(()=>{});
  // Re-register on the same scope but a new script URL for each build.
  // A browser may postpone rechecking a worker at an unchanged URL.
  const worker=new URL('sw.js',root);
  if(version.test(build))worker.searchParams.set('v',build);
  navigator.serviceWorker.register(worker,{scope:root.pathname,updateViaCache:'none'}).catch(()=>{});
}
