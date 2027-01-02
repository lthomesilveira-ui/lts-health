import {checkWeeklyAgreement} from './weekly-surface-check.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,webkit} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';
import {syntheticNutritionPlanRow} from '../preview/compact-evidence/tests/documented-nutrition-plan-fixture.mjs';
import {checkTodayFrame,checkOpeningText} from './native-diary-auth.mjs';
import {widthEvidence} from './native-diary-width.mjs';

// No outside requests, real sessions, clinical records or fixed personal targets.
const root=path.resolve(process.argv[2]||fileURLToPath(new URL('./',import.meta.url)));
const build=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/name="lts-build" content="([^"]+)"/)[1];
const base='http://localhost:17970/v2/';
const plan=syntheticNutritionPlanRow();
plan.nutrition_plan.daily_targets.protein_g.value=130.5;
const db={
  health_documents:[plan],
  health_workouts:['21','16'].map(d=>({workout_date:'2026-12-'+d,source_record_id:'session-'+d,is_canonical:true,location:'Academia A'})),
  health_workout_exercises:['21','16'].map(d=>({workout_date:'2026-12-'+d,source_record_id:'press-'+d,workout_source_record_id:'session-'+d,exercise:'Leg press horizontal',machine:'Modelo H-2',muscle_group:'Pernas',order_index:1})),
  health_workout_sets:['21','16'].map(d=>({workout_date:'2026-12-'+d,workout_source_record_id:'session-'+d,exercise_source_record_id:'press-'+d,source_record_id:'set-'+d,set_index:1,phase:'working',weight:80,weight_unit:'kg',reps_numeric:d==='21'?9:8,technique:'straight_set',rir:1})),
  health_body_composition:['2026-11-10','2026-12-13'].map((measured_at,i)=>({
    source_record_id:'synthetic-body-'+i,source:'Lab A',device_name:'Device A',measured_at,
    weight_kg:79+i,body_fat_pct:21-i,skeletal_muscle_mass_kg:34+i
  })),
  health_medication_regimens:[{source_record_id:'demo-regimen',medication:'Teste A',frequency_raw:'semanal'},{source_record_id:'demo-no-interval',medication:'Teste B'}],
  health_medication_events:[{medication:'Teste A',event_type:'application',event_date:'2026-12-20',source_record_id:'demo-event'}],
  health_daily_nutrition:[['14',500,50],['15',1800,120],['16',1500,100,true],['21',2200,140],['22',1100.32,85.0456]]
    .map(([d,calories_kcal,protein_g,known_partial])=>({nutrition_date:'2026-12-'+d,source_record_id:'daily-'+d,source:'Synthetic',calories_kcal,protein_g,known_partial})),
  health_water_diary:[{entry_id:'test-water',entry_date:'2026-12-15',kind:'drink',volume_ml:1400,scope:'live',user_id:'synthetic-review-user'}],
  health_personal_goals:[{effective_from:'2024-03-01',notes:JSON.stringify({type:'historical_protocol',current_validity:'unconfirmed',documented_on:'2024-03-01'}),calories_kcal:1000,protein_g:70,water_ml:1100}]
};
const engine=(process.env.LTS_ENGINE||process.env.LTS_MEAL_BROWSER)==='webkit'?webkit:chromium;
const browser=await engine.launch({executablePath:process.env.LTS_BROWSER_PATH||process.env.LTS_MEAL_BROWSER_PATH||undefined,...(engine===chromium?{args:['--disable-gpu']}:{})});
try{
for(const [width,height] of [[390,844],[320,650],[1440,900]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:width<500,timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,160));});
  page.setDefaultTimeout(6000);
  await page.clock.setFixedTime(new Date('2026-12-22T18:30:00Z'));
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.pathname.endsWith('/supabase.js'))return route.fulfill({body:reviewService(db),contentType:'application/javascript'});
    if(!u.href.startsWith(base))return route.abort();
    const target=path.resolve(root,u.pathname.slice(4)||'index.html');
    if(!target.startsWith(root+path.sep)||!fs.existsSync(target))return route.abort();
    return route.fulfill({path:target});
  });
  const widths=[];
  const snapshot=async name=>{
    await page.evaluate(()=>document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))));
    const overflow=await page.evaluate(widthEvidence);
    if(overflow)widths.push({name,width,...overflow});
    if(process.env.LTS_EVIDENCE)await page.screenshot({path:path.join(process.env.LTS_EVIDENCE,name+'-'+width+'.png')});
  };
  const checkNoFraction=async()=>{
    assert.doesNotMatch(await page.locator('#screenHost').innerText(),/\b[01]\/1\b|Fonte indisponível|Sem meta neste dia/i);
  };
  try{
    await page.goto(base+'#hoje');
    const home=page.locator('.wkHome'),energy=page.locator('[data-week-id=today-energy]'),protein=page.locator('[data-week-id=today-protein]');
    await page.locator('.wkReferences').waitFor({state:'attached'});
    await checkTodayFrame(page,build);
    await snapshot('preview');
    assert.equal(await page.locator('.wkPreview').count(),3);
    const weekToggle=page.locator('[data-disclosure="day-week"]>summary');
    assert.ok(await weekToggle.isVisible());
    assert.ok(!await page.locator('.wkClosed').isVisible());
    assert.equal(await page.locator('[data-week-range]').isVisible(),false);
    assert.doesNotMatch(await home.innerText(),/Últimos 7 dias encerrados|últimas 4 semanas|Último peso há|confiança baixa/i);
    await weekToggle.click();
    await page.locator('.wkClosed').waitFor();
    assert.equal(await page.locator('[data-week-range]').innerText(),'15/12 a 21/12/2026');
    assert.equal(await page.locator('[data-training-dates]').innerText(),'15/12 a 21/12/2026');
    assert.match(await page.locator('[data-current-weight]').innerText(),/Registrar peso/i);
    assert.equal(await page.locator('[data-recovery-insight],.wkWaterWeekly,[data-disclosure="wk-recovery"]').count(),0);
    assert.equal(await page.locator('.wkHome > .wkLink:not([data-week-pane="session"])').count(),0);
    const navKeys=selector=>page.locator(selector+' [data-route]').evaluateAll(els=>els.map(el=>el.dataset.route));
    const tabs=['hoje','nutricao','treinos','tendencias','evolucao'],secondary=['bio','saude','analise','tratamentos','dados'];
    assert.deepEqual(await navKeys('#primaryNav'),[...tabs,...secondary]);
    assert.deepEqual(await navKeys('#mobileNav'),[...tabs,'mais']);
    assert.deepEqual(await navKeys('#moreSheet'),secondary);
    if(width<500){
      const buttons=page.locator('#mobileNav button');
      assert.ok(await buttons.evaluateAll(nodes=>nodes.every(n=>{
        const b=n.getBoundingClientRect(),label=n.lastElementChild.getBoundingClientRect();
        return b.top===nodes[0].getBoundingClientRect().top&&b.width>=44&&b.height>=44&&label.left>=b.left-1&&label.right<=b.right+1;
      })));
      await page.locator('#mobileNav [data-route="mais"]').click();
      await page.locator('#moreSheet:not(.hidden)').waitFor();
      assert.equal(await page.locator('#moreSheet button:not(#closeMore)').count(),5);
      assert.ok(await page.locator('#moreSheet [data-route]').evaluateAll(nodes=>nodes.every(el=>{
        const r=el.getBoundingClientRect();
        return r.top>=0&&r.bottom<=innerHeight&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      })),'All five choices are reachable above the navigation bar');
      await snapshot('more');
      await page.locator('#closeMore').click();
    }
    await page.locator('.wkClosed').scrollIntoViewIfNeeded();
    await snapshot('week');
    await page.locator('.wkLink[data-week-id="session-21"]').click();
    await page.locator('.wkExercise [data-work-set-change]').first().waitFor();
    assert.match(await page.locator('.wkExercise [data-work-set-change]').first().innerText(),/Mudança desde a série anterior · \+1 repetição · subiu/);
    await snapshot('exercise');
    await page.locator('[data-week-back]').click();
    await page.locator('[data-current-weight]').click();
    await page.locator('#bodyEntryForm [name=weight_kg]').waitFor();
    await page.locator('#closeEntry').click();
    await page.goto(base+'#evolucao');
    await page.locator('[data-weight-verdict]').waitFor();
    assert.match(await page.locator('[data-weight-verdict]').innerText(),/Último peso há 9 dias/);
    assert.equal(await page.locator('[data-progress-summary] [data-answer]').count(),5);
    const option=page.locator('[data-evolution-point-select] option:checked');
    assert.equal(await option.textContent(),'13/12/2026');
    assert.match(await page.locator('.ltsEvolutionReading strong').innerText(),/80,0\s*kg/);
    assert.match(await option.getAttribute('aria-label'),/13\/12\/2026 · 80,0 kg.*Device A/);
    assert.match(await page.locator('[data-evolution-week]').textContent(),/7 dias encerrados · 15\/12 a 21\/12\/2026/);
    assert.ok(await page.locator('.weightEntry').evaluate(button=>{
      const range=document.createRange();range.selectNodeContents(button);
      const r=range.getBoundingClientRect(),b=button.getBoundingClientRect();
      return range.getClientRects().length===1&&b.height>=44&&r.left>=b.left+8&&r.right<=b.right-8&&r.top>=b.top&&r.bottom<=b.bottom;
    }),'the entire weight action label fits its touch target');
    await snapshot('weight');
    await page.locator('.weightEntry').click();
    await page.locator('#bodyEntryForm').waitFor();
    await page.locator('#closeEntry').click();
    await page.goto(base+'#bio');
    await page.locator('[data-bio-conditions]').first().waitFor({state:'attached'});
    assert.equal(await page.locator('[data-bio-conditions]').first().isVisible(),false);
    assert.equal(await page.locator('.compositionMetricDelta,.ltsCompositionChange,[data-trend-card]').count(),0);
    assert.equal(await page.locator('.ltsCompositionHero .ltsCompositionMetric').count(),3);
    await checkOpeningText(page,'.ltsCompositionV2 .ltsPageHeader p');
    assert.match(await page.locator('[data-next-measurement]').innerText(),/10\/01\/2027/);
    assert.doesNotMatch(await page.locator('#screenHost').innerText(),/necessárias duas medições|Sem par comparável/);
    await snapshot('composition');
    await page.goto(base+'#tratamentos');
    await page.locator('[data-protocol-verdict]').waitFor();
    await page.locator('[data-disclosure="protocol-applications"] > summary').click();
    assert.match(await page.locator('[data-latest-applications] [data-protocol-dates]').innerText(),/27\/12\/2026.*20\/12\/2026/);
    assert.equal(await page.locator('.protocolSummaryCard [data-protocol-dates]').count(),2);
    await snapshot('protocols');
    await page.goto(base+'#dados');
    await page.locator('[data-app-version]').waitFor();
    assert.ok((await page.locator('[data-app-version]').innerText()).endsWith(build.slice(build.lastIndexOf('.'))));
    await snapshot('data-version');
    await page.locator('[data-all-records]').click();
    await page.waitForURL('**/#timeline');
    await page.locator('.timelineSummary').waitFor();
    await snapshot('timeline');
    assert.ok(await page.locator('[data-day-summary]').count()>0);
    await page.goto(base+'#hoje');
    await page.locator('.wkReferences').waitFor({state:'attached'});
    await checkNoFraction();
    assert.equal(await page.evaluate(()=>window.__reviewWrites.length),0);
    assert.equal(await energy.locator('[data-kcal=intake] strong').innerText(),'1.100');
    assert.equal(await energy.locator('[data-kcal=goal] b').innerText(),'2.000');
    assert.match(await energy.textContent(),/Energia.*Comeu1\.100kcal.*Faltam 900 kcal/);
    assert.match(await protein.textContent(),/85 de 131 g/);
    assert.match(await home.locator('[data-today-verdict]').innerText(),/Faltam cerca de 46 g de proteína/);
    assert.equal(((await home.innerText()).match(/46 g/g)||[]).length,1);
    assert.match(await page.locator('.wkWaterHead').textContent(),/— Sem registro.*Meta de 2.400 mL/);
    assert.equal(await page.locator('.wkWaterHead [data-empty-diary]').count(),1);
    assert.match(await page.locator('.wkWaterHead').textContent(),/Sem registro/);
    assert.equal(await page.locator('[data-phase]').count(),3);
    assert.equal(await page.locator('#quickWater [data-quick-add="700"]').count(),1);
    await page.locator('#quickWater [data-quick-open]').click();
    assert.equal(await page.locator('#quickWaterPanel [data-quick-day]').count(),7);
    assert.equal(await page.locator('#quickWaterPanel [data-quick-milestone]').count(),4);
    await page.locator('#quickWaterPanel [data-quick-close]').click();
    if(!await page.locator('[data-disclosure="daily-tasks"]').evaluate(el=>el.open))await page.locator('[data-disclosure="daily-tasks"] > summary').click();
    await page.locator('[data-disclosure="day-goal"] > summary').click();
    await page.locator('[data-phase="gain"]').click();
    await page.locator('[data-edit-phase]').click();
    await page.locator('#pgDialog [name="skeletal_muscle_mass_kg0"]').fill('34,5');
    await page.locator('#pgDialog [name="skeletal_muscle_mass_kg1"]').fill('35');
    await page.locator('#pgDialog [type=submit]').click();
    assert.equal(await page.evaluate(()=>window.__reviewWrites.length),0);
    await page.reload();
    if(!await page.locator('[data-disclosure="daily-tasks"]').evaluate(el=>el.open))await page.locator('[data-disclosure="daily-tasks"] > summary').click();
    await page.locator('[data-disclosure="day-goal"] > summary').click();
    await page.locator('[data-edit-phase]').click();
    assert.equal(await page.locator('#pgDialog [name="skeletal_muscle_mass_kg0"]').inputValue(),'34,5');
    await page.locator('#pgDialog [data-clear]').click();
    assert.equal(await page.locator('.wkWaterWeekly').count(),0);
    assert.match(await page.locator('.wkClosed [data-week-id="water"]').textContent(),/1\.400 mL.*1 de 7/);
    if(!await page.locator('[data-disclosure="daily-tasks"]').evaluate(el=>el.open))await page.locator('[data-disclosure="daily-tasks"] > summary').click();
    await page.locator('.wkReferences summary').click();
    assert.equal(await page.locator('#ref-protein_g').inputValue(),'130,5','editor retains the exact reference');
    await page.locator('#ref-protein_g').fill('0');
    await page.locator('#confirmReferences button').click();
    assert.equal(await page.evaluate(()=>window.__reviewWrites.length),0);
    await page.locator('#ref-protein_g').fill('78,5');
    await page.locator('#ref-calories_kcal').fill('1.100');
    await page.locator('#ref-water_ml').fill('2600');
    await page.locator('[data-home-refresh]').click();
    await page.locator('#confirmReferences button').waitFor();
    assert.equal(await page.locator('#ref-protein_g').inputValue(),'78,5');
    await page.locator('#confirmReferences button').click();
    await page.locator('.wkReferences').waitFor({state:'detached'});
    await page.reload();
    await page.locator('.wkGap').first().waitFor();
    await snapshot('confirmed');
    assert.equal(await page.locator('.wkPreview').count(),0);
    assert.equal(await page.locator('.wkReferences').count(),0);
    assert.match(await energy.textContent(),/Meta atingida/);
    assert.match(await protein.textContent(),/85 de 79 g.*\+7 g acima da meta/);
    assert.match(await page.locator('.wkWaterHead').textContent(),/Sem registro.*Meta de 2.600 mL/);
    assert.doesNotMatch(await home.innerText(),/Últimos 7 dias encerrados/);
    await weekToggle.click();
    assert.match(await home.innerText(),/Últimos 7 dias encerrados/);
    const week=Object.fromEntries(await Promise.all(['energy','protein','water'].map(async k=>[k,await page.locator('.wkClosed [data-week-id='+k+'] strong').textContent()])));
    assert.deepEqual(week,{energy:'2.000 kcal',protein:'130 g',water:'1.400 mL'});
    await page.goto(base+'#nutricao');
    await page.locator('[data-nutrition-verdict]').waitFor();
    await checkNoFraction();
    assert.doesNotMatch(await page.locator('#screenHost').textContent(),/vigência (atual )?não (foi )?confirmada|sem meta neste dia/i);
    assert.equal(await page.locator('[data-week-intake],[data-nutrition-week],[data-disclosure="nutrition-trends"],[data-nutrition-window],[data-trend-card]').count(),0);
    await snapshot('nutrition');
    await page.locator((width<500?'#mobileNav':'#primaryNav')+' [data-route="tendencias"]').click();
    await page.locator('[data-trend-period="7"][aria-pressed="true"]').waitFor();
    assert.equal(await page.locator('[data-trend-card]').count(),5);
    await snapshot('trends');
    await page.locator('[data-trend-period="28"]').click();
    await page.locator('[data-trend-period="28"][aria-pressed="true"]').waitFor();
    await snapshot('trends-28');
    await page.goto(base+'#analise');
    await page.locator('[data-report-coverage=protein]').first().waitFor();
    await snapshot('report');
    await checkNoFraction();
    for(const k of ['energy','protein'])assert.equal((await page.locator('[data-calendar-metric='+k+'] .ltsCalendarMetricValue').first().textContent()).split(' ')[0],week[k].split(' ')[0]);
    assert.match(await page.locator('[data-calendar-metric=water] .ltsCalendarMetricValue').first().textContent(),/1.400/);
    await page.goto(base+'#hoje');
    await page.locator('.wkGap').first().waitFor();
    await checkWeeklyAgreement(page);
    await page.goto(base+'#hoje');
    await page.locator('.wkGap').first().waitFor();
    await page.evaluate(()=>{window.__failTable='health_daily_nutrition';});
    await page.locator('[data-home-refresh]').click();
    await page.locator('.wkSync').waitFor();
    assert.equal(await energy.count(),0);
    assert.doesNotMatch(await page.locator('.wkWaterHead').textContent(),/Faltam|atingida/);
    await checkNoFraction();
    assert.deepEqual(await page.evaluate(()=>[window.__reviewWrites.length,window.__reviewWrites[0].mode,window.__reviewDb.health_personal_goals.length,window.__reviewDenied.length]),[1,'insert',2,0]);
    assert.deepEqual(errors,[]);
    assert.ok(!widths.length,'Layout overflow '+JSON.stringify(widths));
    console.log(width,'preview, validation, edit, confirmation, reload, 3 matching weekly averages, source failure and isolated writes passed');
  }catch(e){
    console.error(errors,(await page.locator('#screenHost').innerText()).slice(0,1200));throw e;
  }finally{await context.close();}
}
}finally{await browser.close();}
