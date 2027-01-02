import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdir} from 'node:fs/promises';

// Apply to every authenticated browser context before loading the app. A normal
// app open can request an automatic Polar sync. Keep its status query read-only.
export async function protectHealthRecords(context){
  await context.route(/\/rest\/v1\/|\/functions\/v1\/health-polar-connection(?:[?#]|$)/, route=>{
    const request=route.request();
    if(['GET','HEAD','OPTIONS'].includes(request.method()))return route.fallback();
    if(new URL(request.url()).pathname.endsWith('/health-polar-connection')){
      const action=request.postDataJSON()?.action;
      if(action==='status')return route.fallback();
      if(action==='sync')return route.fulfill({json:{synced:false},headers:{'access-control-allow-origin':'*'}});
    }
    return route.abort();
  });
}

export async function checkTodayFrame(page,expectedBuild){
  await page.waitForLoadState('load');
  // WebKit can fire load before the asynchronous release stylesheet switches
  // from print to all. Check the real layout as soon as the sheet is active.
  await page.waitForFunction(()=>{
    const sheet=document.querySelector('link[href*="release/health.css"]');
    return !sheet||!!sheet.sheet&&sheet.media==='all';
  },null,{timeout:12000});
  await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))));
  const result=await page.evaluate(async build=>{
    await document.fonts.ready;
    const selectors=['.diaryNav','.wkWaterHead strong','[data-week-id=today-energy] strong','[data-week-id=today-protein] strong','[data-current-training] strong','[data-current-weight]'];
    const bottom=Math.min(innerHeight,document.querySelector('#mobileNav')?.getBoundingClientRect().top||innerHeight);
    const host=document.querySelector('#screenHost');
    const fits=selectors.map(selector=>{
      const node=document.querySelector(selector),rect=node?.getBoundingClientRect();
      return !!node?.textContent.trim()&&rect.width>0&&rect.height>0&&rect.top>=-1&&rect.left>=-1&&rect.right<=innerWidth+1&&rect.bottom<=bottom+1;
    });
    const h=document.querySelector('.dayHeading h1'),range=document.createRange();
    range.selectNodeContents(h);
    const rect=range.getBoundingClientRect(),tools=h.closest('.dayHeading').querySelector('.snapTools').getBoundingClientRect(),version=h.nextElementSibling.getBoundingClientRect();
    const top=document.querySelector('.topbar')?.getBoundingClientRect().bottom??0;
    const line=[...range.getClientRects()].filter(r=>r.width>0);
    const heading=line.length===1&&rect.top>=top-1&&rect.left>=0&&rect.right<=tools.left&&tools.right<=innerWidth+1&&
      version.top>=rect.bottom-3&&version.right<=tools.left&&version.height>0&&h.nextElementSibling.hasAttribute('data-app-version');
    return {heading,build:document.querySelector('meta[name=lts-build]')?.content===build,fits,
      overflow:host.scrollWidth>host.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1};
  },expectedBuild);
  if(!result.fits.every(Boolean)||result.overflow)console.log('Today frame geometry only',JSON.stringify(await page.evaluate(()=>[innerWidth,innerHeight,...['#mobileNav','.dayIntro','.diaryNav','.pgDaily','.dayIntake','.dayActivity','[data-current-weight]'].map(s=>{const r=document.querySelector(s)?.getBoundingClientRect();return [s,Math.round(r?.top),Math.round(r?.bottom)];})])));
  assert.deepEqual(result,{heading:true,build:true,fits:[true,true,true,true,true,true],overflow:false});
}

