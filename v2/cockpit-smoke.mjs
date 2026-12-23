import { chromium } from 'playwright';
import {mkdirSync} from 'node:fs';

const evidenceDir='v2/public-audit-evidence';
mkdirSync(evidenceDir,{recursive:true});

async function noOverflow(page,label,route){const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);if(overflow>3)throw new Error(`${label}/${route}: horizontal overflow ${overflow}px`);}
async function trainingFinalRendererGuard(page,label){
  await page.evaluate(async()=>{
    const core=await import('./src/core.js');
    const training=await import('./src/training-reference-v2.js');
    core.state.data=core.fixtureData();
    core.state.domainStatus={workouts:'ready',exercises:'ready',sets:'ready'};
    core.state.ui.openWorkout=null;
    core.state.ui.productTrainingView='summary';
    document.body.dataset.productRoute='treinos';
    document.querySelectorAll('#primaryNav [data-route],#mobileNav [data-route]').forEach(button=>button.classList.toggle('active',button.dataset.route==='treinos'));
    document.querySelector('#screenHost').innerHTML=training.renderProductTraining();
  });
  await page.waitForSelector('.ltsTrainingReference',{timeout:5000});
  const latest=page.locator('[data-coach-latest]');
  if(await latest.evaluate(el=>el.open))throw new Error('Latest session should open on demand');
  await latest.locator(':scope > summary').click();
  await page.locator('.v2ExerciseList').waitFor();
  const result=await page.evaluate(()=>{
    const rgb=s=>{const m=String(s||'').match(/rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/);return m?[+m[1],+m[2],+m[3]]:null;};
    const lum=v=>{const c=v/255;return c<=.03928?c/12.92:((c+.055)/1.055)**2.4;};
    const contrast=(a,b)=>{const x=rgb(a),y=rgb(b);if(!x||!y)return 0;const l1=.2126*lum(x[0])+.7152*lum(x[1])+.0722*lum(x[2]),l2=.2126*lum(y[0])+.7152*lum(y[1])+.0722*lum(y[2]);return(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);};
    const samples=[...document.querySelectorAll('.ltsRefTrainMetric strong,.ltsRefHrNumbers b,.ltsRefOverviewGrid b')].map(el=>({text:(el.textContent||'').trim(),ratio:contrast(getComputedStyle(el).color,getComputedStyle(el.parentElement).backgroundColor),color:getComputedStyle(el).color,bg:getComputedStyle(el.parentElement).backgroundColor}));
    const preview=document.querySelector('.ltsRefExercisePreview');
    const copy=preview?.querySelector(':scope > div');
    const button=preview?.querySelector(':scope > button');
    const rect=e=>e?e.getBoundingClientRect():null;
    const p=rect(preview),c=rect(copy),b=rect(button);
    const overlap=Boolean(c&&b&&!(c.right<=b.left||b.right<=c.left||c.bottom<=b.top||b.bottom<=c.top));
    return{samples,preview:Boolean(preview),previewContained:Boolean(p&&c&&b&&c.left>=p.left-1&&b.right<=p.right+1),overlap};
  });
  if(result.samples.length<6)throw new Error(`${label}/treinos: expected mobile metric values are missing`);
  const bad=result.samples.filter(x=>!x.text||x.ratio<4.5);
  if(bad.length)throw new Error(`${label}/treinos: unreadable metric contrast ${JSON.stringify(bad)}`);
  if(!result.preview||!result.previewContained||result.overlap)throw new Error(`${label}/treinos: exercise preview collapsed or overlapping ${JSON.stringify(result)}`);
  await noOverflow(page,label,'treinos');
  await page.screenshot({path:`${evidenceDir}/${label}-training-summary.png`,fullPage:true});

  await page.evaluate(async()=>{
    const core=await import('./src/core.js');
    const training=await import('./src/training-reference-v2.js');
    core.state.ui.productTrainingView='exercises';
    document.querySelector('#screenHost').innerHTML=training.renderProductTraining();
  });
  await page.waitForSelector('.ltsTrainingReference[data-training-view="exercises"] .ltsRefExerciseCard',{timeout:5000});
  const exercises=await page.evaluate(()=>{
    const card=document.querySelector('.ltsRefExerciseCard');
    const header=card?.querySelector(':scope > header');
    const copy=header?.querySelector(':scope > div:nth-child(2)');
    const title=copy?.querySelector('b');
    const sets=card?.querySelector('.ltsRefSetTable');
    const action=card?.querySelector('.ltsRefExerciseHistory');
    const rect=el=>el?.getBoundingClientRect()||null;
    const c=rect(card),h=rect(header),x=rect(copy),t=rect(title),s=rect(sets),a=rect(action);
    const fontSizes=[...card.querySelectorAll('b,small,span,i,em,button')].map(el=>parseFloat(getComputedStyle(el).fontSize));
    return{
      display:getComputedStyle(card).display,
      cardWidth:c?.width||0,
      headerWidth:h?.width||0,
      copyWidth:x?.width||0,
      titleWidth:t?.width||0,
      setsBelow:Boolean(h&&s&&s.top>=h.bottom-1),
      actionWidth:a?.width||0,
      actionHeight:a?.height||0,
      actionInHeader:Boolean(action&&header?.contains(action)),
      actionLabel:action?.getAttribute('aria-label')||'',
      actionContained:Boolean(a&&h&&a.left>=h.left&&a.right<=h.right+1&&a.top>=h.top-1&&a.bottom<=h.bottom+1),
      minFont:Math.min(...fontSizes)
    };
  });
  if(exercises.display!=='block')throw new Error(`${label}/treinos: final exercise card inherited the legacy grid ${JSON.stringify(exercises)}`);
  if(exercises.headerWidth<exercises.cardWidth*.85||exercises.copyWidth<110||exercises.titleWidth<110)throw new Error(`${label}/treinos: exercise identity is crushed ${JSON.stringify(exercises)}`);
  if(!exercises.setsBelow||exercises.actionWidth<43.5||exercises.actionHeight<43.5||!exercises.actionInHeader||!exercises.actionContained||exercises.actionLabel!=='Histórico deste exercício')throw new Error(`${label}/treinos: exercise detail hierarchy is broken ${JSON.stringify(exercises)}`);
  if(exercises.minFont<9.5)throw new Error(`${label}/treinos: exercise detail contains unreadable type ${JSON.stringify(exercises)}`);
  await noOverflow(page,label,'treinos-exercises');
  await page.screenshot({path:`${evidenceDir}/${label}-training-exercises.png`,fullPage:true});
}
async function run(viewport,label){
  const browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.goto('http://127.0.0.1:4173/?fixture=1#hoje',{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#app:not(.hidden)');
  await page.waitForFunction(()=>document.querySelector('#screenHost h1')?.textContent==='Visão geral da sua saúde');
  const text=(await page.locator('#screenHost').textContent())||'';
  for(const expected of ['assistente longitudinal','Composição corporal','Treinos','Nutrição','Recuperação','Exames','Peso corporal','Resumo da janela','O que mudou','Últimos acontecimentos','Dados a completar'])if(!text.includes(expected))throw new Error(`${label}: longitudinal home missing ${expected}`);
  if((await page.locator('.cockpitStatus').count())!==5)throw new Error(`${label}: cockpit should expose five executive domains`);
  if(!text.includes('Sem dado de ingestão de água')||!text.includes('Água corporal da bioimpedância é outra medida e não entra como consumo.'))throw new Error(`${label}: hydration boundary is not explicit`);
  if(!await page.locator('#analysisPeriod').isVisible())throw new Error(`${label}: period filter missing from cockpit`);
  await page.selectOption('#analysisPeriod','90');
  await page.waitForFunction(()=>document.querySelector('[data-executive-dashboard]')?.dataset.period==='90');
  if((await page.locator('.cockpitChart svg').count())<1)throw new Error(`${label}: main filtered chart missing`);
  await page.locator('[data-home-metric="fat"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-home-metric="fat"]')?.getAttribute('aria-selected')==='true'&&document.querySelector('.cockpitTrend h2')?.textContent==='Gordura corporal');
  await noOverflow(page,label,'hoje');

  const audit=await page.evaluate(async()=>{
    const {executiveCockpitModel,activitySleepSnapshot}=await import('./src/today-screen.js');
    const status={body:'ready',workouts:'ready',exercises:'ready',sets:'ready',nutrition:'ready',labs:'ready',metrics:'ready',sourceMetrics:'ready'};
    const data={
      body:[{measured_at:'2026-08-01',weight_kg:100,skeletal_muscle_mass_kg:49,fat_mass_kg:14,body_fat_pct:14,source:'same'},{measured_at:'2026-08-20',weight_kg:99,skeletal_muscle_mass_kg:49.5,fat_mass_kg:13.2,body_fat_pct:13.3,source:'same'}],
      workouts:[{source_record_id:'w1',workout_date:'2026-07-10',workout_type:'Upper',is_canonical:true,record_status:'validated'},{source_record_id:'w2',workout_date:'2026-07-20',workout_type:'Lower',is_canonical:true,record_status:'validated'},{source_record_id:'w3',workout_date:'2026-08-10',workout_type:'Upper',is_canonical:true,record_status:'validated'},{source_record_id:'w4',workout_date:'2026-08-20',workout_type:'Lower',is_canonical:true,record_status:'validated'}],
      exercises:[{source_record_id:'e1',workout_source_record_id:'w1',workout_date:'2026-07-10',exercise:'Supino',machine:'A',muscle_group:'Peito'},{source_record_id:'e2',workout_source_record_id:'w2',workout_date:'2026-07-20',exercise:'Extensora',machine:'B',muscle_group:'Quadríceps'},{source_record_id:'e3',workout_source_record_id:'w3',workout_date:'2026-08-10',exercise:'Supino',machine:'A',muscle_group:'Peito'},{source_record_id:'e4',workout_source_record_id:'w4',workout_date:'2026-08-20',exercise:'Extensora',machine:'B',muscle_group:'Quadríceps'}],
      sets:[{source_record_id:'s1',exercise_source_record_id:'e1',workout_source_record_id:'w1',workout_date:'2026-07-10',weight:80,weight_unit:'kg'},{source_record_id:'s2',exercise_source_record_id:'e3',workout_source_record_id:'w3',workout_date:'2026-08-10',weight:85,weight_unit:'kg'}],
      nutrition:[{nutrition_date:'2026-08-18',calories_kcal:2200,protein_g:160,water_ml:null},{nutrition_date:'2026-08-19',calories_kcal:2300,protein_g:170,water_ml:null},{nutrition_date:'2026-08-19',calories_kcal:9999,protein_g:999,water_ml:4000}],
      labs:[{collection_date:'2026-08-15',laboratory:'Lab',biomarker:'Glicose',result_numeric:90,unit:'mg/dL'}],
      metrics:[{measured_at:'2026-08-20T12:00:00Z',metric_type:'active_energy_kcal',value:650,unit:'kcal',source:'Apple Health ActivitySummary'},{measured_at:'2099-01-01T12:00:00Z',metric_type:'active_energy_kcal',value:9999,unit:'kcal',source:'Other Device'}],
      sourceMetrics:[{metric_date:'2026-08-18',metric_type:'sleep_duration_h',value:7.2,unit:'h',canonical_status:'candidate',source_name:'Apple Watch',source_family:'apple_watch'},{metric_date:'2026-08-18',metric_type:'sleep_duration_h',value:6.8,unit:'h',canonical_status:'held',source_name:'Polar Flow',source_family:'polar_flow'}]
    };
    const m=executiveCockpitModel(data,status,'30'),a=activitySleepSnapshot(data,status);
    return{nutritionDays:m.nutrition.days,waterDays:m.water.length,sleepSources:m.sleep.sources.length,energy:a.activeEnergy.row?.value,topGroups:m.training.topGroups.map(x=>x.label),bodyAvailable:m.body.available};
  });
  if(audit.nutritionDays!==1)throw new Error(`${label}: ambiguous nutrition day entered cockpit averages`);
  if(audit.waterDays!==0)throw new Error(`${label}: ambiguous or missing water was promoted`);
  if(audit.sleepSources!==2)throw new Error(`${label}: sleep sources were consolidated`);
  if(audit.energy!==650)throw new Error(`${label}: non-approved activity source entered cockpit`);
  if(!audit.topGroups.includes('Peito')||!audit.topGroups.includes('Quadríceps'))throw new Error(`${label}: structured training groups missing`);
  if(!audit.bodyAvailable)throw new Error(`${label}: comparable body pair not recognized`);
  await page.evaluate(()=>{location.hash='#analise'});
  await page.waitForFunction(()=>document.querySelector('#screenHost h1')?.textContent==='Recuperação & análises');
  const insightText=(await page.locator('#screenHost').textContent())||'';
  if(!insightText.includes('Resumo executivo')||!insightText.includes('Protocolos'))throw new Error(`${label}: Insights route regressed`);
  await noOverflow(page,label,'insights');
  await trainingFinalRendererGuard(page,label);
  if(errors.length)throw new Error(`${label}: browser errors ${errors.join(' | ')}`);
  await browser.close();
}
await run({width:1440,height:1000},'desktop');
await run({width:390,height:844},'mobile');
console.log('LTS Health cockpit v3 smoke passed');
