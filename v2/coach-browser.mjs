// Offline rendered-app check. Synthetic cases only, fixed clock, no write access.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';
import {widthEvidence} from './native-diary-width.mjs';

const root=fileURLToPath(new URL('./',import.meta.url)),base='http://localhost:17885/v2/';
const day=d=>new Date(Date.UTC(2026,11,d,12)).toISOString().slice(0,10);
function sample(scenario){
  const db={health_workouts:[],health_workout_exercises:[],health_workout_sets:[],health_workout_plans:[],health_source_daily_metrics:[]};
  if(scenario==='empty')return db;
  for(let i=0;i<4;i++){
    for(const [last,muscle_group,list] of [
      [16,'Costas',[['Remada baixa',34,36,7,8,4],['Puxada alta',55,55,8,10,3],['Pulldown',20,20,8,8,2]]],
      [18,'Peito',[['Supino inclinado',50,55,8,8,4],['Voador',40,40,9,9,4],['Supino reto',65,65,7,7,4]]],
      [21,'Pernas',[['Leg press',170,180,9,9,5],['Mesa flexora',45,45,8,7,4],['Agachamento',80,80,7,7,4],['Cadeira extensora',50,50,8,8,4]]]
    ]){
      const d=last-7*(3-i),workout_date=day(d),workout_source_record_id='w'+d;
      db.health_workouts.push({workout_date,workout_type:muscle_group,source_record_id:workout_source_record_id,is_canonical:true,location:'Academia Central',duration_minutes:52});
      list.forEach(([exercise,from,to,r1,r2,count],pos)=>{
        const exercise_source_record_id=workout_source_record_id+'e'+pos;
        const machine=scenario==='refs'||exercise==='Cadeira extensora'?null:'Estação '+last+'-'+(pos+1);
        db.health_workout_exercises.push({workout_date,workout_source_record_id,source_record_id:exercise_source_record_id,exercise,machine,muscle_group,order_index:pos+1});
        for(let j=0;j<count-(i<2?1:0);j++){
          db.health_workout_sets.push({workout_date,workout_source_record_id,exercise_source_record_id,source_record_id:exercise_source_record_id+'s'+j,set_index:j+1,phase:'working',weight:i<2?from:to,weight_unit:'kg',reps_numeric:i<2?r1:r2,technique:'straight_set',rir:2});
        }
      });
    }
    if(scenario==='full')for(let k=0;k<7;k++){
      const metric_date=day(-5+7*i+k);
      db.health_source_daily_metrics.push({metric_date,source_record_id:'s'+metric_date,metric_type:'sleep_duration_h',unit:'h',canonical_status:'canonical',source_name:'Relógio A',source_family:'watch',value:i<2?7.9:7.4});
    }
  }
  if(scenario==='full')for(let d=1;d<=29;d+=2)db.health_workout_plans.push({plan_date:day(d),status:'planned',source_record_id:'p'+d,title:'Ficha '+d});
  if(scenario==='refs'){
    for(const ex of db.health_workout_exercises)if(ex.exercise==='Puxada alta')ex.muscle_group=null;
    for(const row of db.health_workout_sets){
      if(row.set_index===1)row.phase=null;
      if(row.workout_date===day(14)&&row.weight===45)row.reps_numeric=9;
      if(row.workout_date===day(9)&&row.weight===55)row.reps_numeric=8;
      row.load_convention='user_reported_kg_no_total_inference';
    }
  }
  return db;
}