export async function checkWorkComparisons(page){
  await page.locator('.wkExercise').first().waitFor({timeout:60000});
  await page.waitForFunction(()=>{
    const cards=[...document.querySelectorAll('.wkExercise')];
    const checks=cards.map((card,index)=>{
      const block=card.querySelector('[data-work-set-comparison]')||
        document.querySelector(`[data-featured-index="${index}"] [data-work-set-comparison]`);
      const reason=card.querySelector('[data-work-set-reason]');
      if(!block)return !!reason?.innerText.trim()&&reason.getBoundingClientRect().height>0||
        card.hasAttribute('data-missing-equipment')&&document.querySelector('[data-training-reasons]')?.innerText.includes('sem máquina informada');
      const row=card.querySelector('.wkSet[data-work-set-current]');
      const step=block.querySelector('[data-current-step]')?.dataset.currentStep;
      const previous=block.querySelector('[data-work-set-previous]')?.textContent.trim();
      return !!block.getBoundingClientRect().height&&(previous&&row?.querySelector('b')?.innerText===step&&
        !!row?.querySelector('span')?.innerText.trim()&&!block.querySelector('[data-work-set-current]')||
        !!block.querySelector('[data-work-set-reason]')?.innerText.trim());
    });
    const first=(document.querySelector('.wkHome [data-work-set-comparison]')||
      document.querySelector('.wkHome [data-work-set-reason]')||document.querySelector('.wkHome [data-training-verdict]'))?.getBoundingClientRect();
    const bottom=Math.min(innerHeight,document.querySelector('#mobileNav')?.getBoundingClientRect().top||innerHeight);
    return !document.querySelector('[data-work-set-pending]')&&checks.length>0&&checks.every(Boolean)&&!!first&&first.top>=0&&first.bottom<=bottom+1;
  });
}

