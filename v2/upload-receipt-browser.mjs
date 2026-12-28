import assert from 'node:assert/strict';

async function revealReading(page,key,afterCancellation=false){
  const details=page.locator('details[data-disclosure="'+key+'"]');
  await details.locator(':scope > summary').waitFor();
  const summary=details.locator(':scope > summary');
  if(!await details.evaluate(node=>node.open)){
    // Target the label, away from the side of the inner scrollport. On WebKit
    // the receipt may still be scrolling into view after its focus event.
    const position={x:key==='files'?38:afterCancellation?132:92,y:25};
    await page.waitForFunction(k=>{
      const node=document.querySelector('details[data-disclosure="'+k+'"] > summary');
      if(!node||node!==window.__uploadQA.readyFileRow){
        window.__uploadQA.readyFileRow=node;window.__uploadQA.frames=0;return false;
      }
      return ++window.__uploadQA.frames>=5;
    },key);
    await summary.evaluate(async(el,p)=>{
      await document.fonts.ready;
      const host=document.querySelector('#screenHost');
      const frame=()=>new Promise(done=>requestAnimationFrame(done));
      el.scrollIntoView({block:'center',behavior:'instant'});
      let stable=0,last;
      for(let i=0;i<90&&stable<6;i++){
        await frame();
        const r=el.getBoundingClientRect(),key=[host.scrollTop,r.x,r.y].join(':');
        const hit=el.contains(document.elementFromPoint(r.left+p.x,r.top+p.y));
        if(!hit)el.scrollIntoView({block:'center',behavior:'instant'});
        stable=hit&&key===last?stable+1:0;last=key;
      }
      if(stable<6)throw Error('File disclosure is not reachable');
      const events=window.__uploadQA.archiveEvents=[];
      for(const type of ['pointerdown','pointerup','pointercancel','click','toggle'])document.addEventListener(type,e=>{
        events.push([type,e.target.id||e.target.tagName,el.isConnected,e.clientX,e.clientY,host.scrollTop]);
      },{capture:true,once:true});
    },position);
    // Use the explicit hasTouch profile. Desktop WebKit can report zero
    // maxTouchPoints even for an emulated touchscreen. Sending a mouse click
    // there also adds a second auto-scroll after the verified hit test.
    const touch=page.viewportSize().width<=840;
    const point=await summary.evaluate((el,p)=>{
      const r=el.getBoundingClientRect(),x=r.left+p.x,y=r.top+p.y;
      if(!el.contains(document.elementFromPoint(x,y)))throw Error('Archive label obscured');
      return {x,y};
    },position);
    if(touch)await page.touchscreen.tap(point.x,point.y);
    else if(key==='history-files'){
      // After a receipt gets focus, verify the keyboard path too. The
      // authenticated browser and Fleury tests cover opening it by mouse.
      // Keep mouse activation for the inner inventory control below.
      await summary.press('Enter');
    }else await summary.click();
    // A native pointercancel when switching scroll layers is not a click.
    // Assert that it did nothing. Retry only that cancelled gesture, never
    // a delivered click, and keep the single-tap check for normal entry.
    if(touch)await page.waitForFunction(()=>window.__uploadQA.archiveEvents.some(([t])=>t==='pointercancel'||t==='click'),undefined,{timeout:5000});
    if(touch&&!afterCancellation&&await page.evaluate(()=>{
      const {mode,archiveEvents}=window.__uploadQA;
      return mode==='leave'&&archiveEvents.some(([t])=>t==='pointercancel')&&!archiveEvents.some(([t])=>t==='click');
    })){
      assert.equal(await details.evaluate(n=>n.open),false,'cancelled gesture leaves disclosure closed');
      // A cancelled touch after navigating away must not perform any action.
      // Close the finished upload panel, then start a fresh touch on the
      // archive. Check the original file was not sent again below.
      if(key==='history-files'){
        const files=page.locator('[data-disclosure="files"]');
        assert.equal(await files.evaluate(el=>el.open),true);
        console.log('Native cancel on return, closing the file panel and re-testing the archive by touch.');
        await files.locator(':scope > summary').press('Enter');
        await page.waitForFunction(()=>!document.querySelector('[data-disclosure="files"]').open);
      }
      await page.waitForTimeout(700);
      return revealReading(page,key,true);
    }
    try{
      await page.waitForFunction(k=>document.querySelector('details[data-disclosure="'+k+'"]')?.open,key,{timeout:5000});
    }catch(err){
      console.error('File disclosure',key,await page.evaluate(()=>JSON.stringify(window.__uploadQA.archiveEvents)));
      throw err;
    }
  }
}
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium,webkit} from 'playwright';
import {FIXED_TODAY,makeDashboardFixture} from '../preview/compact-evidence/tests/health-dashboard-render-test.mjs';

