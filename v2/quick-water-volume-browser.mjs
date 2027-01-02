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
assert.doesNotMatch(await readFile(path.join(root,'index.html'),'utf8'),/rel=['"]preconnect/);
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,proxy:{server:'http://127.0.0.1:9'}});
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
    const read=q.then.bind(q);
    q.then=(ok,fail)=>{
      window.waterReads=(window.waterReads||0)+1;
      if(window.waterReads<=Number(sessionStorage.getItem('fail-water-reads'))){
        return ok({error:{code:'401'},data:null});
      }
      return read(ok,fail);
    };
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
    page.setDefaultTimeout(15000);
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
    // Only Hoje pins the shortcut. In Nutrition exercise the actual card,
    // including its disabled state rather than a hidden copy of the shortcut.
    const pill=page.locator('#quickWater:visible [data-quick-open], [data-nutrition-water] [data-card-water="other"]');
    const bottleSelector='#quickWater:visible [data-quick-add="700"], [data-nutrition-water] [data-card-water="700"]';
    const bottle=page.locator(bottleSelector).and(page.locator(':enabled'));
    const waitReady=()=>bottle.waitFor();
    const undo=page.locator('#quickWaterNotice [data-quick-undo]');
    const status=page.locator('#quickWater [data-water-status]');
    const awaitText=t=>page.waitForFunction(t=>{
      if(location.hash!=='#nutricao')return document.querySelector('#quickWater [data-water-status]')?.innerText===t;
      const label=document.querySelector('[data-nutrition-water] .nvWaterSummary strong');
      if(!label?.getClientRects().length)return false;
      if(t==='Indisponível')return label.textContent==='Total indisponível';
      if(t==='Sem registro')return label.hasAttribute('data-empty-diary')&&label.innerText.includes(t);
      const value=label.querySelector('b')?.textContent;
      return value+' mL'===t&&label.innerText.includes('mL');
    },t);
    const writes=()=>page.evaluate(()=>window.__reviewWrites);
    for(const route of ['hoje','nutricao']){
      await page.goto(base+'?water-test='+scope.slice(3)+'#'+route);
      await waitReady();
      await page.evaluate(async route=>{await document.fonts.ready;document.querySelector('#screenHost').scrollTo(0,route==='hoje'?500:0);},route);
      assert.equal(await page.locator('#quickWater').isVisible(),route==='hoje');
      assert.equal(await pill.count(),1);
      assert.equal(await bottle.count(),1);
      const hit=await pill.evaluate((el,route)=>{
        const box=el.getBoundingClientRect(),host=document.getElementById('screenHost').getBoundingClientRect();
        const placed=route==='hoje'?box.bottom<=host.top+1&&el.querySelectorAll('[data-day-kind]').length===7:
          box.top>=host.top-1&&box.bottom<=Math.min(innerHeight,host.bottom)+1&&el.getAttribute('aria-controls')==='quickWaterPanel';
        return placed&&box.width>=44&&box.height>=44&&box.top>=0&&el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1&&el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
      },route);
      assert.ok(hit,'Visible, reachable custom-volume control at '+width);
      if(width!==390)continue;
      await pill.tap();
      const input=page.locator('#quickWaterPanel [data-quick-volume]');
      assert.ok(await active(input));
      assert.equal(await page.locator('#quickWaterPanel [data-quick-day]').count(),7);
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
      // Force the second Nutrition renderer after the initial water read.
      // Its new buttons must still follow the same ready/busy state as the pill.
      await waitReady();
      await page.evaluate(()=>{
        const control=document.createElement('select');
        control.dataset.nutritionPlanPeriod='';
        control.add(new Option('30','30'));
        document.body.append(control);
        control.dispatchEvent(new Event('change',{bubbles:true}));
        control.remove();
      });
      for(const [amount,total] of [[250,'1.700'],[500,'2.200']]){
        const preset=card.locator('[data-card-water="'+amount+'"]:enabled');
        await preset.tap().catch(async error=>{
          console.error('Synthetic preset',amount,errors,await page.evaluate(()=>[
            document.querySelector('[data-nutrition-water]')?.innerText,
            document.querySelector('#quickWater')?.innerText,
            document.querySelector('[data-card-water]')?.disabled,window.waterReads
          ]));
          throw error;
        });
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
      // Save manually, then reopen with a new document and a different route.
      // A canceled duplicate must never become a pending retry or a second write.
      await waitReady();
      await card.locator('[data-card-water=other]').tap();
      await custom.fill('700');
      await custom.press('Enter');
      await volume('2.900');
      const count=(await writes()).length;
      const question=page.locator('#repeatWater[open]');
      const launch=async()=>{
        await waitReady();
        await pill.tap();
        await custom.fill('700');
        await custom.press('Enter');
        await question.waitFor();
        assert.match(await question.innerText(),/Você acabou de lançar 700 mL. Lançar de novo/);
        assert.equal((await writes()).length,count);
      };
      await launch();
      await capture('repetida');
      await question.locator('[value=cancel]').tap();
      await question.waitFor({state:'detached'});
      assert.equal((await writes()).length,count);
      await volume('2.900');
      await page.goto(base+'?water-test='+scope.slice(3)+'&guard=1#hoje');
      await waitReady();
      await page.locator('.dayIntake .wkWater>details>summary').tap();
      await input.fill('700');
      await page.locator('.wkWater [data-water-action=custom]').tap();
      await question.waitFor();
      assert.equal((await writes()).length,count);
      await question.locator('[value=repeat]').tap();
      await awaitText('3.600 mL');
      await undo.tap();
      await awaitText('2.900 mL');
      assert.equal((await writes()).length,count+1);
      await waitReady();
      await page.locator('.wkWater [data-water-value="250"]').tap();
      await awaitText('3.150 mL');
      await waitReady();
      await page.locator('.wkWater [data-water-value="250"]').tap();
      await question.waitFor();
      await page.keyboard.press('Escape');
      await question.waitFor({state:'detached'});
      await awaitText('3.150 mL');
      await undo.tap();
      await awaitText('2.900 mL');
      assert.equal((await writes()).length,count+2);

      // Age the existing synthetic bottle beyond the guard. A new bottle can
      // now be entered directly, but tapping again immediately must ask first.
      await page.evaluate(()=>{
        const rows=JSON.parse(sessionStorage.getItem('synthetic-water'));
        for(const r of rows)r.created_at=new Date(Date.parse(r.created_at)-90000).toISOString();
        sessionStorage.setItem('synthetic-water',JSON.stringify(rows));
      });
      for(const route of ['hoje','nutricao']){
        await page.goto(base+'?water-test='+scope.slice(3)+'&bottle=1#'+route);
        await waitReady();
        const tapBottle=page.locator(route==='hoje'?'.wkWater [data-water-value="700"]':'[data-card-water="700"]:enabled');
        await tapBottle.tap();
        await awaitText('3.600 mL');
        await waitReady();
        const prior=(await writes()).length;
        await bottle.tap();
        await question.waitFor();
        assert.equal((await writes()).length,prior);
        await question.locator('[value=cancel]').tap();
        await question.waitFor({state:'detached'});
        await undo.tap();
        await awaitText('2.900 mL');
        assert.equal((await writes()).length,prior);
        await waitReady();
        await bottle.tap();
        await awaitText('3.600 mL');
        await undo.tap();
        await awaitText('2.900 mL');
        assert.deepEqual((await writes()).slice(prior-1),[700,700]);
      }
      const afterBottles=(await writes()).length;
      assert.equal(afterBottles,count+6);
      for(const route of ['hoje','nutricao']){
        const target=page.locator(route==='hoje'?'.dayIntake .wkWater':'[data-nutrition-water]');
        const waterReads=()=>page.evaluate(()=>window.waterReads);
        for(const failures of [1,2]){
          await page.evaluate(n=>sessionStorage.setItem('fail-water-reads',n),failures);
          await page.goto(base+'?water-test='+scope.slice(3)+'&failure='+failures+'#'+route);
          if(failures===2){
            await awaitText('Indisponível');
            const retry=target.locator('[data-reload-water]');
            await retry.waitFor();
            assert.equal(await waterReads(),2);
            assert.match(await target.textContent(),/Total indisponível/);
            assert.doesNotMatch(await target.textContent(),/Sem registro|Nenhum lançamento|(^|\D)0 mL/);
            assert.ok(await page.locator(bottleSelector).isDisabled());
            await capture('recarregar-'+route);
            await pill.tap();
            await page.locator('#quickWaterPanel [data-reload-water]').waitFor();
            assert.match(await page.locator('.qwToday').innerText(),/Indisponível/);
            if(route==='hoje')await page.locator('#quickWaterPanel [data-reload-water]').tap();
            else{
              await page.locator('[data-quick-close]').tap();
              await retry.tap();
            }
          }
          await waitReady();
          await awaitText('2.900 mL');
          await target.locator('strong').filter({hasText:'2.900'}).first().waitFor();
          assert.equal(await waterReads(),failures+1);
          assert.equal((await writes()).length,afterBottles);
        }
      }
      console.log('390px: repeat across screens, cancel/confirm/undo, Escape, one retry after 401 and manual read-only recovery passed.');
    }
    assert.deepEqual(errors,[]);await context.close();
  }
  console.log('Custom water: focused field in one tap, 700 mL, no silent write, undo, reload and presets passed on synthetic diaries.');
}finally{await browser.close();}