// This script runs on a disposable second tab. The real session and deployed
// client remain in place. Only synthetic observations survive a reload, in
// this tab's sessionStorage. No image, user identifier or auth material is kept.
function isolateDiaries(){
  const originalFetch=window.fetch.bind(window);
  const storageKey='synthetic-diaries';
  const store=JSON.parse(sessionStorage.getItem(storageKey)||'null')||{
    meals:[],water:[],mealPosts:0,waterPosts:0,workoutPosts:0,scenario:'empty',importRead:false
  };
  const save=()=>sessionStorage.setItem(storageKey,JSON.stringify(store));
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
  const failure=()=>json({code:'synthetic',message:'Synthetic read failure'},403);
  window.__diaryTest={
    snapshot:()=>store,
    scenario(value){
      if(value==='manual'){store.meals=[];store.mealPosts=0;}
      if(value==='workout'){store.water=[];store.waterPosts=0;}
      store.scenario=value;save();
    }
  };
  window.fetch=async(input,init={})=>{
    const url=new URL(input.url||input,location.href),method=(init.method||input.method||'GET').toUpperCase();
    if(url.pathname.includes('/functions/v1/'))return json({configured:false,connected:false});
    if(!url.pathname.startsWith('/rest/v1/'))return originalFetch(input,init);
    const table=url.pathname.split('/').pop(),params=url.searchParams;
    // The real form and RPC client run, but only this exact synthetic set can
    // succeed. No request or identifier from the workout leaves this tab.
    if(url.pathname==='/rest/v1/rpc/health_log_structured_workout'){
      if(method!=='POST'||store.scenario!=='workout'||store.workoutPosts!==0)return failure();
      const text=init.body??await input.clone().text();
      if(typeof text!=='string'||text.length>1500)return failure();
      const body=JSON.parse(text),entry_id=body?.p_payload?.entry_id;
      if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(entry_id))return failure();
      const workout_date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
      const intended={p_payload:{entry_id,workout_date,workout_type:'Treino sintético',location:'Academia de teste',
        duration_minutes:null,calories_kcal:null,notes:null,
        exercises:[{name:'Remada',muscle_group:'Costas',machine:'Teste A',notes:null,
          sets:[{phase:'working',weight:20,weight_unit:'kg',reps:10,notes:null}]}]}};
      const normalized=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
        Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
      if(normalized(body)!==normalized(intended))return failure();
      store.workoutPosts++;store.workoutDate=workout_date;save();
      return json({ok:true,source_record_id:'synthetic-workout'});
    }
    const meal=table==='health_meal_diary',water=table==='health_water_diary';
    const object=new Headers(init.headers||input.headers).get('accept')?.includes('vnd.pgrst.object');
    if(meal||water){
      const rows=meal?store.meals:store.water;
      const id=params.get('entry_id')?.replace(/^eq\./,'');
      if(method==='GET'){
        const result=id?rows.filter(row=>row.entry_id===id):rows;
        return json(object?result[0]:result);
      }
      const text=init.body??await input.clone().text();
      if(text.length>12000||/blob:|data:image|base64|\.png/i.test(text))throw Error('Unexpected media');
      const payload=JSON.parse(text),row=Array.isArray(payload)?payload[0]:payload;
      if(method==='PATCH'&&water){
        const drink=rows.find(r=>r.entry_id===id);
        if(!drink)return failure();
        drink.volume_ml=row.volume_ml;save();return json(object?drink:[drink]);
      }
      if(method!=='POST'||!row.entry_id||!row.entry_date||!row.user_id)return failure();
      delete row.user_id;
      if(meal)store.mealPosts++;else store.waterPosts++;
      row.created_at=new Date().toISOString();
      if(!rows.some(r=>r.entry_id===row.entry_id))rows.unshift(row);
      save();
      await new Promise(resolve=>setTimeout(resolve,water&&store.waterPosts===1?1800:350));
      return json(object?row:[row],201);
    }
    if(method!=='GET')return failure();
    if(store.scenario==='workout'&&store.workoutPosts===1){
      const workout_date=store.workoutDate,workout_source_record_id='synthetic-workout',exercise_source_record_id='synthetic-row';
      if(table==='health_workouts')return json([{source_record_id:workout_source_record_id,workout_date,
        workout_type:'Treino sintético',location:'Academia de teste',is_canonical:true}]);
      if(table==='health_workout_exercises')return json([{source_record_id:exercise_source_record_id,
        workout_source_record_id,workout_date,exercise:'Remada',muscle_group:'Costas',machine:'Teste A',order_index:1}]);
      if(table==='health_workout_sets')return json([{source_record_id:'synthetic-set',workout_source_record_id,
        exercise_source_record_id,workout_date,set_index:1,phase:'working',weight:20,weight_unit:'kg',reps_numeric:10}]);
    }
    if(table==='health_daily_nutrition'){
      if(['nutrition','both'].includes(store.scenario))return failure();
      if(store.scenario==='waterOverlap'){
        return json([{source_record_id:'synthetic-water',nutrition_date:store.water[0].entry_date,
          source:'MyFitnessPal',water_ml:700}]);
      }
      if(store.scenario==='overlap'){
        store.importRead=true;save();
        return json([{source_record_id:'synthetic-mfp',nutrition_date:store.meals[0].entry_date,
          source:'MyFitnessPal',calories_kcal:400,protein_g:26,water_ml:null}]);
      }
    }
    if(table==='health_source_daily_metrics'&&params.get('metric_type')?.includes('dietary_water')&&['water','both'].includes(store.scenario))return failure();
    return json([]);
  };
}

async function photoFile(page){
  const png=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=120;
    const ctx=canvas.getContext('2d'),img=ctx.createImageData(120,120);
    for(let y=0;y<120;y++)for(let x=0;x<120;x++){
      const d=(x+y)%2?18:-18;
      img.data.set(Math.hypot(x-60,y-60)<36?[226+d,222+d,211+d,255]:[245,245,245,255],4*(120*y+x));
    }
    ctx.putImageData(img,0,0);return canvas.toDataURL().split(',')[1];
  });
  return {name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
}

