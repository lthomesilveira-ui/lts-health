// Disposable owner and storage. No request can write through to the network.
// --published gets the deployed assets, substituting only the data transport.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';

const live=process.argv.includes('--published');
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17523/v2/';
const src=fileURLToPath(new URL('./',import.meta.url)),root=path.resolve(process.env.LTS_MEAL_BUILD||src);
const build=(await readFile(path.join(src,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const dir=process.env.LTS_TEST_CAPTURE;
if(dir)await mkdir(dir,{recursive:true});
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const width=390,height=844,now='2027-01-01T12:00:00-03:00',timezoneId='America/Sao_Paulo';
const report={build,base,engine:engine.name(),width,height,now,timezoneId,synthetic:true,errors:[],blocked:[],checks:[]};
const today='2027-01-01',a='2026-12-31',b='2026-12-30',old='2026-03-15';
// Lose the response after the first create and first move. A retry must read
// back the same record, with no second insert or date change.
function install(){
 const user='synthetic-review-user',client=window.supabase.createClient(),from=client.from.bind(client);
 const key='synthetic-water-history';
 const db=JSON.parse(localStorage.getItem(key)||'null')||{records:window.__reviewDb.health_water_diary,requests:[],lost:[]};
 const rows=window.__reviewDb.health_water_diary=db.records;
 window.__sampleWater=db;
 const deny=reason=>{window.__reviewDenied.push(reason);throw Error(reason);};
 const save=(operation,row)=>{
   db.requests.push([operation,row.entry_date,row.volume_ml]);
   const lose=['add','move'].includes(operation)&&!db.lost.includes(operation);
   if(lose)db.lost.push(operation);
   localStorage.setItem(key,JSON.stringify(db));
   return lose?{error:{message:'Synthetic response lost'}}:{error:null,data:{entry_id:row.entry_id}};
 };
 client.from=table=>{
   const q=from(table);
   if(table!=='health_water_diary')return q;
   q.upsert=(row,opts)=>({abortSignal:async()=>{
     if(row.scope!=='live'||row.user_id!==user||row.kind!=='drink'||!opts.ignoreDuplicates||opts.onConflict!=='user_id,scope,entry_id')return deny('bad insert');
     if(!rows.some(r=>r.entry_id===row.entry_id))rows.unshift({...row,created_at:new Date().toISOString()});
     return save('add',row);
   }});
   q.update=patch=>{
     if(Object.keys(patch).some(k=>!['volume_ml','entry_date'].includes(k)))return deny('unexpected field');
     q.single=()=>({abortSignal:async()=>{
       const match=(await q).data;
       if(match.length!==1||match[0].user_id!==user||match[0].kind!=='drink')return deny('missing or duplicate source');
       Object.assign(match[0],patch);
       return save(patch.entry_date?'move':'edit',match[0]);
     }});
     return q;
   };
   return q;
 };
 window.supabase.createClient=()=>client;
}
const row=(entry_id,entry_date,volume_ml)=>({entry_id,entry_date,volume_ml,kind:'drink',user_id:'synthetic-review-user',scope:'live',created_at:entry_date+'T16:00:00Z'});
const sdk=reviewService({health_personal_goals:[{effective_from:'2026-01-01',water_ml:3200}],health_daily_nutrition:[],health_water_diary:[row('alpha',a,450),row('beta',b,300),row('gamma',old,150)]})+';('+install.toString()+')();';
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
const context=await browser.newContext({...devices['iPhone 13'],locale:'pt-BR',timezoneId,serviceWorkers:'block',viewport:{width,height},screen:{width,height}});
await context.route('**/*',async route=>{
 const req=route.request(),u=new URL(req.url());
 if(req.method()==='GET'){
   if(u.pathname.endsWith('/supabase.js')&&(u.href.startsWith(base)||u.origin==='https://cdn.jsdelivr.net'))
    return route.fulfill({body:sdk,contentType:'application/javascript',headers:{'cache-control':'no-store'}});
   if(u.href.startsWith(base)){
    if(live)return route.continue();
    const file=path.resolve(root,u.pathname.slice(4)||'index.html');
    if(file.startsWith(root+path.sep))return route.fulfill({path:file});
   }
 }
 report.blocked.push(req.method()+' '+u.pathname);return route.abort();
});
const page=await context.newPage();
page.setDefaultTimeout(16000);
page.on('pageerror',e=>report.errors.push(e.message));
await page.clock.setFixedTime(new Date(now));
const shot=async name=>{if(dir)await page.screenshot({path:path.join(dir,name+'.png'),scale:'css',animations:'disabled'});};
const calendar=page.locator('[data-diary-date]');
const journal=page.locator('.wkWater[data-water-journal]').first();
const day=async (date,navigate=true)=>{
 if(navigate&&await calendar.inputValue()!==date)await calendar.fill(date);
 await page.locator('[data-water-journal="'+date+'"] [data-water-value="250"]:enabled').waitFor();
 assert.equal(await calendar.inputValue(),date);
};
const total=async(date,value)=>{
 await page.waitForFunction(([d,v])=>document.querySelector('[data-water-journal="'+d+'"] .wkWaterHead strong')?.textContent.trim().split(/\s/)[0].replace(/\D/g,'')===String(v),[date,value]);
 report.checks.push([date,value]);
};
const openJournal=async()=>{
 const details=journal.locator('details').first();
 if(!await details.evaluate(node=>node.open))await details.locator('summary').first().tap();
 await journal.locator('[data-water-action="custom"]:enabled').waitFor();
};
const retry=async()=>{
 await journal.locator('[data-water-action="retry"]').tap();
 await journal.locator('[data-water-value="250"]:enabled').waitFor();
};
const seen=async()=>page.evaluate(()=>window.__sampleWater);
const edit=value=>journal.locator('.wkDrink').filter({has:page.locator('input[type=number][value="'+value+'"]')});
try{
 await page.goto(base+'#hoje',{timeout:60000});
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await day(today,false);
 await page.locator('[data-diary-step="-1"]').tap();
 await day(a,false);await total(a,450);
 assert.equal(await journal.locator('[data-bottle-plan]').count(),0);
 await page.locator('#quickWater [data-quick-open]').tap();
 const q=page.locator('#quickWaterPanel');
 assert.equal(await q.locator('[data-quick-date]').inputValue(),a);
 await q.locator('[data-quick-volume]').fill('360');
 await shot('agua-atalho');
 await q.locator('[data-quick-close]').tap();
 assert.equal((await seen()).requests.length,0);
 await openJournal();
 assert.equal(await journal.locator('button.wkUndo').isVisible(),false);
 const targets=await journal.locator('.wkWaterPresets button, summary, .wkWaterEdit input, .wkWaterEdit button').evaluateAll(elements=>elements.map(el=>{
   const r=el.getBoundingClientRect();
   return [r.x,r.width,r.height,r.right];
 }));
 assert.ok(targets.length>=9&&targets.every(([x,w,h,end])=>x>=0&&w>=44&&h>=44&&end<=390),JSON.stringify(targets));
 const input=journal.locator('[data-water-draft^="new-"]'),date=journal.locator('[data-water-draft^="day-new-"]');
 assert.equal(await date.inputValue(),a);
 assert.equal(await date.getAttribute('max'),today);
 await input.fill('360');
 await page.evaluate(()=>document.fonts.ready);
 await date.evaluate(node=>node.closest('details').scrollIntoView({block:'center',behavior:'instant'}));
 await shot('agua-cadastro');
 await journal.locator('[data-water-action="custom"]').tap();
 await journal.locator('[data-water-action="retry"]').waitFor();
 assert.equal((await seen()).records.length,4);
 await retry();await total(a,810);
 await openJournal();
 const saved=edit(360);
 assert.equal(await saved.locator('[data-water-day]').inputValue(),a);
 await saved.locator('input[type=number]').fill('420');
 await saved.locator('[data-water-action="correct"]').tap();
 await total(a,870);
 const changed=edit(420);
 await changed.locator('[data-water-day]').fill(b);
 await changed.locator('[data-water-day]').blur();
 await changed.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
 await shot('agua-edicao');
 await changed.locator('[data-water-action="correct"]').tap();
 await retry();
 await total(a,450);
 assert.equal(await calendar.inputValue(),a);
 await day(b);await total(b,720);
 await page.reload({timeout:60000});await day(b,false);await total(b,720);
 await page.locator('[data-diary-step="1"]').tap();await day(a,false);await total(a,450);
 await day(old);await total(old,150);
 assert.equal(await journal.locator('[data-bottle-plan]').count(),0);
 await journal.locator('[data-water-value="250"]:enabled').tap();
 await total(old,400);
 await page.locator('#quickWater [data-quick-open]').tap();
 assert.equal(await q.locator('[data-quick-date]').inputValue(),old);
 await q.locator('[data-quick-date]').fill(a);
 await q.locator('[data-quick-volume]').fill('325');
 await q.locator('[data-quick-save]:enabled').tap();
 await q.waitFor({state:'hidden'});
 await page.waitForFunction(()=>window.__sampleWater.records.length===6);
 await page.reload({timeout:60000});await day(a);await total(a,775);
 await day(b);await total(b,720);await day(old);await total(old,400);
 const db=await seen();
 assert.equal(new Set(db.records.map(r=>r.entry_id)).size,6);
 assert.equal(db.records.filter(r=>r.entry_date===today).length,0);
 assert.deepEqual(db.lost,['add','move']);
 assert.deepEqual(db.requests,[['add',a,360],['edit',a,420],['move',b,420],['add',old,250],['add',a,325]]);
 assert.deepEqual(await page.evaluate(()=>window.__reviewDenied),[]);
 assert.deepEqual(report.blocked,[]);assert.deepEqual(report.errors,[]);
 Object.assign(report,{syntheticWrites:db.requests,lostResponses:db.lost,realWrites:0,persistence:true});
 console.log(JSON.stringify(report));
 if(dir)await writeFile(path.join(dir,'water.json'),JSON.stringify(report,null,2));
}catch(error){
 await shot('agua-falha').catch(()=>{});
 console.error(report,await page.locator('body').innerText().then(s=>s.slice(0,900)).catch(()=>''));throw error;
}finally{await browser.close();}
