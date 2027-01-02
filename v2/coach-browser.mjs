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
  const gap=scenario==='gap';
  if(gap)scenario='full';
  const db={health_workouts:[],health_workout_exercises:[],health_workout_sets:[],health_workout_plans:[],health_source_daily_metrics:[]};
  if(scenario==='empty')return db;
  if(scenario==='no-pairs'){
    const workout_date=day(22),workout_source_record_id='no-pairs';
    db.health_workouts.push({workout_date,workout_type:'Musculação',source_record_id:workout_source_record_id,is_canonical:true});
    for(let i=1;i<=82;i++){
      db.health_workout_exercises.push({workout_date,workout_source_record_id,source_record_id:'movement-'+i,exercise:'Movimento '+i,order_index:i});
    }
    return db;
  }
  for(let i=0;i<4;i++){
    for(const [last,muscle_group,list] of [
      // The live seven-day group count includes Dec 23 and starts on Dec 17.
      [17,'Costas',[['Remada baixa',34,36,7,8,4],['Puxada alta',55,55,8,10,3],['Pulldown',20,20,8,8,2]]],
      [18,'Peito',[['Supino inclinado',50,55,8,8,4],['Voador',40,40,9,9,4],['Supino reto',65,65,7,7,4]]],
      [21,'Pernas',[['Leg press',170,180,9,9,5],['Mesa flexora',45,45,8,7,4],['Agachamento',80,80,7,7,4],['Cadeira extensora',50,50,8,8,4]]]
    ]){
      const d=gap&&last===17&&i===3?16:last-7*(3-i),workout_date=day(d),workout_source_record_id='w'+d;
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
      if(row.workout_date===day(10)&&row.weight===55)row.reps_numeric=8;
      row.load_convention='user_reported_kg_no_total_inference';
    }
  }
  return db;
}

