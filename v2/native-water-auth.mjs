import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
export async function verifyNativeWaterMobile(mobilePage,appUrl,supabaseUrl,supabaseKey){
  const scope='qa-'+randomUUID(),testURL=appUrl+'?water-test='+scope.slice(3)+'#hoje';
  const water=mobilePage.locator('.wkWater').first();
  const total=water.locator('.wkWaterHead strong');
  const add=water.locator('[data-water-action="add"][data-water-value="250"]');
  let firstID=null,stage="route";
  try{
    // Delay app fetch itself, rather than rely on WebKit interception of
    // cross-origin requests. Requests still execute against real Supabase.
    await mobilePage.addInitScript(({scope})=>{
      if(new URL(location.href).searchParams.get('water-test')!==scope.slice(3))return;
      const original=window.fetch.bind(window);
      const probe=window.__waterQaProbe={slow:false,posts:0,id:null};
      window.fetch=async(input,init)=>{
        const url=new URL(typeof input==='string'?input:input.url,location.href);
        if(url.pathname.endsWith('/rest/v1/health_water_diary')){
          const method=(init?.method||input?.method||'GET').toUpperCase();
          if(method==='POST'){
            const raw=init?.body??(typeof input==='object'?await input.clone().text():null);
            const parsed=JSON.parse(raw),row=Array.isArray(parsed)?parsed[0]:parsed;
            if(row.scope!==scope)throw new Error('test scope required');
            probe.posts++;probe.id=row.entry_id;
            if(probe.slow)await new Promise(r=>setTimeout(r,1800));
          }else if(['PATCH','DELETE','GET'].includes(method)&&url.searchParams.get('scope')!=='eq.'+scope)throw new Error('test scope required');
        }
        return original(input,init);
      };
    },{scope});
    stage="open";
    const expected=/name="lts-build" content="([^"]+)"/.exec(readFileSync(new URL('./index.html',import.meta.url),'utf8'))[1];
    for(let attempt=0;;attempt++){
      await mobilePage.goto(testURL,{waitUntil:'domcontentloaded'});
      if(await mobilePage.locator('meta[name="lts-build"]').getAttribute('content')===expected)break;
      if(attempt>=12)throw new Error('expected deployed build did not become available');
      await new Promise(r=>setTimeout(r,5000));
    }
    await mobilePage.getByText('Modo de teste de água',{exact:false}).waitFor();
    await add.waitFor();
    await mobilePage.waitForFunction(()=>!document.querySelector('[data-water-action="add"]').disabled);
    stage='custom-draft';
    await water.locator('summary').first().click();
    const custom=water.locator('input[data-water-draft^="new-"]');
    await custom.fill('375');
    await mobilePage.locator('[data-home-refresh]').click();
    await mobilePage.waitForFunction(()=>!document.querySelector('[data-water-action="add"]').disabled);
    assert.equal(await custom.inputValue(),'375');
    await custom.fill('');
    await water.locator('summary').first().click();
    stage='slow-add-click';await mobilePage.evaluate(()=>window.__waterQaProbe.slow=true);
    await add.click({timeout:12000});
    stage='slow-add-lock';assert.equal(await add.isEnabled(),false);
    stage='slow-add-confirm';await mobilePage.waitForFunction(()=>!document.querySelector('[data-water-action="add"]').disabled);
    const trace=await mobilePage.evaluate(()=>{const p=window.__waterQaProbe;p.slow=false;return {posts:p.posts,id:p.id};});
    console.log('Native water: intercepted POST count '+trace.posts);
    assert.equal(trace.posts,1);assert.ok(trace.id);firstID=trace.id;
    console.log('Native water: delayed request locked and completed.');
    stage='replay-same-identity';
    const replay=await mobilePage.evaluate(async({scope,id,url,key})=>{
      const sb=window.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
      const original=await sb.from('health_water_diary').select('user_id,scope,entry_id,entry_date,kind,volume_ml').eq('scope',scope).eq('entry_id',id).single();
      if(original.error)return false;
      const result=await sb.from('health_water_diary').upsert(original.data,{onConflict:'user_id,scope,entry_id',ignoreDuplicates:true});
      const verified=await sb.from('health_water_diary').select('entry_id,volume_ml').eq('scope',scope).eq('entry_id',id);
      return !result.error&&!verified.error&&verified.data.length===1&&verified.data[0].volume_ml===250;
    },{scope,id:firstID,url:supabaseUrl,key:supabaseKey});
    assert.equal(replay,true);
    console.log('Native water: replay of the same event returned one row.');
    // When a real imported observation exists, explicitly select the test-only
    // native total. This decision is isolated in the same test scope.
    stage='confirm-250';const manual=water.locator('[data-water-action="use_manual"]');
    if(await manual.count()){await manual.click();await mobilePage.waitForFunction(()=>!document.querySelector('[data-water-action="add"]').disabled);}
    await mobilePage.waitForFunction(()=>document.querySelector('.wkWaterHead strong').textContent.includes('250'));
    stage='add-500';await water.locator('[data-water-action="add"][data-water-value="500"]').click();
    await mobilePage.waitForFunction(()=>document.querySelector('.wkWaterHead strong').textContent.includes('750')&&!document.querySelector('[data-water-action="add"]').disabled);
    stage='correction-open';await water.locator('summary').click();
    const row=water.locator('.wkDrink').filter({has:mobilePage.locator('input[value="500"]')});
    stage='correction-input';const correctionId=await row.locator('[data-water-action="correct"]').getAttribute('data-water-id');await row.locator('input[type=number]').fill('350');
    stage='correction-save';await water.locator('[data-water-action="correct"][data-water-id="'+correctionId+'"]').click();
    stage='correction-confirm';await mobilePage.waitForFunction(()=>document.querySelector('.wkWaterHead strong').textContent.includes('600')&&!document.querySelector('[data-water-action="add"]').disabled);
    stage='persistence';await mobilePage.reload({waitUntil:'domcontentloaded'});
    await mobilePage.waitForFunction(()=>document.querySelector('.wkWaterHead strong')?.textContent.includes('600')&&!document.querySelector('[data-water-action="add"]').disabled);
    const week=mobilePage.locator('[data-disclosure="day-week"]');
    if(!await week.evaluate(el=>el.open))await week.locator(':scope > summary').click();
    assert.match(await mobilePage.locator('.wkClosed [data-week-id="water"] small').innerText(),/ de 7 dias com dados/);
    stage='undo';await water.locator('[data-water-action="undo"]').first().click();
    await mobilePage.waitForFunction(()=>document.querySelector('.wkWaterHead strong').textContent.includes('250')&&!document.querySelector('[data-water-action="add"]').disabled);
    stage='week-detail';await water.locator('.wkWaterHead [data-week-pane=metric]').click();
    await mobilePage.locator('.wkDays').waitFor();
    await mobilePage.locator('[data-week-back]').click();
    await total.waitFor();
    assert.ok(await mobilePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
    stage='verify-db';const checks=await mobilePage.evaluate(async ({scope,url,key})=>{
      const sb=window.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
      const {data,error}=await sb.from('health_water_diary').select('entry_id,kind,volume_ml').eq('scope',scope);
      if(error)throw new Error('test diary read failed');
      return {drinks:data.filter(x=>x.kind==='drink').length,positive:data.filter(x=>x.kind==='drink').reduce((a,b)=>a+b.volume_ml,0)};
    },{scope,url:supabaseUrl,key:supabaseKey});
    assert.deepEqual(checks,{drinks:2,positive:250});
    console.log('Native water on published authenticated iPhone WebKit: add, slow-network lock, correct, reload, weekly summary, undo and scope verified.');
  }catch(err){console.log('Native water QA failed at '+stage+' ('+err.name+').');const geometry=await mobilePage.evaluate(()=>{const b=document.querySelector('[data-water-action="add"]');if(!b)return {present:false};const r=b.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {present:true,disabled:b.disabled,width:Math.round(r.width),height:Math.round(r.height),hit:hit===b||b.contains(hit),viewport:innerWidth,retry:!!document.querySelector('[data-water-action="retry"]'),detailsOpen:!!document.querySelector('.wkWater details[open]'),drinkRows:document.querySelectorAll('.wkDrink').length,weeklyReady:!!document.querySelector('.wkWaterWeekly')};}).catch(()=>null);console.log('Native water QA geometry '+JSON.stringify(geometry));throw err;}finally{
    // Remove only disposable test rows; never delete live rows.
    const clean=await mobilePage.evaluate(async ({scope,url,key})=>{
      const sb=window.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
      const {error}=await sb.from('health_water_diary').delete().eq('scope',scope);
      if(error)return false;
      const after=await sb.from('health_water_diary').select('entry_id').eq('scope',scope);
      return !after.error&&after.data.length===0;
    },{scope,url:supabaseUrl,key:supabaseKey}).catch(()=>false);
    if(!clean)throw new Error('isolated QA cleanup not verified');
    await mobilePage.goto(appUrl+'#hoje',{waitUntil:'domcontentloaded'});
  }
}