// Full production form, invented file and in-memory transport only. Every
// external request and every mutation outside the upload chain is rejected.
const base=process.env.LTS_HEALTH_BASE_URL||'http://127.0.0.1:4175/v2/';
const origin=new URL(base).origin;
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const output='artifacts/production-integration';mkdirSync(output,{recursive:true});
function service(mode){return `
const db=${JSON.stringify(makeDashboardFixture(FIXED_TODAY).db)};
db.health_uploads=[];db.health_ingestion_previews=[];
const qa=window.__uploadQA={mode:${JSON.stringify(mode)},calls:[],stage:'idle',resume:null,holdReads:false,pendingReads:[]};
qa.resumeReads=()=>{qa.holdReads=false;qa.pendingReads.splice(0).forEach(resolve=>resolve())};
let session={user:{id:'synthetic-upload-owner'}},authChange=()=>{};
const record=(kind,target)=>qa.calls.push({kind,target});
const denied=(kind,target)=>{throw new Error('Forbidden synthetic mutation: '+kind+' '+target)};
const hold=stage=>{qa.stage=stage;return new Promise(resolve=>{qa.resume=()=>{qa.resume=null;resolve()}})};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session},error:null}),onAuthStateChange:cb=>{authChange=cb;return {data:{subscription:{unsubscribe(){}}}}},signOut:async()=>{session=null;authChange('SIGNED_OUT',null);return {error:null}}},
 functions:{invoke:async(name,args)=>{
  if(args?.body?.action==='status')return {data:{configured:false,connected:false},error:null};
  if(name!=='health-inspect-upload'||args?.body?.upload_id!=='synthetic-upload')return denied('invoke',name);
  record('inspect',name);await hold('inspect');qa.stage='complete';
  if(qa.mode==='inspect-failure')return {data:null,error:new Error('Invented inspector outage')};
  const status=qa.mode==='imported'?'imported':qa.mode==='rejected'?'rejected':'review_required';
  const preview={upload_id:'synthetic-upload',detected_format:'pdf',status:status==='imported'?'inspected':status==='rejected'?'failed':'needs_specialized_parser',warnings:[]};
  db.health_uploads[0].status=status;db.health_ingestion_previews=[preview];
  return {data:{ok:true,upload_status:status,preview},error:null};
 }},rpc:name=>denied('rpc',name),
 storage:{from:bucket=>({upload:async(path,file)=>{
  if(bucket!=='health-inbox'||!path.startsWith('synthetic-upload-owner/')||!file.name.startsWith('arquivo-sintetico'))return denied('storage',bucket);
  record('storage',bucket);await hold('upload');
  if(qa.mode==='storage-failure'){qa.stage='complete';return {error:new Error('Invented storage outage')}}
  return {error:null};
 },remove:()=>denied('remove',bucket)})},
 from(table){let from=0,to=999,payload=null,operation=null;const filters=[];
  const selected=()=> (db[table]||[]).filter(row=>filters.every(([k,v])=>row[k]===v)).slice(from,to+1);
  const q={select(){return q},eq(k,v){filters.push([k,v]);return q},is(k,v){filters.push([k,v]);return q},order(){return q},range(a,b){from=a;to=b;return q},limit(n){to=n-1;return q},
   insert(value){if(table!=='health_uploads')return denied('insert',table);record('metadata',table);payload=value;operation='insert';return q},
   update(value){if(table!=='health_uploads')return denied('update',table);record('status',table);payload=value;operation='update';return q},
   upsert(){return denied('upsert',table)},delete(){return denied('delete',table)},
   async single(){
    if(operation==='insert'){
     if(qa.mode==='metadata-failure'){qa.stage='complete';return {data:null,error:new Error('Invented metadata outage')}}
     if(payload.user_id!=='synthetic-upload-owner')return denied('owner',table);
     db[table].push({...payload,id:'synthetic-upload',created_at:'2001-02-03T12:00:00Z'});return {data:{id:'synthetic-upload'},error:null};
    }return {data:selected()[0]||null,error:null};
   },async maybeSingle(){return {data:selected()[0]||null,error:null}},
   then(resolve,reject){
    if(operation==='update'){for(const row of selected())Object.assign(row,payload);qa.stage='complete'}
    const failed=qa.mode==='refresh-failure'&&qa.stage==='complete'&&['health_uploads','health_ingestion_previews'].includes(table);
    const wait=qa.holdReads?new Promise(done=>qa.pendingReads.push(done)):Promise.resolve();
    return wait.then(()=>failed?{data:null,error:new Error('Invented list outage')}:{data:selected(),error:null}).then(resolve,reject);
   }
  };return q;
 }
})};
`;}

