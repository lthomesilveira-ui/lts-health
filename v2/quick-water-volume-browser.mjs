// Fully synthetic: the app cannot contact a database or the network.
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,webkit} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';

const root=fileURLToPath(new URL('./',import.meta.url));
const base='http://127.0.0.1:17523/v2/';
const scope='qa-a2824322-1308-49ea-ae43-f496910ae56b';
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined});
const output=process.env.LTS_TEST_CAPTURE;
if(output)await mkdir(output,{recursive:true});
function fakeWater(scope){
  const client=window.supabase.createClient();
  const original=client.from.bind(client);
  const storageKey='synthetic-water';
  const rows=window.__reviewDb.health_water_diary=JSON.parse(sessionStorage.getItem(storageKey)||'[]');
  const save=()=>sessionStorage.setItem(storageKey,JSON.stringify(rows));
  client.from=table=>{
    const q=original(table);
    if(table!=='health_water_diary')return q;
    q.upsert=(row,options)=>{
      if(row.scope!==scope||row.user_id!=='synthetic-review-user'||row.kind!=='drink'||!options.ignoreDuplicates)throw Error('Unexpected water write');
      window.__reviewWrites.push(row.volume_ml);
      localStorage.setItem('synthetic-review-writes',JSON.stringify(window.__reviewWrites));
      if(!rows.find(r=>r.entry_id===row.entry_id))rows.unshift({...row,created_at:new Date().toISOString()});
      save();
      return {abortSignal:async()=>{await new Promise(r=>setTimeout(r,280));return {error:null}}};
    };
    q.update=patch=>{
      if(patch.volume_ml!==0)throw Error('Only an explicit undo is expected');
      q.single=()=>({abortSignal:async()=>{
        const match=(await q).data;
        if(match.length!==1||match[0].scope!==scope)throw Error('Unexpected undo target');
        match[0].volume_ml=0;save();return {error:null};
      }});
      return q;
    };
    return q;
  };
  window.supabase.createClient=()=>client;
}
const sdk=reviewService({health_daily_nutrition:[],health_water_diary:[]})+';('+fakeWater.toString()+')('+JSON.stringify(scope)+');';
try{
  for(const width of [390,320,430,1440]){
    const context=await browser.newContext({viewport:{width,height:width===320?650:844},isMobile:width<500,hasTouch:true,serviceWorkers:'block',timezoneId:'America/Sao_Paulo'});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.setDefaultTimeout(8000);
    await context.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(route.request().method()!=='GET')return route.abort();
      if(u.pathname.endsWith('/supabase.js'))return route.fulfill({body:sdk,contentType:'application/javascript'});
      if(!u.href.startsWith(base))return route.abort();
      const file=path.resolve(root,u.pathname.slice(4)||'index.html');
      if(!file.startsWith(root))return route.abort();
      if(!await readFile(file).then(()=>true,()=>false))return route.abort();
      return route.fulfill({path:file});
    });
    const capture=async name=>{
      if(!output||width!==390)return;
      await page.waitForTimeout(350); // let touch feedback fade
      await page.screenshot({path:path.join(output,'agua-'+name+'-390.png'),scale:'css'});
    };
    const active=locator=>locator.evaluate(e=>document.activeElement===e);
    const pill=page.locator('#quickWater [data-quick-open]');
    const waitReady=()=>page.locator('#quickWater [data-quick-add="250"]:enabled').waitFor();
    const undo=page.locator('#quickWaterNotice [data-quick-undo]');
    const status=page.locator('#quickWater [data-water-status]');
    const awaitText=t=>page.waitForFunction(t=>document.querySelector('#quickWater [data-water-status]')?.innerText===t,t);
    const writes=()=>page.evaluate(()=>window.__reviewWrites);
    for(const route of ['hoje','nutricao']){
      await page.goto(base+'?water-test='+scope.slice(3)+'#'+route);
      await waitReady();
      await page.evaluate(async()=>{await document.fonts.ready;document.querySelector('#screenHost').scrollTo(0,500);});
      const hit=await pill.evaluate(el=>{
        const box=el.getBoundingClientRect();
        return box.width>=44&&box.height>=44&&box.top>=0&&box.bottom<=document.getElementById('screenHost').getBoundingClientRect().top+1&&el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1&&el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))&&
          el.querySelectorAll('[data-day-kind]').length===7;
      });
      assert.ok(hit,'Visible, reachable custom-volume control at '+width);
      if(width!==390)continue;
      await pill.tap();
      const input=page.locator('#quickWaterPanel [data-quick-volume]');
      assert.ok(await active(input));
      const save=page.locator('[data-quick-save]');
      const before=(await writes()).length;
      await input.fill('350');
      await page.locator('[data-quick-close]').tap();
      await input.waitFor({state:'detached'});
      await pill.tap();assert.equal(await input.inputValue(),'');
      await input.fill('0');await save.tap();
      assert.equal((await writes()).length,before);
      await input.fill('700');
      await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
      assert.equal(await input.inputValue(),'700');
      assert.ok(await active(input));
      await capture('pilula-'+route);
      if(route==='nutricao')await input.press('Enter');else await save.tap();
      await undo.waitFor();
      await awaitText('700 mL');
      assert.deepEqual((await writes()).slice(before),[700]);
      await capture('salva-'+route);
      await undo.tap();
      await awaitText('Sem registro');
      await waitReady();
    }
    if(width===390){
      await page.goto(base+'?water-test='+scope.slice(3)+'&card=1#hoje');
      await waitReady();
      await page.locator('.dayIntake .wkWater>details>summary').tap();
      const input=page.locator('input[data-water-draft^="new-"]');
      assert.ok(await active(input));
      await input.fill('700');
      await capture('cartao');
      await page.locator('.wkWater [data-water-action=custom]').tap();
      await awaitText('700 mL');
      await undo.waitFor();
      assert.deepEqual(await writes(),[700,700,700]);
      await page.reload();await waitReady();
      assert.equal(await status.innerText(),'700 mL');
      assert.deepEqual(await page.evaluate(()=>window.__reviewDb.health_water_diary.filter(r=>r.volume_ml>0).map(r=>r.volume_ml)),[700]);
      await page.locator('.wkWater [data-water-value="250"]').tap();
      await awaitText('950 mL');
      await page.locator('.wkWater [data-water-value="500"]').tap();
      await awaitText('1.450 mL');
      await page.goto(base+'?water-test='+scope.slice(3)+'&card=2#nutricao');
      const card=page.locator('[data-nutrition-water]');
      const volume=t=>page.waitForFunction(t=>document.querySelector('.nvWaterSummary strong')?.textContent.includes(t),t);
      await volume('1.450');
      for(const [amount,total] of [[250,'1.700'],[500,'2.200']]){
        const preset=card.locator('[data-card-water="'+amount+'"]:enabled');
        await preset.tap();
        await volume(total);
      }
      await waitReady();
      await card.locator('[data-card-water=other]').tap();
      const custom=page.locator('#quickWaterPanel [data-quick-volume]');
      assert.ok(await active(custom));
      await custom.fill('700');
      await capture('outro-nutricao');
      assert.deepEqual(await writes(),[700,700,700,250,500,250,500]);
      await custom.press('Enter');
      await volume('2.900');
      await undo.tap();
      await volume('2.200');
      await page.reload();
      await volume('2.200');
      assert.deepEqual(await writes(),[700,700,700,250,500,250,500,700]);
    }
    assert.deepEqual(errors,[]);await context.close();
  }
  console.log('Custom water: focused field in one tap, 700 mL, no silent write, undo, reload and presets passed on synthetic diaries.');
}finally{await browser.close();}
