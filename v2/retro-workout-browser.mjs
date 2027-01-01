// Exercise the deployed entry, editing and navigation code with a synthetic
// transport in a disposable context. No network request can modify an account.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium,webkit,devices} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';

const live=process.argv.includes('--published');
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17549/v2/';
const src=fileURLToPath(new URL('./',import.meta.url)),root=path.resolve(process.env.LTS_MEAL_BUILD||src);
const dir=process.env.LTS_TEST_CAPTURE;
if(dir)await mkdir(dir,{recursive:true});
const build=(await readFile(path.join(src,'index.html'),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const width=390,height=844,now='2027-01-01T12:00:00-03:00',timezoneId='America/Sao_Paulo';
const log={build,base,engine:engine.name(),width,height,now,timezoneId,synthetic:true,errors:[],blocked:[]};
function fakeWorkoutLedger(){
 const st=window.__reviewDb,client=window.supabase.createClient();
 const key='qa-workout-day';
 Object.assign(st,JSON.parse(localStorage.getItem(key)||'{}'));
 const save=()=>{
  localStorage.setItem(key,JSON.stringify(st));
  if(window.dropReply){window.dropReply=false;return true;}
  return false;
 };
 const canonical={is_canonical:true,record_status:'validated',source:'Diário'};
 const fail=message=>({data:null,error:{message}});
 window.attempts=[];
 const standard=client.rpc;
 client.rpc=async(name,params)=>{
  if(name==='health_log_structured_workout'){
   const p=params.p_payload,id='manual-structured:'+p.entry_id;
   window.attempts.push({name,id,params});
   const existing=st.health_workouts.find(w=>w.source_record_id===id);
   if(existing&&existing.testFingerprint!==JSON.stringify(p))return fail('workout_entry_changed');
   if(!existing){
    const {workout_date,location,workout_type,start_clock}=p;
    st.health_workouts.push({...canonical,source_record_id:id,workout_date,location,workout_type,reported_start_clock:start_clock,testFingerprint:JSON.stringify(p)});
    for(const [i,e] of p.exercises.entries()){
     const ex=id+':ex:0'+(i+1);
     const child={workout_source_record_id:id,workout_date};
     st.health_workout_exercises.push({...child,source_record_id:ex,order_index:i+1,exercise:e.name});
     e.sets.forEach((s,j)=>st.health_workout_sets.push({...child,...s,source_record_id:id+':set:0'+(i+1)+':0'+(j+1),
       exercise_source_record_id:ex,reps_numeric:s.reps,set_index:j+1}));
    }
   }
   return save()?fail('lost_response'):{data:{ok:true,source_record_id:id},error:null};
  }
  if(name==='health_edit_session_day'){
   const {p_workout_id:id,p_before:before,p_after:after}=params;
   window.attempts.push({name,id,params});
   const row=st.health_workouts.find(w=>w.source_record_id===id);
   const matches=p=>row&&Object.keys(p).every(k=>row[k]===p[k]);
   if(!matches(before)&&!matches(after))return fail('session_changed');
   Object.assign(row,after);
   for(const c of [...st.health_workout_exercises,...st.health_workout_sets]){
    if(c.workout_source_record_id===id)c.workout_date=after.workout_date;
   }
   return save()?fail('lost_response'):{data:{ok:true,source_record_id:id,...after},error:null};
  }
  return standard(name,params);
 };
 window.supabase.createClient=()=>client;
}
const sdk=reviewService({health_workouts:[],health_workout_exercises:[],health_workout_sets:[]})+';('+fakeWorkoutLedger.toString()+')();';
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId,serviceWorkers:'block'});
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()==='GET'){
  if(url.pathname.endsWith('/supabase.js')&&(url.href.startsWith(base)||url.origin==='https://cdn.jsdelivr.net'))
   return route.fulfill({body:sdk,contentType:'application/javascript',headers:{'cache-control':'no-store'}});
  if(url.href.startsWith(base)){
   if(live)return route.continue();
   const file=path.resolve(root,url.pathname.slice(4)||'index.html');
   if(file.startsWith(root+path.sep))return route.fulfill({path:file});
  }
 }
 log.blocked.push(req.method()+' '+url.pathname);return route.abort();
});
const page=await context.newPage();
page.setDefaultTimeout(15000);
page.on('pageerror',e=>log.errors.push(e.message));
await page.clock.setFixedTime(new Date(now));
const shot=async name=>{
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 if(dir)await page.screenshot({path:path.join(dir,name+'.png'),scale:'css',animations:'disabled'});
};
const day=page.locator('[data-diary-date]'),previous=page.locator('[data-diary-step="-1"]'),next=page.locator('[data-diary-step="1"]');
const expectDay=async date=>{
 await page.waitForFunction(want=>document.querySelector('[data-diary-date]')?.value===want,date);
};
const selectDay=async date=>{await day.fill(date);await expectDay(date);};
const expectCount=async n=>{
 await page.waitForFunction(count=>document.querySelector('[data-day-total="workouts"]')?.textContent===String(count),n);
 assert.equal(await page.locator('.diaryWorkout').count(),n);
};
const editor=page.locator('#sessionEditor');
const editing=page.locator('[data-edit-session]:not([data-edit-drop])').first();
const form=page.locator('#workoutEntryForm'),create=page.locator('#screenHost [data-entry="workout"]').first();
const dateField=node=>node.locator('[name="workout_date"]'),clock=node=>node.locator('[name="start_clock"]');
const closeEdit=async()=>{await editor.locator('[data-cancel]').tap();await editor.waitFor({state:'detached'});};
const inspect=async (date,time,location)=>{
 const rows=await page.evaluate(()=>['health_workouts','health_workout_exercises','health_workout_sets'].map(k=>window.__reviewDb[k]));
 assert.deepEqual(rows.map(rs=>rs.map(r=>r.workout_date)),[[date],[date],[date]]);
 const [w]=rows[0];assert.equal(w.reported_start_clock,time);assert.equal(w.location,location);
 assert.equal(rows[1][0].workout_source_record_id,w.source_record_id);
 assert.equal(rows[2][0].workout_source_record_id,w.source_record_id);
 assert.equal(rows[2][0].weight,20);assert.equal(rows[2][0].reps_numeric,8);
 assert.deepEqual(await page.evaluate(()=>window.__reviewDenied),[]);
};
const source='2026-12-31',destination='2026-12-30';
try{
 assert.equal((await page.goto(base+'#hoje',{timeout:60000})).status(),200);
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await expectDay('2027-01-01');
 await previous.tap();await expectDay(source);await expectCount(0);
 await create.tap();
 assert.equal(await dateField(form).inputValue(),source);
 assert.equal(await dateField(form).getAttribute('max'),'2027-01-01');
 await clock(form).fill('14:15');
 await form.locator('[name="location"]').fill('Academia de teste');
 await form.locator('[name="exercise_name"]').fill('Remada de teste');
 await form.locator('[name="weight"]').fill('20');await form.locator('[name="reps"]').fill('8');
 await page.evaluate(()=>{document.activeElement.blur();document.querySelector('#entryModal .entryPanel').scrollTop=0;});
 await shot('Treino-criar');
 assert.ok(await form.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await form.locator('[data-review-workout]').tap();
 assert.match(await form.locator('[data-workout-review]').innerText(),/31\/12\/2026.*14:15/);
 const save=form.locator('[type=submit]');
 await page.evaluate(()=>window.dropReply=true);await save.tap();
 await form.locator('#entryMsg').filter({hasText:'Não foi possível salvar'}).waitFor();
 await save.tap();await form.waitFor({state:'detached'});
 await expectDay(source);await editing.waitFor();await expectCount(1);
 await inspect(source,'14:15','Academia de teste');
 const attempts=await page.evaluate(()=>window.attempts);assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);
 await editing.tap();await editor.waitFor();
 assert.equal(await dateField(editor).inputValue(),source);assert.equal(await clock(editor).inputValue(),'14:15');
 await shot('Treino-editar');
 assert.ok(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await clock(editor).fill('14:45');
 await editor.locator('[name="place"]').fill('Academia Norte');
 await editor.locator('[type=submit]').tap();await editor.waitFor({state:'detached'});
 await inspect(source,'14:45','Academia Norte');
 await page.reload({timeout:60000});await day.waitFor();await selectDay(source);await expectCount(1);
 assert.match(await page.locator('.diaryWorkout').innerText(),/14:45.*Academia Norte/);
 await shot('Treino-dia');
 await editing.tap();
 assert.equal(await clock(editor).inputValue(),'14:45');assert.equal(await editor.locator('[name="place"]').inputValue(),'Academia Norte');
 await dateField(editor).fill(destination);await shot('Treino-mover');
 await page.evaluate(()=>window.dropReply=true);await editor.locator('[type=submit]').tap();
 await editor.locator('[role="alert"]').filter({hasText:'Atualize a sessão'}).waitFor();
 await editor.locator('[type=submit]').tap();await editor.waitFor({state:'detached'});
 const edits=await page.evaluate(()=>window.attempts);assert.equal(edits.length,2);assert.deepEqual(edits[0],edits[1]);
 await expectDay(source);await editing.waitFor({state:'detached'});await create.waitFor();await expectCount(0);
 await previous.tap();await expectDay(destination);await editing.waitFor();await expectCount(1);
 await next.tap();await expectDay(source);await editing.waitFor({state:'detached'});await expectCount(0);
 await page.reload({timeout:60000});await day.waitFor();await selectDay(destination);await expectCount(1);
 await editing.tap();assert.equal(await dateField(editor).inputValue(),destination);await shot('Treino-persistido');
 await closeEdit();await inspect(destination,'14:45','Academia Norte');
 assert.deepEqual(log.errors,[]);assert.deepEqual(log.blocked,[]);
 Object.assign(log,{source,destination,creationAttempts:attempts.length,moveAttempts:edits.length,
  uniqueSessions:1,exercises:1,sets:1,sourceCountAfterMove:0,destinationCountAfterReload:1,timeAfterReload:'14:45',realWrites:0});
 if(dir)await writeFile(path.join(dir,'workout.json'),JSON.stringify(log,null,2));
 console.log(JSON.stringify(log));
}catch(error){await shot('Workout-failure');console.error(log);throw error;}finally{await browser.close();}