async function oneMeal(page,photo,capture){
  const dialog=page.locator('dialog.ltsMealPilot');
  await page.locator('[data-meal-open]').first().tap();
  await dialog.waitFor();
  const input=name=>dialog.locator('[name='+name+']');
  if(photo){
    assert.equal(await dialog.locator('[data-photo=camera]').getAttribute('capture'),'environment');
    await dialog.locator('[data-photo=gallery]').setInputFiles(await photoFile(page));
    await dialog.locator('button[data-suggest="taco-3"]').tap();
    await input('grams').fill('150');
    assert.equal(await input('kcal').inputValue(),'192');
  }else{
    if(!await input('food').count())await dialog.locator('[data-add]').tap();
    await input('food').fill('Refeição sintética');
    await input('grams').fill('90');
  }
  const kcal=photo?200:150;
  for(const [key,value] of Object.entries({kcal,protein:10,carbs:20,fat:4}))await input(key).fill(String(value));
  const scroller=dialog.locator('.meal-scroll');
  await scroller.evaluate(el=>{el.scrollTop=0;});
  await scroller.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await page.waitForFunction(()=>document.querySelector('.ltsMealPilot .meal-scroll')?.scrollTop>0);
  const confirm=dialog.locator('button[type=submit]');
  assert.ok(await confirm.evaluate(button=>{
    const r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    return r.top>=0&&r.bottom<=innerHeight+1&&r.height>=44&&button.contains(hit);
  }));
  assert.equal(await page.evaluate(()=>window.__diaryTest.snapshot().mealPosts),0);
  await confirm.tap();
  await dialog.waitFor({state:'detached'});
  const assertSaved=async()=>{
    await page.waitForFunction(kcal=>{
      const diary=document.querySelector('[data-meal-diary]');
      return diary?.querySelectorAll('[data-meal-row]').length===1&&
        Number(document.querySelector('[data-meal-kcal]')?.dataset.mealKcal)===kcal&&
        document.querySelector('[data-week-id=today-energy] strong')?.textContent.trim()===String(kcal)&&document.querySelector('[data-kcal=intake] .energyUnit')?.textContent==='kcal'&&
        document.querySelector('[data-week-id=today-protein] strong')?.textContent.trim()==='10 g';
    },kcal);
    assert.ok(await page.evaluate(({kcal,photo})=>{
      const {mealPosts,meals}=window.__diaryTest.snapshot(),item=meals[0]?.items?.[0];
      return mealPosts===1&&meals.length===1&&meals[0].photo_used===photo&&item?.kcal===kcal&&
        item.protein===10&&item.carbs===20&&item.fat===4&&item.grams===(photo?150:90);
    },{kcal,photo}));
  };
  await assertSaved();
  await page.locator('[data-quick-prompt] [data-quick-add="500"]').waitFor({timeout:10000});
  assert.ok(await page.locator('[data-quick-prompt] [data-quick-add="700"]').isVisible());
  assert.equal(await page.evaluate(()=>window.__diaryTest.snapshot().waterPosts),0);
  if(capture)await capture('teste-refeicao');
  await page.reload({waitUntil:'domcontentloaded'});
  await assertSaved();
}

