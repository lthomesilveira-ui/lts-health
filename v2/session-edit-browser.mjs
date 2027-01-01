// Exercise the actual session renderers and editor without a live account.
// All browser resources come from the local checkout, all writes stay in memory.
import {readFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {demo,status} from './session-edit-test.mjs';
const index=await readFile(new URL('./index.html',import.meta.url),'utf8');
const css=index.match(/<link rel="stylesheet" href="\.\/[^"]+">/g).join('\n');
const app=index.slice(index.indexOf('<div id="app"'),index.indexOf('<div id="moreSheet"')).replace('class="app hidden"','class="app"');
const shell=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${css}</head><body data-product-route="treinos">${app}
<script type="module">
window.calls=[];
window.supabase={createClient:()=>({rpc:async(name,args)=>{
  if(name!==(args.p_set_id?'health_edit_session_detail':'health_edit_session_day'))throw Error('Unexpected request');
  calls.push(args);
  if(window.fail)return {error:{message:'synthetic failure'}};
  const p=args.p_after;
  return {data:args.p_set_id?{ok:true,...p,reps_raw:String(p.reps_numeric)}:{ok:true,...p,source_record_id:args.p_workout_id}};
}})};
const {state}=await import('./src/core.js');
const {renderProductTraining}=await import('./src/training-reference-v2.js');
const {renderWeek}=await import('./src/week-view.js');
const {bindSessionEditor}=await import('./src/session-edit.js');
state.data=${JSON.stringify(demo)};
state.domainStatus=${JSON.stringify(status)};
state.session={user:{id:'synthetic'}};
state.week={data:structuredClone(state.data),status:state.domainStatus,owner:'synthetic',readAt:{}};
state.ui={productTrainingView:'history',openWorkout:state.data.workouts[0].source_record_id,
  weekPane:{kind:'session',id:state.data.workouts[0].source_record_id}};
window.show=view=>{
  state.ui.productTrainingView=view;
  const route=view==='week'?'hoje':'treinos';
  document.body.dataset.productRoute=route;
  document.querySelectorAll('[data-route]').forEach(b=>b.classList.toggle('active',b.dataset.route===route));
  document.querySelector('#screenHost').innerHTML=view==='week'?renderWeek():renderProductTraining();
};
bindSessionEditor({render:()=>window.show(state.ui.productTrainingView)});
window.demoState=state;
window.show('history');
</script></body></html>`;
const output='artifacts/production-integration';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
try{
  for(const width of [390,320]){
    const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
    const origin='http://127.0.0.1:4175',errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin||route.request().method()!=='GET')return route.abort();
      if(u.pathname==='/v2/')return route.fulfill({contentType:'text/html; charset=utf-8',body:shell});
      if(!/^\/v2\/[\w./-]+\.(?:js|css)$/.test(u.pathname))return route.abort();
      try{
        const body=await readFile(new URL('./'+u.pathname.slice(4),import.meta.url));
        return route.fulfill({contentType:u.pathname.endsWith('.js')?'application/javascript':'text/css',body});
      }catch{return route.abort();}
    });
    await page.goto(origin+'/v2/');
    const capture=async part=>{
      assert.equal(await page.evaluate(()=>[document.querySelector('#screenHost'),document.querySelector('#sessionEditor')].every(el=>!el||el.scrollWidth<=el.clientWidth+1)),true,'fit '+part+' '+width);
      if(width===390)await page.screenshot({path:output+'/sessao-'+part+'-390.png'});
    };
    const show=view=>page.evaluate(v=>window.show(v),view);
    const dialog=page.locator('#sessionEditor');
    const save=()=>dialog.getByRole('button',{name:'Salvar'}).click();
    await page.locator('.ltsWorkoutList').getByText('Academia de teste',{exact:true}).waitFor();
    await capture('lista');
    await show('exercises');
    assert.equal(await page.locator('button.sessionDrop').innerText(),'Drop 20 kg × 2,5');
    await capture('drop');
    await page.locator('.sessionDrop').click();
    await capture('edicao');
    assert.equal(await dialog.getByLabel('Repetições').inputValue(),'2,5');
    await dialog.getByLabel('Carga').fill('-1');
    await save();
    assert.match(await dialog.getByRole('alert').innerText(),/maiores que zero/);
    assert.equal(await page.evaluate(()=>calls.length),0);
    await dialog.getByLabel('Carga').fill('17,5');
    await dialog.getByLabel('Repetições').fill('3,5');
    await save();
    assert.equal(await page.locator('.sessionDrop').innerText(),'Drop 17,5 kg × 3,5');
    const request=await page.evaluate(()=>calls[0]);
    assert.deepEqual(request.p_before,{weight:20,weight_unit:'kg',reps_numeric:2.5,reps_raw:'2.5'});
    assert.deepEqual(request.p_after,{weight:17.5,weight_unit:'kg',reps_numeric:3.5});
    assert.equal(request.p_set_id,demo.sets[2].source_record_id);
    await show('week');
    assert.equal(await page.locator('.sessionDrop').innerText(),'Drop 17,5 kg × 3,5');
    await page.locator('.sessionPlace').click();
    await dialog.getByLabel('Local').fill('Sala A');
    await page.evaluate(()=>{window.fail=true});
    await save();
    await dialog.getByText(/Atualize a sessão/).waitFor();
    assert.equal(await page.locator('[data-session-place-value]').innerText(),'Academia de teste');
    await page.evaluate(()=>{window.fail=false});
    await save();
    assert.equal(await page.locator('[data-session-place-value]').innerText(),'Sala A');
    await show('session');
    assert.equal(await page.locator('[data-session-place-value]').innerText(),'Sala A');
    await show('history');
    assert.match(await page.locator('.ltsWorkoutList').innerText(),/Sala A/);
    assert.equal(await page.evaluate(()=>calls.length),3);
    assert.deepEqual(await page.evaluate(()=>demoState.data.sets.slice(0,2)),demo.sets.slice(0,2));
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('Synthetic drop and place edits at 320 and 390 px, failure recovery and readback in both views passed.');
}finally{await browser.close();}