const browser=await chromium.launch({executablePath:process.env.LTS_BROWSER_PATH||undefined,args:['--disable-gpu']});
const dir=process.env.EVIDENCE||'coach-visual';
mkdirSync(dir,{recursive:true});
try{
 for(const [scenario,width] of [['full',390],['refs',390],['refs',320],['full',320],['full',1440],['gap',390],['empty',390],['no-pairs',390]]){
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
  const board=page.locator('.tcBoard');
  const progress=board.locator('.tcProgress'),groups=board.locator('[data-coach-groups]'),next=board.locator('.tcNext');
  await page.locator('[data-coach-verdict]').waitFor();
  assert(await page.locator('[data-training-recent]').isVisible());
  assert.equal(await page.locator('[data-training-recent] .tcSessionRow[data-depth-workout]').count(),Math.min(db.health_workouts.length,3));
  assert.equal(await page.locator('.v2Session:visible').count(),0,'opening Treinos must not select the last session');
  await capture(({full:'01-Resumo',refs:'05-Referencias',gap:'12-Grupo-sem-registro',empty:'06-Vazio','no-pairs':'13-Sem-comparacao'})[scenario]);
  assert.deepEqual(await board.locator(':scope > details').evaluateAll(cards=>cards.map(el=>el.dataset.disclosure)),
    ['coach-next','coach-groups','coach-progress'],'suggestion comes before the optional session details');
  assert.equal(await page.locator('[data-coach-pace],[data-coach-week],.tcConsistency,.tcVolume,.v2TrainWeek,[data-trend-card]').count(),0,
    'no weekly summary, volume or trend cards on the Training screen');
  const lead=next.locator(':scope > summary [data-coach-advice]');
  assert(await lead.isVisible());
  assert.doesNotMatch(await lead.innerText(),/\d/u,'the lead sentence precedes the first number');
  assert.equal(await board.locator('[data-coach-gap]').count(),scenario==='gap'?1:0);
  assert.match(await progress.locator(':scope > summary').innerText(),/Progresso por exercício[\s\S]*Ver cargas e repetições/);
  assert.match(await groups.locator(':scope > summary').innerText(),/Ver séries por grupo/);
  assert.equal(await groups.locator('.tcMuscle:visible').count(),0);
  assert.equal(await progress.locator('.tcHighlights:visible').count(),0);
  if(scenario==='empty'){
    assert.match(await lead.innerText(),/Registrar treino/);
    assert(await page.locator('[data-training-coach] [data-entry="workout"]').first().isVisible());
    assert.equal(await next.locator('.tcTargets').count(),0);
  }
  const questions=[
    [next,'Próximo treino'],
    [groups,'Grupos musculares'],
    [progress,'Progresso']
  ];
  const forbidden=/comparáv(?:el|eis)|tonelagem|faixa\s+inicial|estimad[oa]|parcia(?:l|is)|critério|referência|[()*]|\d\s*(?:[–—−-]|a|até)\s*\d/iu;
  for(const [card,title] of questions){
    const disclosure=card.locator(':scope > summary');
    const header=scenario==='empty'&&!await disclosure.count()?card:disclosure;
    assert(await header.isVisible(),title);
    assert.equal(await card.getAttribute('open'),null,'details require a tap');
    const copy=(await header.innerText()).replace(/\s+/g,' ');
    assert(copy.includes(title)&&copy.length>title.length,title+' and its answer');
    assert.doesNotMatch(copy,forbidden,title);
  }
  if(scenario==='no-pairs'){
    await reveal('.tcProgress');
    const copy=await progress.innerText();
    assert.match(copy,/Ainda não dá para comparar/);
    assert.match(copy,/82 exercícios registrados · 82 sem registro anterior/);
    assert.doesNotMatch(copy,/0\s*(?:de|\/)\s*82|\*/);
    await capture('14-Progresso-82');
  }else if(scenario==='gap'){
    assert.match(await lead.innerText(),/costas.*sem registro/i);
    assert(await next.locator('[data-coach-gap]').isVisible());
    assert.equal(await next.locator('.tcTargets .tcHighlight').count(),3);
    await reveal('[data-coach-groups]');
    assert.equal(await groups.locator('.tcMuscle[data-light="none"] b').innerText(),'0');
  }else if(scenario!=='empty'){
    assert.equal(await page.locator('[data-coach-latest]').getAttribute('open'),null);
    assert.equal(await progress.locator('.tcHighlights').isVisible(),false);
    assert.equal(await groups.locator('.tcGroup').first().isVisible(),false);
    const targets=next.locator(':scope > summary .tcTargets .tcHighlight');
    assert.equal(await targets.count(),3);
    assert.equal(await targets.locator('strong').count(),3);
    const summary=await next.locator(':scope > summary').innerText();
    assert.match(summary,/Costas/i);
    assert.match(await lead.innerText(),/semana|pouc|tempo|intervalo/i,'group choice explained');
    assert.match(summary,/36 kg × 8/,'hold the recorded load with a recovery alert or insufficient evidence');
    assert.doesNotMatch(summary,/38 kg × 8/);
    if(width===390)assert(await next.evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('#mobileNav').getBoundingClientRect().top));
    await reveal('.tcProgress');
    await capture(scenario==='full'?'07-Avancos':'10-Sinais');
    const overview=await progress.innerText();
    assert.equal(await progress.locator('.tcVolume').count(),0);
    assert(await progress.locator('.tcHighlights').isVisible());
    if(scenario==='refs'){
      assert.doesNotMatch(overview,/0\s*(?:de|\/)\s*10/);
      assert.match(overview,/Ainda não dá para comparar/);
      assert.match(overview,/10 exercícios registrados/);
      assert.match(overview,/10 com registro anterior/);
      assert.doesNotMatch(await progress.locator('.tcMore .tcAnswer').innerText(),/Subiram|Caíram|Subir carga/);
      assert.equal(await progress.locator('.tcSignal:visible').count(),2);
    }else{
      assert.match(overview,/9 de 10 comparáveis/);
      assert.deepEqual(await progress.locator('.tcHighlights strong').allInnerTexts(),['+2 repetições','+5 kg','+10 kg']);
    }
    await reveal('.tcProgress');
    await reveal('[data-coach-groups]');
    assert.match(await groups.locator('[data-coach-live]').innerText(),/inclui hoje/);
    const muscles=groups.locator(':scope > .tcMore .tcMuscle');
    assert.equal(await muscles.count(),3);
    for(const name of ['Costas','Peito','Pernas']){
      const row=muscles.filter({hasText:name});
      assert(await row.isVisible(),name);
      assert.match(await row.getAttribute('data-light'),/^(ok|low|none|high|unknown)$/);
      assert(await row.locator('.tcDots,.tcDot,[role="img"]').first().isVisible(),'status indicator for '+name);
      const sets=row.locator('b');
      assert.match((await sets.innerText()).trim(),/^(?:\d+|—)$/u);
      if(scenario==='full'){
        const [light,count]=({Costas:['low','9'],Peito:['ok','12'],Pernas:['high','17']})[name];
        assert.equal(await row.getAttribute('data-light'),light);
        assert.equal((await sets.innerText()).trim(),count);
      }
    }
    await capture(scenario==='full'?'02-Grupos':'11-Grupos-parciais');
    assert.equal(await groups.locator('.tcGroup:visible').count(),3);
    assert(await groups.locator('.tcGroup>b').evaluateAll(items=>items.every(el=>
      el.getClientRects().length&&el.offsetHeight<parseFloat(getComputedStyle(el).lineHeight)*1.25)));
    if(scenario==='refs'){
      assert.equal(await groups.locator('.tcGroup').filter({hasText:'sem tipo informado'}).count(),3);
      assert.doesNotMatch(await groups.innerText(),/\*/);
      assert.match(await groups.innerText(),/Costas[\s\S]*Grupo estimado pelo nome/);
    }else{
      assert.deepEqual(await groups.locator('.tcGroup').evaluateAll(list=>list.map(row=>row.dataset.zone).sort()),['above','below','within']);
      await reveal('[data-coach-groups]');
      await reveal('[data-coach-next]');
      await capture('03-Proximo');
      await reveal('[data-coach-next]');
      await page.locator('[data-coach-latest]>summary').click();
      await page.locator('.v2Session .ltsRefTrainHero').waitFor();
      assert.equal(await page.locator('[data-training-recent]').count(),0,'session drill-down replaces the list');
      assert(await page.locator('[data-training-verdict]').first().isVisible());
      assert.equal(await page.evaluate(widthEvidence),null);
      await page.locator('#training-tab-history').click();
      await page.locator('[data-depth-workout]').first().click();
      assert(await page.locator('.v2Session .ltsRefTrainHero').isVisible());
      await page.locator('#training-tab-summary').click();
      await page.locator('[data-coach-verdict]').waitFor();
    }
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(await page.evaluate(()=>[window.__reviewWrites,window.__reviewDenied]),[[],[]]);
  console.log('OK',scenario,width);
  await context.close();
 }
}finally{await browser.close()}