async function workoutWater(page,appUrl,capture){
  await page.evaluate(()=>window.__diaryTest.scenario('workout'));
  await page.goto(appUrl+'#hoje',{waitUntil:'domcontentloaded'});
  await page.reload({waitUntil:'domcontentloaded'});
  const invite=page.locator('#quickWaterNotice [data-quick-prompt]');
  const form=page.locator('#workoutEntryForm');
  await page.locator('.dayTraining [data-entry="workout"]').tap();
  for(const [field,value] of Object.entries({workout_type:'Treino sintético',location:'Academia de teste',
    exercise_name:'Remada',muscle_group:'Costas',machine:'Teste A',weight:'20',reps:'10'})){
    await form.locator('[name="'+field+'"]').fill(value);
  }
  await form.locator('[data-review-workout]').tap();
  await form.locator('[data-workout-review]').waitFor();
  assert.equal(await invite.count(),0);
  assert.equal(await page.evaluate(()=>window.__diaryTest.snapshot().workoutPosts),0);
  await form.locator('button[type=submit]').tap();
  await form.waitFor({state:'detached'});
  const add=invite.locator('[data-quick-add="500"]:enabled');
  await add.waitFor({timeout:10000});
  await page.locator('[data-current-training][data-week-id="synthetic-workout"]').waitFor();
  assert.match(await invite.innerText(),/Bebeu água\?/);
  assert.ok(await page.evaluate(()=>{
    const snapshot=window.__diaryTest.snapshot();
    return snapshot.workoutPosts===1&&snapshot.waterPosts===0&&snapshot.water.length===0;
  }));
  await capture('teste-treino');
  await add.tap();
  const undo=page.locator('#quickWaterNotice [data-quick-undo]');
  await undo.waitFor({timeout:8000});
  await page.waitForFunction(()=>{
    const row=window.__diaryTest.snapshot();
    return row.waterPosts===1&&row.water.length===1&&row.water[0].volume_ml===500&&
      row.water[0].entry_date===row.workoutDate&&document.querySelector('[data-water-status]')?.textContent==='500 mL'&&
      document.querySelector('.wkWaterHead strong')?.textContent.trim()==='500 mL';
  });
  assert.equal(await invite.count(),0);
  await capture('teste-agua');
  await undo.tap();
  const undone=()=>page.waitForFunction(()=>{
    const row=window.__diaryTest.snapshot();
    return row.workoutPosts===1&&row.waterPosts===1&&row.water.length===1&&row.water[0].volume_ml===0&&
      document.querySelector('[data-water-status]')?.textContent==='Sem registro'&&
      !!document.querySelector('.wkWaterHead [data-empty-diary]');
  });
  await undone();
  await page.reload({waitUntil:'domcontentloaded'});
  await undone();
  assert.equal(await invite.count(),0);
}

async function waterFailures(page){
  const water=page.locator('.wkWater').first();
  const add=water.locator('[data-water-action=add][data-water-value="250"]');
  const ready=()=>page.waitForFunction(()=>!!document.querySelector('[data-water-action=add]:enabled'));
  const total=async n=>{
    await page.waitForFunction(n=>document.querySelector('.wkWaterHead strong')?.textContent.includes(n+' mL')&&
      !!document.querySelector('.wkWaterHead [data-water-partial]')&&!!document.querySelector('[data-water-action=add]:enabled'),n);
  };
  for(const [scenario,expected] of [['nutrition',250],['water',500],['both',750]]){
    await page.evaluate(s=>window.__diaryTest.scenario(s),scenario);
    await page.reload({waitUntil:'domcontentloaded'});
    await ready();
    if(expected===250){
      await water.locator('summary').first().click();
      const custom=water.locator('input[data-water-draft^="new-"]');
      await custom.fill('375');
      await page.locator('[data-home-refresh]').tap();
      await ready();
      assert.equal(await custom.inputValue(),'375');
      await custom.fill('');
      await water.locator('summary').first().click();
    }
    await add.tap();
    if(expected===250)assert.ok(await add.isDisabled());
    else await page.locator('#repeatWater button[value=repeat]').tap();
    await total(expected);
    assert.ok(await page.evaluate(n=>{
      const {water,waterPosts}=window.__diaryTest.snapshot();
      return waterPosts===n&&water.length===n&&water.every(row=>row.volume_ml===250)&&new Set(water.map(r=>r.entry_id)).size===n;
    },expected/250));
  }
  await page.reload({waitUntil:'domcontentloaded'});
  await total(750);
  assert.equal(await water.locator('.wkWaterWeekly').count(),0,'An incomplete, empty week is hidden. Today is not a closed day.');
  await water.locator('summary').first().tap();
  const row=water.locator('.wkDrink').first();
  const recordedDay=await page.evaluate(()=>window.__diaryTest.snapshot().water[0].entry_date);
  assert.equal(await row.locator('input[type=date][data-water-day]').inputValue(),recordedDay);
  await row.locator('input[type=number]').fill('350');
  await row.locator('[data-water-action=correct]').tap();
  await total(850);
  await row.locator('[data-water-action=undo]').tap();
  await total(500);
  await page.reload({waitUntil:'domcontentloaded'});
  await total(500);
}

