import {checkWeeklyAgreement} from './weekly-surface-check.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,webkit} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';
import {syntheticNutritionPlanRow} from '../preview/compact-evidence/tests/documented-nutrition-plan-fixture.mjs';
import {checkTodayFrame,checkOpeningText} from './native-diary-auth.mjs';

// No outside requests, real sessions, clinical records or fixed personal targets.
const root=path.resolve(process.argv[2]||fileURLToPath(new URL('./',import.meta.url)));
const build=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/name="lts-build" content="([^"]+)"/)[1];
const base='http://localhost:17970/v2/';
const plan=syntheticNutritionPlanRow();
plan.nutrition_plan.daily_targets.protein_g.value=130.5;
const db={
  health_documents:[plan],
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
  const snapshot=async name=>{
    const wide=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1||document.getElementById('screenHost').scrollWidth>document.getElementById('screenHost').clientWidth+1);
    if(wide){
      const geometry=await page.evaluate(()=>{
        const host=document.getElementById('screenHost'),limit=host.getBoundingClientRect().right;
        return [innerWidth,document.documentElement.scrollWidth,host.clientWidth,host.scrollWidth,
          ...[...host.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>limit+1)
            .slice(0,12).map(n=>[n.tagName,n.getAttribute('class'),Math.ceil(n.getBoundingClientRect().right)])];
      });
      assert.fail(name+' overflow '+width+' '+JSON.stringify(geometry));
    }
    if(process.env.LTS_EVIDENCE)await page.screenshot({path:path.join(process.env.LTS_EVIDENCE,name+'-'+width+'.png')});
  };
  const checkNoFraction=async()=>{
    assert.doesNotMatch(await page.locator('#screenHost').innerText(),/\b[01]\/1\b|Fonte indisponível|Sem meta neste dia/i);
  };
  try{
    await page.goto(base+'#hoje');
    const home=page.locator('.wkHome'),energy=page.locator('[data-week-id=today-energy]'),protein=page.locator('[data-week-id=today-protein]');
    await page.locator('.wkReferences').waitFor();
    await checkTodayFrame(page,build);
    await snapshot('preview');
    assert.equal(await page.locator('.wkPreview').count(),3);
    assert.equal(await page.locator('[data-training-dates]').innerText(),'15/12 a 21/12/2026');
    assert.match(await page.locator('[data-current-weight]').innerText(),/Último peso há 9 dias/i);
    await page.locator('[data-current-weight]').click();
    await page.locator('#bodyEntryForm [name=weight_kg]').waitFor();
    await page.locator('#closeEntry').click();
    await page.goto(base+'#evolucao');
    await page.locator('[data-weight-verdict]').waitFor();
    assert.match(await page.locator('[data-weight-verdict]').innerText(),/Último peso há 9 dias/);
    await snapshot('weight');
    await page.locator('.weightEntry').click();
    await page.locator('#bodyEntryForm').waitFor();
    await page.locator('#closeEntry').click();
    await page.goto(base+'#bio');
    await page.locator('[data-bio-conditions]').first().waitFor();
    assert.equal(await page.locator('.compositionMetricDelta').count(),3);
    await checkOpeningText(page,'.ltsCompositionV2 .ltsPageHeader p');
    assert.match(await page.locator('[data-next-measurement]').innerText(),/10\/01\/2027/);
    assert.doesNotMatch(await page.locator('#screenHost').innerText(),/necessárias duas medições|Sem par comparável/);
    await snapshot('composition');
    await page.goto(base+'#tratamentos');
    await page.locator('[data-protocol-verdict]').waitFor();
    assert.match(await page.locator('[data-latest-applications] [data-protocol-dates]').innerText(),/27\/12\/2026.*20\/12\/2026/);
    assert.equal(await page.locator('.protocolSummaryCard [data-protocol-dates]').count(),2);
    await snapshot('protocols');
    await page.goto(base+'#dados');
    await page.locator('[data-app-version]').waitFor();
    assert.ok((await page.locator('[data-app-version]').innerText()).endsWith(build.slice(build.lastIndexOf('.'))));
    await snapshot('data-version');
    await page.goto(base+'#hoje');
    await page.locator('.wkReferences').waitFor();
    await checkNoFraction();
    assert.equal(await page.evaluate(()=>window.__reviewWrites.length),0);
    assert.match(await energy.textContent(),/1.100 de 2.000 kcal.*Faltam 900 kcal/);
    assert.match(await protein.textContent(),/85 de 130,5 g.*Faltam ~46 g/);
    assert.match(await page.locator('.wkWaterHead').textContent(),/Nada registrado.*Faltam 2.400 mL/);
    assert.match(await page.locator('.wkWaterWeekly').textContent(),/15\/12 a 21\/12\/2026.*1.400 mL.*1\/7/);
    await page.locator('.wkReferences summary').click();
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
    assert.match(await protein.textContent(),/85 de 78,5 g.*\+6,5 g acima da referência/);
    assert.match(await page.locator('.wkWaterHead').textContent(),/Faltam 2.600 mL/);
    assert.match(await home.innerText(),/Últimos 7 dias encerrados/);
    const week=Object.fromEntries(await Promise.all(['energy','protein','water'].map(async k=>[k,await page.locator('.wkClosed [data-week-id='+k+'] strong').textContent()])));
    assert.deepEqual(week,{energy:'2.000 kcal',protein:'130 g',water:'1.400 mL'});
    await page.goto(base+'#nutricao');
    await page.locator('[data-nutrition-week]').waitFor();
    await checkNoFraction();
    assert.doesNotMatch(await page.locator('#screenHost').textContent(),/vigência (atual )?não (foi )?confirmada|sem meta neste dia/i);
    for(const [k,v] of Object.entries(week))assert.ok((await page.locator('[data-week-intake='+k+']').innerText()).includes(v));
    await snapshot('nutrition');
    await page.locator('[data-nutrition-window][data-period="30"]').click();
    await page.locator('[data-nutrition-window][data-period="30"][aria-pressed="true"]').waitFor();
    await page.goto(base+'#analise');
    await page.locator('[data-report-kpi=protein]').first().waitFor();
    await snapshot('report');
    await checkNoFraction();
    for(const k of ['energy','protein'])assert.equal(await page.locator('[data-report-kpi='+k+'] b').first().innerText(),week[k].split(' ')[0]);
    assert.match(await page.locator('[data-report-signal=water]').first().innerText(),/1.400/);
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
    console.log(width,'preview, validation, edit, confirmation, reload, 3 matching weekly averages, source failure and isolated writes passed');
  }catch(e){
    console.error(errors,(await page.locator('#screenHost').innerText()).slice(0,1200));throw e;
  }finally{await context.close();}
}
}finally{await browser.close();}