const browser=await chromium.launch({executablePath:process.env.LTS_BROWSER_PATH||undefined,args:['--disable-gpu']});
const dir=process.env.EVIDENCE||'coach-visual';
mkdirSync(dir,{recursive:true});
try{
 for(const [scenario,width] of [['full',390],['refs',390],['refs',320],['full',320],['full',1440],['empty',390]]){
  const mobile=width<600,height=mobile?844:900,errors=[],db=sample(scenario);
  const context=await browser.newContext({viewport:{width,height},hasTouch:mobile,isMobile:mobile,locale:'pt-BR',timezoneId:'America/Sao_Paulo',serviceWorkers:'block',deviceScaleFactor:Number(process.env.SCALE||2)});
  const page=await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-23T18:30:00Z'));
  await context.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(r.request().method()!=='GET')return r.abort();
    if(u.pathname.endsWith('/supabase.js'))return r.fulfill({body:reviewService(db),contentType:'application/javascript'});
    if(!u.href.startsWith(base))return r.abort();
    const target=path.resolve(root,u.pathname.slice(4)||'index.html');
    if(!target.startsWith(root)||!existsSync(target))return r.abort();
    return r.fulfill({path:target});
  });
  const capture=async name=>{
    await page.waitForTimeout(180);
    if(width===390)await page.screenshot({path:path.join(dir,name+'.png')});
    assert.equal(await page.evaluate(widthEvidence),null);
  };
  const reveal=async selector=>{
    const header=page.locator(selector+'>summary').first();
    await header.click();
    await page.waitForTimeout(80);
    await header.evaluate(el=>{
      el.scrollIntoView({block:'start',behavior:'instant'});
      window.scrollTo(0,0);
    });
  };
  await page.goto(base+'#treinos');
  await page.waitForTimeout(450);
  if(errors.length||process.env.DEBUG_COACH)console.log(errors,(await page.locator('body').innerText()).slice(0,1200));
  await page.evaluate(()=>document.fonts.ready);
  if(scenario!=='empty'){
    await page.locator('[data-coach-verdict]').waitFor();
    await capture(scenario==='full'?'01-Resumo':'05-Referencias');
    const overview=await page.locator('[data-coach-verdict]').innerText();
    const summary=await page.locator('[data-coach-next]>summary').innerText();
    assert(await page.locator('.tcGroup>b').evaluateAll(items=>items.every(el=>el.getClientRects().length&&el.offsetHeight<parseFloat(getComputedStyle(el).lineHeight)*1.25)));
    assert.equal(await page.locator('.tcTargets strong').count(),3);
    if(width===390)assert(await page.evaluate(()=>document.querySelector('[data-coach-next]').getBoundingClientRect().bottom<=document.querySelector('#mobileNav').getBoundingClientRect().top));
    if(scenario==='refs'){
      assert.match(overview,/0\s*\/10/);
      assert.match(overview,/10 com histórico/);
      assert.match(overview,/Sem base para concluir/);
      assert.doesNotMatch(overview,/Subiram|Caíram|Subir carga/);
      assert.match(summary,/Sugestão/);
      assert.match(summary,/36 kg × 8/);
      assert.doesNotMatch(summary,/38 kg × 8/);
      assert.equal(await page.locator('.tcAlert').count(),0);
      assert.equal(await page.locator('.tcSignal').count(),2);
      assert.equal(await page.locator('.tcGroup .tcTrack em').count(),3);
      assert.match(await page.locator('[data-coach-groups]>summary').innerText(),/Costas\*/);
      assert.match(await page.locator('.tcVolume>summary').innerText(),/só referência/);
      await reveal('.tcVolume');
      await capture('09-Volume-parcial');
    }
    assert.equal(await page.locator('[data-coach-latest]').getAttribute('open'),null);
    if(scenario==='full'){
      assert.match(overview,/9 de 10 comparáveis/);
      assert.deepEqual(await page.locator('.tcHighlights strong').allInnerTexts(),['+2 reps','+5 kg','+10 kg']);
      assert.match(summary,/36 kg × 8/,'recovery alert holds the recorded load');
      assert.match(await page.locator('.tcAlert').innerText(),/Mais volume e menos sono/);
      assert.deepEqual(await page.locator('.tcGroup').evaluateAll(list=>list.map(row=>row.dataset.zone)),['below','above','within']);
      await reveal('.tcProgress');
      await capture('07-Avancos');
      await reveal('.tcProgress');
      await reveal('[data-coach-groups]');
      await capture('02-Grupos');
      await reveal('.tcConsistency');
      await capture('08-Consistencia');
      await reveal('[data-coach-next]');
      await capture('03-Proximo');
      await reveal('.tcVolume');
      await capture('04-Volume');
      await reveal('[data-coach-latest]');
      assert(await page.locator('[data-training-verdict]').first().isVisible());
      assert.equal(await page.evaluate(widthEvidence),null);
      await page.locator('#training-tab-history').click();
      await page.locator('[data-depth-workout]').first().click();
      assert(await page.locator('.v2Session .ltsRefTrainHero').isVisible());
      await page.locator('#training-tab-summary').click();
      await page.locator('[data-coach-verdict]').waitFor();
    }
  }else await capture('06-Vazio');
  assert.deepEqual(errors,[]);
  assert.deepEqual(await page.evaluate(()=>[window.__reviewWrites,window.__reviewDenied]),[[],[]]);
  console.log('OK',scenario,width);
  await context.close();
 }
}finally{await browser.close()}