const evidence=[];
for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){
 const browser=await engine.launch({headless:true});
 for(const width of [320,393,1440])for(const mode of ['review','imported','rejected','inspect-failure','refresh-failure','metadata-failure','storage-failure','leave','signout']){
  console.log('Upload case:',name,width,mode);
  const page=await browser.newPage({viewport:{width,height:650},hasTouch:width<=840,isMobile:width<=840}),external=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='cdn.jsdelivr.net'&&['/npm/@supabase/supabase-js@2','/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js'].includes(url.pathname))return route.fulfill({contentType:'application/javascript',body:service(mode)});
   if(url.origin===origin&&route.request().method()==='GET')return route.continue();
   external.push(url.origin);return route.abort();
  });
  await page.clock.setFixedTime(new Date(FIXED_TODAY+'T15:00:00Z'));
  await page.goto(base+'#dados');await revealReading(page,'files');await page.locator('#uploadForm').waitFor();
  await page.locator('#uploadType').selectOption('fleury');
  const filename='arquivo-sintetico-com-nome-longo-para-conferir-o-recebimento.pdf';
  await page.locator('#uploadFile').setInputFiles({name:filename,mimeType:'application/pdf',buffer:Buffer.from('Invented upload: no health record or real PDF')});
  // A redraw before submission must retain the chosen original and origin.
  await page.evaluate(()=>{window.__uploadQA.holdReads=true});
  await page.locator('#refreshBtn').click();
  await page.waitForFunction(()=>window.__uploadQA.pendingReads.length>0);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.locator('#uploadFile').evaluate(el=>el.files.length),1,'chosen File survives the actual loading redraw');
  await page.evaluate(()=>window.__uploadQA.resumeReads());
  await page.waitForFunction(async()=>{const {state}=await import('./src/core.js');return !state.loading&&document.querySelector('#uploadFile')?.files?.length===1});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.locator('#uploadType').inputValue(),'fleury');
  await page.locator('#uploadForm button[type="submit"]').click();
  await page.waitForFunction(()=>window.__uploadQA.stage==='upload');
  await page.waitForFunction(()=>document.querySelector('#uploadForm')?.getAttribute('aria-busy')==='true');
  assert.equal(await page.locator('#uploadForm').getAttribute('aria-busy'),'true');
  assert.equal(await page.locator('#uploadForm button').isDisabled(),true);
  // Force a second real redraw while storage is pending. Duplicate submit
  // events must not create another original even if a caller ignores disabled.
  await page.evaluate(()=>{window.__uploadQA.holdReads=true});
  await page.locator('#refreshBtn').click();
  await page.waitForFunction(()=>window.__uploadQA.pendingReads.length>0);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await page.locator('#uploadForm').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(await page.locator('#uploadForm button').isDisabled(),true);
  assert.match(await page.locator('#uploadMsg').innerText(),/Enviando/);
  await page.evaluate(()=>window.__uploadQA.resumeReads());
  await page.waitForFunction(async()=>{const {state}=await import('./src/core.js');return !state.loading});
  await page.evaluate(()=>window.__uploadQA.resume());
  if(!['metadata-failure','storage-failure'].includes(mode)){
   await page.waitForFunction(()=>window.__uploadQA.stage==='inspect');
   if(mode==='leave'){
    const nav=width<=840?'#mobileNav':'#primaryNav';
    await page.locator(nav+' [data-route="hoje"]').click();
    await page.locator('[data-week-pane="legacy"]').click();
    await page.locator('[data-health-dashboard]').waitFor();
   }
   if(mode==='signout'){
    await page.locator('#logoutBtn').click();await page.locator('#login:not(.hidden)').waitFor();
   }
   await page.evaluate(()=>window.__uploadQA.resume());
  }
  await page.waitForFunction(()=>window.__uploadQA.stage==='complete');
  if(mode==='signout'){
   assert.equal(await page.locator('#app').isVisible(),false);
   assert.equal(await page.evaluate(async()=>{const {state}=await import('./src/core.js');return state.ui.uploadFeedback}),null);
  }else{
   await page.waitForFunction(async()=>{const {state}=await import('./src/core.js');return state.ui.uploadFeedback?.busy===false});
   if(mode==='leave'){
    assert.equal(await page.evaluate(()=>location.hash),'#hoje','completion must not steal the current route');
    await page.locator('.studyFooter [data-route="dados"]').click();await revealReading(page,'files');await page.locator('#uploadForm').waitFor();
   }
   await page.waitForFunction(()=>document.querySelector('#uploadForm')?.getAttribute('aria-busy')==='false');
   const text=await page.locator('#uploadMsg').innerText();
   if(mode==='imported')assert.equal(text,'Arquivo incorporado ao histórico.');
   else if(mode==='storage-failure')assert.match(text,/Não foi possível enviar este arquivo/);
   else if(mode==='metadata-failure'){assert.match(text,/recebido e guardado.*registrar sua leitura/);assert.doesNotMatch(text,/Não foi possível enviar/)}
   else if(mode==='rejected')assert.match(text,/guardado.*não foi possível concluir o processamento/);
   else if(mode==='inspect-failure')assert.match(text,/recebido e guardado.*não entrou nas análises/);
   else assert.match(text,/recebido e guardado \(PDF\).*não entrou nas análises/);
   if(mode==='refresh-failure')assert.match(text,/histórico de arquivos não pôde ser atualizado/);
   assert.equal(await page.locator('.uploadFeedbackFile').innerText(),filename);
   assert.equal(await page.locator('#uploadType').inputValue(),'fleury');
   assert.equal(await page.locator('#uploadForm button').isDisabled(),false);
   assert.equal(await page.locator('#uploadFile').evaluate(el=>el.files.length),0,'completed original is not silently ready to resend');
   if(mode!=='leave')assert.equal(await page.evaluate(()=>document.activeElement?.id),'uploadMsg');
   if(mode!=='leave'){
    const geometry=await page.locator('#uploadMsg').evaluate(el=>{
     const box=el.getBoundingClientRect(),host=document.querySelector('#screenHost').getBoundingClientRect();
     return {top:box.top,bottom:box.bottom,visibleTop:Math.max(0,host.top),visibleBottom:Math.min(innerHeight,host.bottom)};
    });
    assert.ok(geometry.top>=geometry.visibleTop-1&&geometry.bottom<=geometry.visibleBottom+1,'entire result is visible above the app navigation: '+JSON.stringify(geometry));
   }
   assert.ok(await page.locator('#uploadMsg').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))>=14);
   for(const control of ['#uploadType','#uploadFile','#uploadForm button[type="submit"]','#backupExportBtn'])assert.ok(await page.locator(control).evaluate(el=>el.getBoundingClientRect().height)>=44,'touch target: '+control);
   const color=await page.locator('#uploadMsg').evaluate(el=>getComputedStyle(el).color);
   const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
   const luminance=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];assert.ok(1.05/(luminance+.05)>=4.5,'normal text contrast against the light card');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   if(['review','refresh-failure','metadata-failure'].includes(mode))await page.screenshot({path:output+'/upload-'+name+'-'+mode+'-'+width+'.png'});
   if(mode==='review'){
     const archive=page.locator('[data-disclosure="history-files"] > summary');
     const result=await archive.evaluate(el=>{
       const area=el.closest('.sourceArchive'),folder=el.parentElement;
       const p={bubbles:true,clientX:50,clientY:15,isPrimary:true,pointerType:'touch'};
       const press=()=>el.dispatchEvent(new PointerEvent('pointerdown',p));
       const release=()=>area.dispatchEvent(new MouseEvent('click',p));
       press();el.dispatchEvent(new PointerEvent('pointercancel',p));release();
       const cancelled=folder.open;
       press();el.dispatchEvent(new PointerEvent('pointermove',{...p,clientY:40}));release();
       const dragged=folder.open;
       press();release();
       const stationary=folder.open;
       el.click();
       return [cancelled,dragged,stationary,folder.open];
     });
     assert.deepEqual(result,[false,false,true,false],'a retargeted tap opens the archive exactly once');
   }
   if(mode==='leave'){
     // The file panel was just tapped after returning. Centering a second
     // disclosure over the same touch point inside WebKit's double-tap
     // window can cancel the next gesture. Keep both actions independent.
     await page.waitForTimeout(700);
   }
   await revealReading(page,'history-files');
   const history=page.locator('#dataHistoryInventory');
   assert.equal(await history.locator('#inventoryRows').isVisible(),false,'inventory is secondary to the receipt');
   // This disclosure is below both the receipt and the backup action.
   // Settle the inner scroller before sending a real touch on phone widths.
   const summary=history.locator('button#inventoryToggle');
   await summary.waitFor({state:'visible',timeout:5000});
   assert.equal(await summary.textContent(),'O que já está no seu histórico');
   assert.equal(await summary.getAttribute('aria-expanded'),'false');
   assert.equal(await summary.getAttribute('aria-controls'),'inventoryRows');
   await summary.evaluate(el=>{
     el.scrollIntoView({block:'center',behavior:'instant'});
     return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))));
   });
   const target=await summary.evaluate(el=>{
     const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
     return el.contains(document.elementFromPoint(x,y));
   });
   assert.ok(target,'inventory summary must be reachable above the navigation bar');
   if(mode==='review'){
     const guarded=await summary.evaluate(el=>{
       const host=document.querySelector('#screenHost'),box=el.getBoundingClientRect();
       const p={bubbles:true,clientX:box.left+12,clientY:box.top+15,isPrimary:true,pointerType:'touch'};
       const retarget=()=>host.dispatchEvent(new MouseEvent('click',p));
       const down=()=>el.dispatchEvent(new PointerEvent('pointerdown',p));
       const expanded=()=>el.getAttribute('aria-expanded');
       down();el.dispatchEvent(new PointerEvent('pointercancel',p));retarget();
       const cancel=expanded();
       down();el.dispatchEvent(new PointerEvent('pointermove',{...p,clientY:p.clientY+30}));retarget();
       const drag=expanded();
       down();retarget();
       const stationary=expanded();
       el.click();
       return [cancel,drag,stationary,expanded()];
     });
     assert.deepEqual(guarded,['false','false','true','false'],'only a stationary tap may be recovered');
   }
   await summary.evaluate(el=>{
     window.__uploadQA.inventoryEvents=[];
     for(const type of ['pointerdown','pointerup','pointercancel','click'])document.addEventListener(type,event=>{
       window.__uploadQA.inventoryEvents.push([type,event.target.id||event.target.tagName,el.isConnected,event.clientX,event.clientY,event.isPrimary,Math.round(event.timeStamp)]);
     },{once:true,capture:true});
   });
   if(width<=840)await summary.tap();else await summary.click();
   try{
     await page.waitForFunction(()=>document.querySelector('#inventoryToggle')?.getAttribute('aria-expanded')==='true',null,{timeout:5000});
   }catch(error){
     console.error('Inventory interaction',await page.evaluate(()=>JSON.stringify(window.__uploadQA.inventoryEvents)));
     throw error;
   }
   await history.locator('.sourceCard').first().waitFor({state:'visible'});
   const inventory=await page.locator('#dataHistoryInventory .sourceCard>div').evaluateAll(nodes=>nodes.map(el=>{
    const title=el.querySelector('b'),detail=el.querySelector('small');
    return {titleBottom:title.getBoundingClientRect().bottom,detailTop:detail.getBoundingClientRect().top,font:parseFloat(getComputedStyle(title).fontSize)};
   }));
   assert.equal(inventory.length,9);assert.ok(inventory.every(x=>x.titleBottom<=x.detailTop+1&&x.font>=14),'data inventory keeps labels and explanations on separate readable lines');
   if(mode==='review'){
    const row=page.locator('.uploadAuditRow').filter({hasText:filename});assert.equal(await row.count(),1,'the received original is identifiable in file history');
    assert.ok(await row.locator('time').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))>=14);
    await row.screenshot({path:output+'/upload-history-'+name+'-'+width+'.png'});
    await page.locator('#dataHistoryInventory .sourceCard').first().screenshot({path:output+'/upload-inventory-'+name+'-'+width+'.png'});
   }
   // The previous receipt is cleared as soon as a different file is chosen.
   if(!await page.locator('[data-disclosure="files"]').evaluate(n=>n.open)){
     await page.locator('[data-disclosure="files"] > summary').press('Enter');
     await page.locator('#uploadForm').waitFor();
     assert.equal(await page.locator('#uploadMsg').innerText(),text);
   }
   await page.locator('#uploadFile').setInputFiles({name:'arquivo-sintetico-seguinte.pdf',mimeType:'application/pdf',buffer:Buffer.from('Invented next file')});
   assert.equal(await page.locator('#uploadMsg').innerText(),'');
  }
  const calls=await page.evaluate(()=>window.__uploadQA.calls);
  assert.equal(calls.filter(c=>c.kind==='storage').length,1,'one original per submission');
  assert.ok(calls.every(c=>['health-inbox','health_uploads','health-inspect-upload'].includes(c.target)),'no clinical, source or other mutations');
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  evidence.push({engine:name,width,mode,status:'passed',storageCalls:1,externalRequests:0});
  writeFileSync(output+'/upload-receipt-evidence.json',JSON.stringify(evidence,null,2)+'\n');await page.close();
 }
 await browser.close();
}
writeFileSync(output+'/upload-receipt-evidence.json',JSON.stringify(evidence,null,2)+'\n');
console.log('Upload receipts: '+evidence.length+' full-form cases passed with invented files and in-memory storage only.');