export async function verifyNativeDiaryMobile(context,appUrl,expectedBuild){
  const page=await context.newPage();
  const capture=async name=>{
    const directory=process.env.LTS_TEST_CAPTURE;
    if(!directory||new URL(appUrl).hostname!=='localhost'||page.viewportSize()?.width!==390)return;
    await mkdir(directory,{recursive:true,mode:0o700});
    await page.screenshot({path:path.join(directory,name+'.png'),scale:'css',animations:'disabled'});
  };
  let escaped=0,stage='setup';
  try{
    // Defense in depth. Even a regression bypassing fetch cannot write to
    // production or upload the synthetic image over another channel.
    await page.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if(['GET','HEAD'].includes(request.method())&&(url.origin===new URL(appUrl).origin||url.hostname==='cdn.jsdelivr.net'||url.protocol==='blob:'))return route.fallback();
      escaped++;return route.abort();
    });
    await page.addInitScript(isolateDiaries);
    await page.goto(appUrl+'#hoje',{waitUntil:'domcontentloaded'});
    await page.locator('[data-meal-open]:enabled').first().waitFor();
    await checkTodayFrame(page,expectedBuild);
    stage='photo';await oneMeal(page,true);
    console.log('Published iPhone profile: synthetic photo suggestion, edit, scroll, touch, reload, one diary entry and correct day totals passed.');
    stage='manual';
    await page.evaluate(()=>window.__diaryTest.scenario('manual'));
    await page.locator('[data-home-refresh]').tap();
    await page.waitForFunction(()=>!document.querySelector('[data-meal-row]')&&!!document.querySelector('[data-meal-open]:enabled'));
    await oneMeal(page,false,capture);
    console.log('Published iPhone profile: manual edit, scroll, touch, reload, one diary entry and correct day totals passed.');
    stage='overlap';
    await page.evaluate(()=>window.__diaryTest.scenario('overlap'));
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('[data-meal-choice=use_imported]').first().waitFor();
    assert.ok(await page.evaluate(()=>window.__diaryTest.snapshot().importRead));
    await checkTodayFrame(page,expectedBuild);
    assert.equal(await page.locator('[data-week-id=today-energy] strong').innerText(),'150');
    for(const [choice,energy,protein] of [['use_imported',400,26],['use_native',150,10]]){
      await page.locator('[data-meal-choice='+choice+']').first().tap();
      const checkSource=()=>page.waitForFunction(({energy,protein,choice})=>
        document.querySelector('[data-week-id=today-energy] strong')?.textContent.trim()===String(energy)&&
        document.querySelector('[data-week-id=today-protein] strong')?.textContent.trim()===protein+' g'&&
        document.querySelector('[data-meal-choice='+choice+']')?.getAttribute('aria-pressed')==='true'&&
        document.querySelectorAll('[data-meal-diary] [data-meal-row]').length===1,{energy,protein,choice});
      await checkSource();
      await page.reload({waitUntil:'domcontentloaded'});
      await checkSource();
    }
    console.log('MyFitnessPal synthetic overlap: 150 or 400 kcal and matching protein after switching sources and reloading, never summed; one native meal.');
    stage='water';await waterFailures(page);
    console.log('Synthetic +250 once per tap with nutrition, imported water and both unavailable: partial readings, delayed lock, correction, undo and reload passed.');
    for(const [route,selector] of [['nutricao','[data-nutrition-water]'],['analise','#reportHydration']]){
      stage='water-'+route;
      await page.goto(appUrl+'#'+route,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(selector=>{
        const text=document.querySelector(selector)?.textContent||'';
        return text.includes('500 mL')&&/parcial/i.test(text);
      },selector);
    }
    console.log('Nutrition and historical report both show the same partial 500 mL diary total.');
    stage='water-choice';
    await page.evaluate(()=>window.__diaryTest.scenario('waterOverlap'));
    await page.goto(appUrl+'#hoje',{waitUntil:'domcontentloaded'});
    await page.reload({waitUntil:'domcontentloaded'});
    const chooser=page.locator('.wkWaterActions [data-water-action=use_imported]').first();
    await chooser.waitFor();
    assert.equal(await page.locator('.wkWaterHead strong').innerText(),'Conciliar');
    await chooser.tap();
    await page.waitForFunction(()=>document.querySelector('.wkWaterHead strong')?.textContent==='700 mL'&&!!document.querySelector('[data-water-action=add]:enabled'));
    for(const [route,selector] of [['nutricao','[data-nutrition-water] strong'],['analise','#reportHydration .ltsReportValue']]){
      stage='water-choice-'+route;
      await page.goto(appUrl+'#'+route,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(selector=>document.querySelector(selector)?.textContent.includes('700 mL'),selector);
    }
    stage='quick-water';
    // Page-level network block and the synthetic fetch interceptor above
    // remain installed. This test must never submit a real drink.
    await page.goto(appUrl+'#nutricao',{waitUntil:'domcontentloaded'});
    const quick=page.locator('[data-card-water="700"]:enabled');
    await quick.waitFor();
    const prior=await page.evaluate(()=>window.__diaryTest.snapshot().waterPosts);
    await quick.tap();
    // Verify one native bottle, with a separate undo targeting the very same id.
    const repeat=page.locator('#repeatWater[open] button[value=repeat]');
    await repeat.or(page.locator('#quickWaterNotice [data-quick-undo]')).first().waitFor();
    if(await repeat.isVisible())await repeat.tap();
    await page.waitForFunction(n=>{
      const row=window.__diaryTest.snapshot();
      return row.waterPosts===n+1&&row.water[0]?.volume_ml===700;
    },prior);
    await page.locator('#quickWaterNotice [data-quick-undo]').tap({timeout:8000});
    await page.waitForFunction(n=>{
      const row=window.__diaryTest.snapshot();
      return row.waterPosts===n+1&&row.water[0]?.volume_ml===0;
    },prior);
    await page.locator('#quickWaterNotice [data-quick-undo]').waitFor({state:'hidden'});
    console.log('Synthetic mobile diary: optional meal water prompt, confirmed Nutrition repeat, one write and 5-second undo verified.');
    stage='workout-water';await workoutWater(page,appUrl,capture);
    console.log('Isolated workout: one reviewed set, no automatic drink, optional +500 mL, one write, undo and reload passed.');
    assert.equal(escaped,0);
    console.log('Selected 700 mL import vs. 500 mL native: same single total in Today, Nutrition and historical report. No remote writes.');
  }catch(error){
    console.log('Isolated iPhone diary failure: '+stage+' ('+error.name+'), blocked external requests: '+escaped);
    throw error;
  }finally{await page.close();}
}

// Check the line rectangles themselves. WebKit can include an invisible
// trailing space at a soft wrap in scrollWidth when overflow is visible.
export async function checkOpeningText(page,selector){
  await page.waitForFunction(selector=>{
    const el=document.querySelector(selector);
    if(!el?.innerText.trim())return false;
    const style=getComputedStyle(el),box=el.getBoundingClientRect(),range=document.createRange();
    range.selectNodeContents(el);
    const lines=[...range.getClientRects()].filter(r=>r.width>0);
    return box.width>0&&box.height>0&&box.left>=-1&&box.right<=innerWidth+1&&
      style.visibility==='visible'&&lines.length>0&&lines.every(r=>r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-2&&r.bottom<=box.bottom+2);
  },selector,{timeout:12000});
}
