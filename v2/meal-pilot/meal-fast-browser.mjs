// Standalone mobile regression. Serve only local files and an in-memory SDK.
// No live account, database, device storage or food-service requests.
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,webkit} from 'playwright';
import {reviewService} from '../synthetic-review-service.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const base='http://127.0.0.1:17549/v2/';
const timezoneId='America/Sao_Paulo';
const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:timezoneId,year:'numeric',month:'2-digit',day:'2-digit'});
const today=localDate.format(new Date());
const yesterday=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
const owner='synthetic-review-user';
const breakfast={
  user_id:owner,kind:'meal',entry_id:'a53c4ae2-9796-4f42-8578-08f1a70b40b2',
  entry_date:yesterday,created_at:yesterday+'T10:30:00.000Z',photo_used:false,
  meal_slot:'breakfast',shortcut_name:'Meu café',reverses:null,
  items:[
    {food:'Ovo cozido',grams:100,unitCount:2,kcal:146,protein:13,carbs:1,fat:10,fiber:0},
    {food:'Pão francês',grams:50,unitCount:1,kcal:150,protein:4,carbs:29.3,fat:1.6,fiber:1.2}
  ]
};

function installDiary(owner,today){
  const sdk=window.supabase.createClient(),from=sdk.from;
  const db=window.__reviewDb;
  if(sessionStorage.getItem('qa-payload'))db.health_meal_suggestions[0].payload=JSON.parse(sessionStorage.getItem('qa-payload'));
  const rows=db.health_meal_diary=JSON.parse(sessionStorage.getItem('qa-diary')||'null')||db.health_meal_diary;
  const writes=window.__reviewWrites=JSON.parse(sessionStorage.getItem('qa-writes')||'[]');
  sdk.from=table=>{
    const query=from(table);
    if(table==='health_meal_diary'){
      // Freeze reads at their request time, then release them out of order.
      const read=query.then.bind(query);
      query.then=(ok,fail)=>read(result=>{
        if(!window.holdReads)return ok(result);
        window.delayed.push(()=>ok(result));
      },fail);
    }
    if(table==='health_meal_diary')query.upsert=(row,options)=>{
      if(row.user_id!==owner||row.entry_date!==today||!row.entry_id||!options?.ignoreDuplicates||
         !['meal','undo'].includes(row.kind)||JSON.stringify(row).match(/blob:|data:image/i))
        throw Error('Unexpected write');
      if(row.kind==='undo'&&!rows.some(r=>r.entry_id===row.reverses&&r.entry_date===today&&r.kind==='meal'))
        throw Error('Cannot undo a different meal');
      writes.push({id:row.entry_id,kind:row.kind});
      if(!rows.some(r=>r.entry_id===row.entry_id))rows.push({...row,created_at:new Date().toISOString()});
      sessionStorage.setItem('qa-diary',JSON.stringify(rows));
      sessionStorage.setItem('qa-writes',JSON.stringify(writes));
      return {abortSignal:async()=>({error:null})};
    };
    return query;
  };
  window.supabase.createClient=()=>sdk;
}
const sdk=reviewService({health_meal_diary:[breakfast],health_meal_suggestions:[{user_id:owner,payload:{foods:[],combos:[]}}]})+
  ';('+installDiary.toString()+')('+JSON.stringify(owner)+','+JSON.stringify(today)+');';
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined});
const dir=process.env.LTS_TEST_CAPTURE,errors=[];
let page;
try{
  if(dir)await mkdir(dir,{recursive:true});
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,timezoneId,serviceWorkers:'block'});
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(req.method()!=='GET'){errors.push('Unexpected write');return route.abort();}
    if(url.pathname.endsWith('/supabase.js'))return route.fulfill({body:sdk,contentType:'application/javascript'});
    if(!url.href.startsWith(base))return route.abort();
    const file=path.resolve(root,url.pathname.slice(4)||'index.html');
    if(!file.startsWith(root)||!await readFile(file).then(()=>true,()=>false))return route.abort();
    return route.fulfill({path:file});
  });
  page=await context.newPage();
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(8000);
  let captureTime=0;
  const capture=async title=>{
    if(!dir)return;
    const start=performance.now();
    await page.screenshot({path:path.join(dir,'refeicao-'+title+'-390.png'),scale:'css'});
    captureTime+=performance.now()-start;
  };
  const snapshot=()=>page.evaluate(()=>({rows:window.__reviewDb.health_meal_diary,writes:window.__reviewWrites,
    denied:window.__reviewDenied}));
  const surface=page.locator('.ltsNutritionProduct');
  const search=page.locator('[data-fast-search]:visible').first();
  const breakfastButton=page.locator('[data-quick-combo]:visible').filter({hasText:/Meu café/i}).first();
  const dialog=page.locator('dialog.ltsMealPilot');
  const query=dialog.locator('[data-food-query]');
  const cart=dialog.locator('[data-items]');
  const confirm=dialog.locator('button[type=submit]');
  const undo=page.locator('[data-meal-undo]:visible').first();
  const inlineChoice=surface.locator('[data-food-pick]:visible').first();
  const dialogChoice=dialog.locator('[data-food-pick]:visible').first();
  const kcal=page.locator('[data-meal-kcal]').first();
  const waitTotal=async n=>page.waitForFunction(total=>Number(document.querySelector('[data-meal-kcal]')?.dataset.mealKcal)===total,n);
  const measuredStart=()=>performance.now()-captureTime;
  const elapsed=start=>Math.round(measuredStart()-start);
  const pause=async()=>page.waitForTimeout(450); // Budget for choosing a result, not a readiness check.
  const assertFits=async locator=>assert.ok(await locator.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'390 px overflow');
  const checkCart=async n=>{
    assert.equal(await cart.locator('[name=grams]').count(),n);
    assert.equal(await cart.locator('[name=unitCount]').count(),n);
    assert.ok(await cart.locator('[name=grams]').evaluateAll(list=>list.every(el=>Number(el.value.replace(',','.'))>0)));
  };
  await page.goto(base+'#nutricao');
  await search.waitFor();await breakfastButton.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  await assertFits(surface);
  assert.ok(await search.evaluate(el=>el.getBoundingClientRect().bottom<innerHeight));
  await capture('nutricao');

  // Two taps to confirm a saved combo, no write at selection.
  const comboStart=measuredStart();
  await breakfastButton.tap();
  await dialog.waitFor();
  await checkCart(2);
  assert.equal((await snapshot()).writes.length,0);
  assert.equal(await cart.locator('[name=unitCount]').first().inputValue(),'2');
  await capture('combo');await pause();
  await confirm.tap();await dialog.waitFor({state:'detached'});
  await waitTotal(296);
  const comboMs=elapsed(comboStart);
  const saved=await snapshot();
  assert.equal(saved.rows.length,2);assert.equal(saved.writes.length,1);
  assert.equal(saved.rows[1].meal_slot,'breakfast');
  assert.deepEqual(saved.rows[1].items.map(row=>row.food),breakfast.items.map(row=>row.food));
  await undo.waitFor();
  await capture('desfazer');
  await undo.tap();
  await kcal.waitFor({state:'detached'});
  const reversed=await snapshot();
  assert.equal(reversed.rows.length,3);
  assert.deepEqual(reversed.writes.map(w=>w.kind),['meal','undo']);
  assert.equal(reversed.rows[2].reverses,saved.rows[1].entry_id);
  assert.deepEqual(reversed.rows[0],breakfast);
  await capture('desfeita');

  // The cloud diary is never used. A reload checks that the compensating
  // entry still cancels only the new meal, preserving yesterday's shortcut.
  await page.reload();await breakfastButton.waitFor();
  assert.equal(await kcal.count(),0);
  const slots=['breakfast','lunch','dinner','snack'];
  const slotList=async()=>page.locator('[data-meal-block]').evaluateAll(es=>es.map(el=>el.dataset.mealBlock));
  assert.deepEqual(await slotList(),slots);
  await page.locator('[data-fast-slot]').selectOption('dinner');
  const start=measuredStart();
  await search.tap();
  assert.ok(await search.evaluate(e=>document.activeElement===e),'Food search receives focus immediately');
  assert.equal(await dialog.count(),0,'Nutrition starts the search inline');
  const resultTimes=[];
  let count=0;
  for(const [word,match] of [['arroz',/arroz/i],['feijao',/feij[aã]o/i],['frango',/frango/i]]){
    const input=count?query:search;
    const choice=count?dialogChoice:inlineChoice;
    if(!await input.evaluate(e=>document.activeElement===e))await input.tap();
    const samples=[];
    for(const ch of word){
      await input.pressSequentially(ch,{delay:100});
      const current=await input.evaluate(e=>({value:e.value,count:document.getElementById(e.getAttribute('aria-controls')).children.length,open:e.getAttribute('aria-expanded')}));
      if(current.value==='arr')await capture('letras');
      assert.equal(current.open,'true');assert.ok(current.count>0);samples.push(current.value);
    }
    assert.deepEqual(samples,Array.from(word,(_,i)=>word.slice(0,i+1)));
    const typed=performance.now();
    await choice.waitFor();
    const result=await choice.innerText();
    resultTimes.push(Math.round(performance.now()-typed));
    assert.match(result,match);assert.match(result,/kcal/i);assert.match(result,/prot|\bP\b/i);
    if(!count){
      assert.equal(await dialog.count(),0);
      await capture('busca');
    }
    await pause();
    await choice.tap();await dialog.waitFor();await checkCart(++count);
    if(count===1){
      assert.equal(await dialog.locator('[data-slot] [data-slot-pick]').count(),4);
      assert.equal(await dialog.locator('[data-slot-pick=dinner]').getAttribute('aria-pressed'),'true');
      await dialog.locator('[data-slot] [data-slot-pick="lunch"]').tap();
    }
    assert.equal(await query.inputValue(),'','Search is ready for the next item');
  }
  const plateMs=elapsed(start);
  assert.equal((await snapshot()).writes.length,2);
  const grams=cart.locator('[name=grams]').first();
  await grams.fill('150');await grams.blur();
  const pin=dialog.locator('[data-pin]');
  if(!await pin.isChecked())await pin.check();
  const name=dialog.locator('[data-pin-name]:visible,[name=shortcut_name]:visible').first();
  if(await name.count())await name.fill('Meu almoço');
  await cart.locator('section').first().evaluate(e=>e.scrollIntoView({block:'start'}));
  await assertFits(dialog);await assertFits(dialog.locator('.meal-scroll'));
  await capture('prato');
  await confirm.tap();await dialog.waitFor({state:'detached'});
  const lunch=await snapshot(),entry=lunch.rows.at(-1);
  assert.equal(lunch.writes.length,3);assert.equal(lunch.rows.length,4);
  assert.equal(entry.meal_slot,'lunch');assert.ok(entry.shortcut_name);
  assert.equal(entry.items.length,3);assert.equal(entry.items[0].grams,150);
  const total=Math.round(entry.items.reduce((sum,row)=>sum+row.kcal,0)*10)/10;
  await waitTotal(total);
  const lunchMs=elapsed(start);
  assert.ok(lunchMs<30000,'Lunch including portion edit should take under 30s');
  await capture('registrada');
  await page.reload();await waitTotal(total);
  assert.equal((await snapshot()).writes.length,3);
  // The package lookup is deliberately stubbed. No live product or health
  // data leaves this isolated page, including on a missing native scanner.
  let lookups=0;
  await page.route('https://world.openfoodfacts.org/**',route=>{
    const request=route.request(),url=new URL(request.url());
    assert.equal(request.method(),'GET');assert.equal(request.postData(),null);
    assert.ok(url.pathname.endsWith('/4006381333931.json'));lookups++;
    return route.fulfill({json:{status:1,product:{code:'4006381333931',product_name_pt:'Produto de teste',
      serving_size:'1 porção (50 g)',nutriments:{'energy-kcal_100g':350,proteins_100g:20,carbohydrates_100g:45,fat_100g:10}}}});
  });
  await surface.locator('[data-meal-capture]').tap();
  await dialog.locator('[data-code-toggle]').tap();
  await dialog.locator('[data-barcode-input]').fill('4006381333931');assert.equal(lookups,0);
  await dialog.locator('[data-barcode-search]').tap();
  await dialog.locator('[data-items] section').first().waitFor();
  await checkCart(1);assert.equal(lookups,1);
  await capture('codigo');
  assert.match(await dialog.locator('[data-totals]').innerText(),/175 kcal/);
  await dialog.locator('[data-close]').tap();
  await page.goto(base+'#hoje');await page.locator('.dayIntake [data-meal-open]:enabled').first().tap();
  await query.fill('feijao');await dialogChoice.waitFor();
  assert.match(await dialogChoice.innerText(),/feijão/i);
  await dialog.locator('[data-close]').tap();
  assert.equal((await snapshot()).writes.length,3);
  const blocks=page.locator('[data-meal-diary]');
  await blocks.locator('[data-meal-block=lunch] [data-meal-row]').first().waitFor();
  assert.deepEqual(await slotList(),slots);
  for(const slot of slots){
    await blocks.locator('[data-meal-add='+slot+']').tap();
    await dialog.waitFor();
    assert.equal(await dialog.locator('[data-slot-pick='+slot+']').getAttribute('aria-pressed'),'true');
    await dialog.locator('[data-close]').tap();
  }
  await blocks.locator('[data-meal-add=breakfast]').tap();
  await dialog.locator('[data-quick-combo]').filter({hasText:/Meu café/i}).first().tap();
  await confirm.tap();await dialog.waitFor({state:'detached'});
  const combined=Math.round((total+296)*10)/10;
  await waitTotal(combined);
  const verifyGroups=async()=>{
    assert.deepEqual(await slotList(),slots);
    for(const [slot,amount] of [['breakfast',296],['lunch',total]]){
      const group=blocks.locator('[data-meal-block='+slot+']');
      assert.equal(Number(await group.locator('[data-subtotal]').getAttribute('data-subtotal')),amount);
      assert.equal(await group.locator('[data-meal-row]').count(),1);
      assert.equal(await group.locator('.mbMacros strong').count(),3);
    }
    assert.equal(await blocks.locator('[data-meal-block=snack] [data-subtotal],[data-meal-block=dinner] [data-subtotal]').count(),0);
    await assertFits(blocks);
  };
  await verifyGroups();
  const focusDiary=async()=>blocks.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await page.reload();await waitTotal(combined);await verifyGroups();
  await focusDiary();await capture('blocos-hoje');
  await page.goto(base+'#nutricao');await search.waitFor();await waitTotal(combined);
  await verifyGroups();
  await page.evaluate(()=>{document.querySelector('#screenHost').scrollTo(0,0);window.scrollTo(0,0);});
  assert.ok(await page.evaluate(()=>{
    const host=document.querySelector('#screenHost');
    const verdict=host.querySelector('[data-nutrition-verdict]');
    const nav=document.querySelector('#mobileNav');
    const duplicate=host.querySelector('[data-disclosure=nutrition-trends],[data-nutrition-week],[data-trend-card]');
    const trends=nav.querySelector('button[data-route=tendencias]');
    return !duplicate&&trends?.getBoundingClientRect().width>=44&&host.scrollWidth<=host.clientWidth+1&&
      verdict.getBoundingClientRect().height>0&&verdict.getBoundingClientRect().bottom<nav.getBoundingClientRect().top;
  }),'Daily action fits above navigation, with a single Trends destination outside the diary');
  await focusDiary();await capture('blocos-nutricao');
  await blocks.locator('[data-meal-add=dinner]').tap();
  await dialog.locator('[data-quick-combo]').filter({hasText:/Meu café/i}).first().tap();
  assert.equal(await dialog.locator('[data-slot-pick=dinner]').getAttribute('aria-pressed'),'true');
  await dialog.locator('[data-close]').tap();
  assert.equal((await snapshot()).writes.length,4);
  assert.deepEqual((await snapshot()).denied,[]);assert.deepEqual(errors,[]);
  // A fresh diary tests grouping, search aliases and suggested destination.
  // No confirmation or writes in this scenario.
  const sample=(food,grams=100)=>({food,grams,kcal:120,carbs:10,protein:9,fat:5,fiber:2});
  const makeEntry=(slot,food,hour,date=yesterday)=>({...breakfast,entry_id:'qa-'+hour,entry_date:date,
    created_at:date+'T'+hour+':00:00-03:00',meal_slot:slot,shortcut_name:null,items:[sample(food)]});
  const source=[makeEntry('breakfast','Ovo cozido','07'),makeEntry('breakfast','Whey protein','08'),
    makeEntry('lunch','Picolé','12'),makeEntry('lunch','Carne bovina','13',today)];
  const data={foods:['Arroz branco','Arroz branco cozido','Arroz tipo 1 cozido','Arroz cozido branco']
    .map((food,i)=>({...sample(food,125+i),count:90-i,last:yesterday})),
    combos:[{slot:'breakfast',date:yesterday,items:[sample('Espelho do café')]}]};
  await page.evaluate(([meals,payload])=>{
    sessionStorage.setItem('qa-diary',JSON.stringify(meals));
    sessionStorage.setItem('qa-payload',JSON.stringify(payload));
    sessionStorage.setItem('qa-writes','[]');
  },[source,data]);
  await page.clock.setFixedTime(new Date(today+'T14:00:00-03:00'));
  await page.reload();await search.waitFor();
  const quick=surface.locator('.mealFast');
  const rice=quick.locator('[data-quick-food]').filter({hasText:/Arroz/i});
  await rice.first().waitFor();
  assert.equal(await rice.count(),1);
  const groups=quick.locator('[data-combos] [data-quick-combo]');
  assert.equal(await groups.count(),2);
  assert.match(await groups.first().innerText(),/Ovos \+ Whey/);
  assert.match(await groups.last().innerText(),/Picolé/);
  assert.doesNotMatch(await groups.last().innerText(),/Almoço de ontem/);
  assert.doesNotMatch(await quick.innerText(),/Espelho do café/);
  const suggestion=quick.locator('[data-next-meal]'),slotControl=quick.locator('[data-fast-slot]');
  assert.equal(await suggestion.innerText(),"Refeição selecionada");
  assert.equal(await slotControl.inputValue(),'snack');
  await assertFits(surface);await capture('atalhos');
  await rice.tap();await dialog.waitFor();
  assert.equal(await dialog.locator('[data-slot-pick=snack]').getAttribute('aria-pressed'),'true');
  await dialog.locator('[data-close]').tap();
  await groups.first().tap();await dialog.waitFor();
  assert.deepEqual(await cart.locator('[name=food]').evaluateAll(nodes=>nodes.map(el=>el.value)),['Ovo cozido','Whey protein']);
  assert.equal(await dialog.locator('[data-slot-pick=breakfast]').getAttribute('aria-pressed'),'true');
  await dialog.locator('[data-close]').tap();
  await slotControl.selectOption('dinner');
  await groups.first().tap();await dialog.waitFor();
  assert.equal(await dialog.locator('[data-slot-pick=dinner]').getAttribute('aria-pressed'),'true');
  await dialog.locator('[data-close]').tap();
  assert.deepEqual((await snapshot()).writes,[]);
  assert.deepEqual((await snapshot()).rows,source);assert.deepEqual(errors,[]);
  // A before-save snapshot must not replace a committed meal, and the
  // receipt must be visible in BOTH renderers before any read returns.
  const baseMeal={kcal:1800,protein:159},added={kcal:2150,protein:145};
  const expected={kcal:baseMeal.kcal+added.kcal,protein:baseMeal.protein+added.protein};
  const dinner={...makeEntry('dinner','Jantar de teste','19'),shortcut_name:'Teste de jantar',
    items:[{...sample('Jantar de teste',550),...added}]};
  const priorLunch={...makeEntry('lunch','Almoço de teste','13',today),
    items:[{...sample('Almoço de teste',520),...baseMeal}]};
  await page.evaluate(meals=>{
    sessionStorage.setItem('qa-diary',JSON.stringify(meals));
    sessionStorage.removeItem('qa-payload');
    sessionStorage.setItem('qa-writes','[]');
  },[dinner,priorLunch]);
  await page.clock.setFixedTime(new Date(today+'T21:47:00-03:00'));
  await page.reload();await waitTotal(baseMeal.kcal);
  const switchTo=async route=>page.locator('#mobileNav [data-route='+route+']').tap();
  const assertToday=async value=>{
    await waitTotal(value.kcal);
    const shown=async sel=>Number((await page.locator(sel).first().innerText()).replace(/[^0-9]/g,''));
    assert.equal(await shown('[data-kcal=intake] strong'),value.kcal);
    assert.equal(await shown('[data-week-id=today-protein] .dayReading b'),value.protein);
  };
  await switchTo('hoje');await assertToday(baseMeal);await capture('total-antes');
  await switchTo('nutricao');await search.waitFor();
  await page.evaluate(()=>{
    window.delayed=[];window.holdReads=true;
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await page.waitForFunction(()=>window.delayed.length===2);
  await surface.locator('[data-quick-combo]').filter({hasText:'Jantar de teste'}).first().tap();
  await dialog.waitFor();await confirm.tap();await dialog.waitFor({state:'detached'});
  await waitTotal(expected.kcal);
  assert.match(await surface.locator('.mfSum').innerText(),new RegExp(expected.protein+' g'));
  await page.waitForFunction(()=>window.delayed.length===4);
  await capture('total-nutricao');
  await switchTo('hoje');await assertToday(expected);await capture('total-depois');
  assert.equal((await snapshot()).writes.length,1);
  await page.evaluate(()=>{
    window.holdReads=false;
    window.delayed.splice(0).reverse().forEach(done=>done());
  });
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));
  await assertToday(expected);
  await switchTo('nutricao');await waitTotal(expected.kcal);
  await undo.tap();await waitTotal(baseMeal.kcal);
  await switchTo('hoje');await assertToday(baseMeal);
  assert.deepEqual((await snapshot()).writes.map(w=>w.kind),['meal','undo']);
  assert.deepEqual((await snapshot()).denied,[]);assert.deepEqual(errors,[]);
  console.log('In-memory diary: both screens updated before releasing four delayed GETs. Reverse-order reads and undo passed.',{baseMeal,added,expected});
  console.log(JSON.stringify({browser:engine.name(),viewport:'390x844',comboTwoTapsMs:comboMs,
    searchToThreeItemsMs:plateMs,searchToConfirmedLunchMs:lunchMs,resultProbeMs:resultTimes,
    fixture:'100ms per character, 450ms per food, no camera, live network or keyboard latency, screenshots excluded'}));
} catch(error){
  if(dir&&page)await page.screenshot({path:path.join(dir,'refeicao-falha-390.png'),scale:'css'}).catch(()=>{});
  if(errors.length)console.error(errors);
  throw error;
} finally{await browser.close();}
