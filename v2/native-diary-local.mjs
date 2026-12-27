// Test the packaged UI on a local, isolated origin. Only the session handshake
// is substituted. This entry point cannot reach an external database.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {protectHealthRecords,verifyNativeDiaryMobile} from './native-diary-auth.mjs';
const {webkit,chromium,devices}=createRequire(import.meta.url)('playwright');
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const root=path.resolve(process.argv[2]);
const base='http://localhost:17266/v2/';
const build=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/name="lts-build" content="([^"]+)"/)[1];
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined});
try{
  const context=await browser.newContext({...devices['iPhone 13'],timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
  context.setDefaultTimeout(15000);
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.protocol==='blob:'&&url.origin===new URL(base).origin)return route.continue();
    if(!url.href.startsWith(base))return route.abort();
    const file=path.join(root,url.pathname.slice(4)||'index.html');
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
    if(file.endsWith('supabase.js')){
      const mock=`
        globalThis.supabase={createClient:((create)=>(url,key)=>{
          const client=create(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
          client.auth.getSession=async()=>({data:{session:{user:{id:'synthetic-user',email:'synthetic@example.invalid'},access_token:'test-only'}}});
          client.auth.onAuthStateChange=()=>({data:{subscription:{unsubscribe(){}}}});
          return client;
        })(globalThis.supabase.createClient)};
      `;
      return route.fulfill({body:fs.readFileSync(file,'utf8')+';'+mock,contentType:'application/javascript'});
    }
    return route.fulfill({path:file});
  });
  await protectHealthRecords(context);
  await verifyNativeDiaryMobile(context,base,build);
}finally{await browser.close();}

// Exercise reference confirmation only in the fully synthetic local service.
console.log('Checking diary and P1 route widths for',build,'on',engine.name());
await import('./ux-p0-browser.mjs');

// The search regression runs with an ephemeral mock and local browser interception only.
await import('./meal-pilot/meal-fast-browser.mjs');
