import assert from 'node:assert/strict';

async function revealReading(page,key){
  const details=page.locator('details[data-disclosure="'+key+'"]');
  await details.locator(':scope > summary').waitFor();
  if(!await details.evaluate(node=>node.open))await details.locator(':scope > summary').click();
}
import {mkdirSync} from 'node:fs';
mkdirSync('artifacts/production-integration',{recursive:true});
import {chromium} from 'playwright';
import {FIXED_TODAY,makeDashboardFixture} from '../preview/compact-evidence/tests/health-dashboard-render-test.mjs';
const base=process.env.LTS_HEALTH_BASE_URL||'http://127.0.0.1:4175/v2/';
const parsed=new URL(base);assert.ok(['127.0.0.1','localhost'].includes(parsed.hostname));assert.equal(parsed.pathname,'/v2/');
function service(db){return `
window.__healthQA={reads:[],writes:[],planWrites:[],photoAttempts:[],photoReads:[]};
window.__reviewDb=${JSON.stringify(db)};
const mutation=(kind,target)=>{window.__healthQA.writes.push({kind,target});throw new Error('Synthetic QA forbids writes: '+kind+' '+target);};
const photoFolder='synthetic-health-dashboard-user/progress-photos',photos=new Map();
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:{user:{id:'synthetic-health-dashboard-user'}}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({error:null})},
 functions:{invoke:async(name,args)=>{if(args?.body?.action!=='status')return mutation('invoke',name);window.__healthQA.reads.push({function:name,action:'status'});return {data:window.__statusOverrides?.[name]||{configured:false,connected:false,received:false},error:null}}},rpc:(name)=>mutation('rpc',name),
 storage:{from:(name)=>({
  list:async(folder,{offset,limit})=>{
   assertPhotoScope(folder===photoFolder,name);
   window.__healthQA.photoReads.push(folder);
   return {data:[...photos.keys()].sort().reverse().slice(offset,offset+limit).map(key=>({name:key.split('/').at(-1)})),error:null};
  },
  upload:async(path,file,options)=>{
   assertPhotoScope(path.startsWith(photoFolder+'/')&&options.contentType==='image/png'&&options.upsert,name);
   photos.set(path,file);
   window.__healthQA.photoAttempts.push(path);
   return {error:window.__healthQA.photoAttempts.length===1?new Error('Synthetic transport interruption'):null};
  },
  download:async(path)=>{
   assertPhotoScope(path.startsWith(photoFolder+'/')&&photos.has(path),name);
   window.__healthQA.photoReads.push(path);
   return {data:photos.get(path),error:null};
  },
  remove:()=>mutation('remove',name)
 })},
 from(table){
  let from=0,to=999;const filters=[],orders=[];
  const rows=()=>{
   let selected=(window.__reviewDb[table]||[]).filter(row=>filters.every(([key,value])=>row[key]===value));
   if(orders.length)selected=selected.slice().sort((a,b)=>{for(const[key,asc]of orders){const result=String(a[key]??'').localeCompare(String(b[key]??''));if(result)return asc?result:-result;}return 0;});
   return selected;
  };
  const q={select(){return q;},eq(key,value){filters.push([key,value]);return q;},is(key,value){filters.push([key,value]);return q;},range(a,b){from=a;to=b;return q;},order(key,options={}){orders.push([key,options.ascending!==false]);return q;},limit(n){to=from+n-1;return q;},
   maybeSingle:async()=>{window.__healthQA.reads.push({table,single:true});const selected=rows();return selected.length>1?{data:null,error:{message:'Multiple synthetic rows'}}:{data:selected[0]||null,error:null};},
   then(resolve,reject){window.__healthQA.reads.push({table,from,to});return Promise.resolve({data:rows().slice(from,to+1),error:null}).then(resolve,reject);}
  };
  for(const name of ['insert','update','upsert','delete'])q[name]=()=>mutation(name,table);
  if(table==='health_workout_plans')q.upsert=async(record,options)=>{
   if(record.user_id!=='synthetic-health-dashboard-user'||record.status!=='planned'||options.onConflict!=='user_id,source_record_id')return mutation('upsert',table);
   const plans=window.__reviewDb[table]||[];
   window.__reviewDb[table]=plans.filter(row=>row.source_record_id!==record.source_record_id).concat(record);
   window.__healthQA.planWrites.push(record.source_record_id);
   return {data:null,error:null};
  };
  return q;
 }
})};
function assertPhotoScope(allowed,bucket){
 if(!allowed||bucket!=='health-inbox')mutation('photo scope',bucket);
}
`;}

const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
for(const width of [320,393,1440]){
 const page=await browser.newPage({viewport:{width,height:900}});const errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.hostname==='cdn.jsdelivr.net'&&['/npm/@supabase/supabase-js@2','/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js'].includes(url.pathname)){
   const db=makeDashboardFixture(FIXED_TODAY).db;
   db.health_workouts=db.health_workouts.map(row=>({...row,documented_energy_kind:'estimate',documented_duration_kind:'approximate'}));
   const latestBody=db.health_body_composition.find(row=>row.source_record_id==='synthetic-body-2');
   assert.ok(latestBody,'synthetic measurement exists');
   const bodyDoc={measurement_id:latestBody.source_record_id,document_date:latestBody.measured_at,document_type:'body_composition_report',title:'Laudo sintético',source_file:'test-original.pdf',extraction_status:'validated',confidence:'high'};
   db.health_documents=[...(db.health_documents||[]),
    {...bodyDoc,source_record_id:'synthetic-body-doc-1',original_file_id:'libfile_'+'a'.repeat(32)},
    {...bodyDoc,title:'Comparativo sintético',source_record_id:'synthetic-body-doc-2',original_file_id:'libfile_'+'b'.repeat(32)}
   ];
   db.health_workout_sets=[];
   db.health_workout_exercises=db.health_workout_exercises.map(row=>({...row,source_text:'Escala de placa: 4 × 8 — registro original de exemplo'}));
   return route.fulfill({contentType:'application/javascript',body:service(db)});
  }
  if(url.origin===parsed.origin&&route.request().method()==='GET')return route.continue();
  external.push({origin:url.origin,method:route.request().method()});return route.abort();
 });
 await page.clock.setFixedTime(new Date(FIXED_TODAY+'T15:00:00Z'));
 await page.goto(base+'#hoje');await page.locator('[data-week-pane="legacy"]').click();
 await page.locator('[data-health-dashboard]').waitFor();
 assert.equal(await page.locator('[data-preview-readonly-banner]').count(),0);
 assert.equal(await page.locator('[data-dashboard-card]').count(),7);
 const navigate=async destination=>{
  if(width>840)await page.locator(`#primaryNav [data-route="${destination}"]`).click();
  else if(['hoje','nutricao','treinos','evolucao'].includes(destination))await page.locator(`#mobileNav [data-route="${destination}"]`).click();
  else{await page.locator('#mobileNav [data-route="mais"]').click();await page.locator(`#moreSheet [data-route="${destination}"]`).click();}
  await page.waitForFunction(r=>document.querySelector(`#primaryNav [data-route="${r}"]`)?.getAttribute('aria-current')==='page',destination);
  if(destination==='hoje')await page.locator('[data-week-pane="legacy"]').click();
  const marker={treinos:'.ltsTrainingReference',bio:'.ltsCompositionV2',saude:'.ltsLabsV2',evolucao:'.ltsEvolutionOverview',hoje:'[data-health-dashboard]'}[destination];
  if(marker)await page.locator('#screenHost '+marker).waitFor({state:'visible'});
 };
 await navigate('treinos');await page.locator('#training-tab-history').click();
 await page.getByRole('searchbox',{name:'Buscar',exact:true}).fill('preserved search');
 const historyLength=await page.evaluate(()=>history.length);
 await navigate('treinos');assert.equal(await page.evaluate(()=>history.length),historyLength,'repeated route tap adds no duplicate history');
 await navigate('bio');await page.getByRole('button',{name:'Voltar',exact:true}).click();
 await page.waitForURL('**/#treinos');
 assert.equal(await page.getByRole('searchbox',{name:'Buscar',exact:true}).inputValue(),'preserved search','route Back preserves session filters');
 await page.getByRole('button',{name:'Limpar filtros',exact:true}).click();
 for(const destination of ['saude','evolucao']){
  await navigate(destination);await page.getByRole('button',{name:'Voltar',exact:true}).click();
  await page.waitForURL('**/#treinos');
  assert.equal(await page.getByRole('searchbox',{name:'Buscar',exact:true}).inputValue(),'');
 }
 assert.equal(await page.locator('#training-tab-progress').count(),0,'exercise history stays behind the records action');
 // Let the route and the restored search state settle before moving keyboard focus.
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
 await page.locator('.trainingRecords').focus();
 await page.keyboard.press('Enter');
 await page.locator('.ltsExerciseDirectory').waitFor();
 await page.locator('#training-tab-history').press('Enter');
 await page.locator('.ltsTrainingHistory [data-depth-clear="training"]').waitFor();
 await page.locator('#training-tab-history').press('ArrowRight');
 assert.equal(await page.locator('#training-tab-plan').getAttribute('aria-selected'),'true');
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await page.evaluate(()=>document.activeElement.id),'training-tab-plan','arrow navigation retains focus on the selected tab');
 await page.locator('#training-tab-history').press('End');
 assert.equal(await page.locator('#training-tab-plan').getAttribute('aria-selected'),'true');
 await page.locator('#training-tab-plan').press('ArrowRight');
 assert.equal(await page.locator('#training-tab-summary').getAttribute('aria-selected'),'true','arrow navigation wraps');
 await page.locator('#training-tab-summary').press('ArrowLeft');
 await page.locator('#training-tab-plan').press('Home');
 assert.equal(await page.getByRole('tabpanel').getAttribute('aria-labelledby'),'training-tab-summary');
 assert.equal(await page.locator('[role="tab"][tabindex="0"]').count(),1);
 await navigate('hoje');
 for(const route of ['treinos','bio','nutricao','saude','analise','tratamentos','dados','timeline','evolucao','hoje']){
  await page.evaluate(r=>{location.hash=r},route);
  await page.waitForTimeout(150);
  await page.waitForFunction(r=>document.querySelector('#screenHost')?.dataset.productLayoutRoute===r||r==='evolucao'||r==='timeline'||r==='dados'||r==='tratamentos',route);
  assert.ok((await page.locator('#screenHost').innerText()).trim().length>30,route+' renders');
  assert.equal(await page.evaluate(async()=>{const {state}=await import('./src/core.js');return state.route}),route);
  if(route==='treinos'){
   assert.equal(await page.getByText('Energia estimada',{exact:true}).count(),1,'documented energy estimate is identified at '+width);
   assert.equal(await page.getByText('Duração aproximada',{exact:true}).count(),1,'documented approximate duration is identified at '+width);
   assert.equal(await page.locator('.ltsRefTrainMetrics').getByText('Séries em texto',{exact:true}).count(),1,'original textual sets are not a confirmed zero at '+width);
   await page.getByRole('tab',{name:'Exercícios',exact:true}).click();
   assert.ok(await page.getByText('Escala de placa: 4 × 8 — registro original de exemplo',{exact:true}).count()>0,'literal source units remain readable');
   assert.ok((await page.locator('.ltsRefExerciseCard').first().innerText()).includes('Séries em texto'));
   const sourceGeometry=await page.locator('.ltsRefSetEmpty').first().evaluate(node=>{
    const range=document.createRange();range.selectNodeContents(node);
    return{textWidth:range.getBoundingClientRect().width,cardWidth:node.closest('.ltsRefExerciseCard').getBoundingClientRect().width};
   });
   assert.ok(sourceGeometry.textWidth>=Math.min(240,sourceGeometry.cardWidth*.65),'original text uses the card width, not the first table column at '+width);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'textual exercise details fit '+width);
   await page.screenshot({path:`artifacts/production-integration/training-text-sets-${width}.png`});
   await page.getByRole('tab',{name:'Resumo',exact:true}).click();
   await page.screenshot({path:`artifacts/production-integration/training-qualifiers-${width}.png`});
   const workoutCount=await page.evaluate(()=>window.__reviewDb.health_workouts.length);
   await page.getByRole('tab',{name:'Plano',exact:true}).click();
   const plans=page.locator('#personalWorkoutPlans');
   await plans.getByRole('button',{name:'Planejar treino',exact:true}).click();
   const planForm=page.locator('#workoutPlanEntryForm');
   await planForm.locator('[name="title"]').fill('Planejamento sintético');
   await planForm.locator('[name="planned_content"]').fill('Remada · 3 séries de 10\nSupino · 3 séries de 8');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'planning form fits '+width);
   await planForm.getByRole('button',{name:'Salvar planejamento'}).click();
   await page.locator('#entryModal').waitFor({state:'hidden'});
   await plans.getByText('Planejamento sintético',{exact:true}).waitFor();
   await plans.getByRole('button',{name:'Editar planejamento'}).click();
   assert.equal(await planForm.locator('[name="planned_content"]').inputValue(),'Remada · 3 séries de 10\nSupino · 3 séries de 8');
   await planForm.locator('[name="title"]').fill('Planejamento revisado');
   await planForm.getByRole('button',{name:'Salvar planejamento'}).click();
   await page.locator('#entryModal').waitFor({state:'hidden'});
   await plans.getByText('Planejamento revisado',{exact:true}).waitFor();
   assert.equal(await plans.locator('.personalWorkoutPlan').count(),1);
   const planProof=await page.evaluate(()=>({ids:window.__healthQA.planWrites,workouts:window.__reviewDb.health_workouts.length}));
   assert.equal(planProof.ids.length,2);
   assert.equal(planProof.ids[0],planProof.ids[1]);
   assert.equal(planProof.workouts,workoutCount,'planning does not count as a completed session');
   await page.getByRole('tab',{name:'Resumo',exact:true}).click();
  }
  await page.screenshot({path:`artifacts/production-integration/${route}-${width}.png`,fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,route+' fits '+width);
  if(['bio','treinos'].includes(route)){
   await page.locator(`#screenHost [data-entry="${route==='bio'?'body':'workout'}"]`).click();await page.locator('#entryModal:not(.hidden)').waitFor();
   assert.equal(await page.locator('#entryModal input:not([disabled])').count()>0,true,'operational fields available');
   if(route==='treinos'){
    const effort=page.getByLabel('Esforço percebido (0 a 10)',{exact:true});
    assert.equal(await effort.inputValue(),'');
    assert.equal(await effort.getAttribute('max'),'10');
   }
   await page.locator('#closeEntry').click();await page.locator('#entryModal').waitFor({state:'hidden'});
   assert.equal(await page.locator('#entryModal').evaluate(e=>e.classList.contains('hidden')),true);
   await page.locator(`#screenHost [data-entry="${route==='bio'?'body':'workout'}"]`).click();await page.locator('#entryModal:not(.hidden)').waitFor();
   await page.locator('#closeEntry').click();await page.locator('#entryModal').waitFor({state:'hidden'});
   assert.equal(await page.locator('#entryModal').evaluate(e=>e.classList.contains('hidden')),true);
   assert.equal(await page.evaluate(()=>location.hash),'#'+route,'cancel retains route');
  }
  if(route==='bio'){
   assert.deepEqual(await page.evaluate(()=>window.__healthQA.photoReads),[],'composition does not preload private photos');
   const bodyDetail=page.locator('.ltsCompositionV2[data-composition-view="detail"]');
   await revealReading(page,'measurement-history');
   await page.locator('.ltsCompositionHistoryRow[data-depth-composition-record="synthetic-body-2"]').click();
   await bodyDetail.waitFor();
   const originalControls=bodyDetail.locator('[data-body-original]');
   assert.deepEqual(await originalControls.allTextContents().then(x=>x.map(v=>v.trim().split(' ↗')[0])),['Abrir laudo da medição (PDF)','Abrir comparativo (PDF)']);
   assert.equal(await bodyDetail.evaluate(el=>el.getBoundingClientRect().width<=document.documentElement.clientWidth+1),true);
   await bodyDetail.locator('header [data-depth-composition-back]').click();
   await revealReading(page,'measurement-history');
   await page.locator('.ltsCompositionHistoryRow[data-depth-composition-record="synthetic-body-20"]').click();
   await bodyDetail.waitFor();
   assert.equal(await bodyDetail.locator('[data-body-original]').count(),0,'no links for a different measurement');
   await bodyDetail.locator('header [data-depth-composition-back]').click();
   const control=page.getByRole('button',{name:'Fotos de acompanhamento'});
   await control.click();
   const photos=page.getByRole('dialog',{name:'Fotos de acompanhamento'});
   await photos.getByText('Nenhuma foto salva.').waitFor();
   const file=photos.getByLabel('Foto',{exact:true});
   const save=photos.getByRole('button',{name:'Salvar foto'});
   await photos.getByLabel('Data da foto').fill('2026-02-03');
   await file.setInputFiles({name:'invalido.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
   await save.click();
   await photos.getByText(/Escolha uma data válida/).waitFor();
   assert.deepEqual(await page.evaluate(()=>window.__healthQA.photoAttempts),[]);
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGO0yJ7IwMDAxMDAwMDAAAAOQQE4cX1qbgAAAABJRU5ErkJggg==','base64');
   await file.setInputFiles({name:'privado.png',mimeType:'image/png',buffer:png});
   await save.click();
   await photos.getByText(/Não foi possível confirmar o envio/).waitFor();
   await save.click();
   await photos.getByText('Foto salva.',{exact:true}).waitFor();
   const attempts=await page.evaluate(()=>window.__healthQA.photoAttempts);
   assert.equal(attempts.length,2);
   assert.equal(attempts[0],attempts[1],'retry preserves the same file identity');
   await photos.getByRole('button',{name:'Fechar'}).click();
   await photos.waitFor({state:'hidden'});
   await control.click();
   const saved=photos.getByRole('button',{name:'Ver foto de 03/02/2026'});
   await saved.waitFor();
   assert.equal(await saved.count(),1);
   await saved.click();
   const image=photos.getByRole('img',{name:'Foto de acompanhamento de 03/02/2026'});
   await image.waitFor();
   assert.ok(await image.evaluate(node=>node.getAttribute('src').startsWith('blob:')));
   const bounds=await photos.boundingBox();
   assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1,'private dialog fits '+width);
   await photos.getByRole('button',{name:'Fechar'}).click();
   await photos.waitFor({state:'hidden'});
  }
 }
 const forms=await page.evaluate(async()=>{
  const {state}=await import('./src/core.js');
  const {renderGoals}=await import('./src/personal-goals.js');
  state.domainStatus.goals='ready';const host=document.createElement('div');host.innerHTML=renderGoals();
  return {goalsDisabled:host.querySelector('button[type="submit"]').disabled,preview:!!window.LTSPreviewReadOnly};
 });
 assert.deepEqual(forms,{goalsDisabled:false,preview:false});
 await page.screenshot({path:`artifacts/production-integration/home-${width}.png`,fullPage:true});
 await page.screenshot({path:`artifacts/production-integration/home-viewport-${width}.png`});
 assert.deepEqual(await page.evaluate(()=>window.__healthQA.writes),[],'navigation produces no writes when disconnected');
 // Mobile Home owns its header; account controls remain in the sources area.
 if(await page.locator('[data-week-pane="legacy"]').isVisible())await page.locator('[data-week-pane="legacy"]').click();
 await page.locator('.studyFooter [data-route="dados"]').click();
 await page.waitForFunction(()=>location.hash==='#dados');
 await page.getByRole('heading',{name:'Dados & fontes',exact:true}).waitFor();
 // A refresh must retrieve connection status as well as table rows. These are
 // invented old dates, unrelated to the owner's source history.
 await page.evaluate(()=>{
  window.__statusOverrides={
   'health-polar-connection':{configured:true,connected:true,update_mode:'scheduled_hourly',last_sync_at:'2001-04-03T07:15:00Z',last_scheduled_sync_at:'2001-04-03T07:15:00Z'},
   'health-auto-export-connection':{configured:true,received:true,last_received_at:'2001-04-03T08:20:00Z',last_metric_date:'2001-04-02'},
   'health-google-connection':{configured:true,connected:false}
  };
  window.__reviewDb.health_daily_nutrition=[{source_record_id:'invented-file',nutrition_date:'2001-03-01',source:'MyFitnessPal',calories_kcal:1234}];
  window.__reviewDb.health_nutrition_meals=[];
  const bridge=(date,source)=>({source_record_id:'health_auto_export:invented:'+date,metric_date:date,metric_type:'dietary_energy_kcal',value:1234,unit:'kcal',source_name:'Apple Saúde · '+source,source_family:'health_auto_export',canonical_status:'canonical',confidence:'authenticated_auto_export'});
  window.__reviewDb.health_source_daily_metrics=[bridge('2001-04-01','MyFitnessPal'),bridge('2001-04-02','Origem não informada pelo Saúde')];
  window.__reviewDb.health_polar_sessions=[{source_record_id:'invented-polar-session',workout_date:'2001-04-02',source_name:'Polar Flow'}];
  window.__reviewDb.health_workout_source_evidence=[];
  window.__reviewDb.health_medication_events=[{source_record_id:'invented-historical-event',event_date:'2001-03-02',medication:'Registro histórico de exemplo',event_type:'application',source:'Relato de exemplo',local_time:'07:45',recorded_site:'glute',recorded_side:'left'}];
 });
 assert.equal(await page.locator('#refreshBtn').isVisible(),true,'Sources exposes refresh at '+width);
 await page.locator('#refreshBtn').click();
 await page.waitForFunction(()=>document.querySelector('[data-connections]')?.textContent.includes('03/04/2001, 04:15:00'));
 await revealReading(page,'accounts');
 assert.ok((await page.locator('[data-health-auto-export]').innerText()).includes('03/04/2001, 05:20:00'));
 const googleCard=page.locator('[data-google-health]');
 const googleConnect=googleCard.getByRole('button',{name:'Conectar Google Health',exact:true});
 await googleConnect.waitFor();
 assert.ok((await googleConnect.boundingBox()).height>=44,'Google connect button has a mobile touch target');
 assert.equal(await googleCard.getByRole('button',{name:'Conferir água dos últimos 30 dias'}).count(),0,'a disconnected account cannot read water');
 const mfpCard=page.locator('.sourceStatus[data-source-key="myfitnesspal"] > details').filter({hasText:'Totais identificados como MyFitnessPal'});
 await mfpCard.locator(':scope > summary').click();
 const mfpText=await mfpCard.innerText();
 assert.ok(mfpText.includes('Histórico por arquivo até: 01/03/2001'));
 assert.ok(mfpText.includes('pelo Saúde do iPhone até: 01/04/2001'));
 assert.ok(!mfpText.includes('02/04/2001'),'anonymous newer source cannot advance MyFitnessPal coverage');
 assert.equal(await page.getByText('Sessões recebidas do Polar até: 02/04/2001',{exact:true}).count(),1);
 const activity=page.locator('[data-polar-activity]');
 await activity.getByRole('button',{name:'Permitir passos do Polar',exact:true}).waitFor();
 assert.equal(await activity.getByRole('button',{name:'Conferir passos do Polar',exact:true}).count(),0,'an existing training/sleep grant does not authorize daily activity');
 await page.evaluate(()=>{window.__statusOverrides['health-polar-connection']={...window.__statusOverrides['health-polar-connection'],activity_authorized:true,activity_observations:[{date:'2001-04-03',observed_steps:12,unit:'count',sample_count:2,source_name:'Polar Flow · aparelho de exemplo',received_at:'2001-04-03T08:00:00Z',coverage_verified:false}]};});
 await page.locator('[data-polar-check]').click();
 await activity.getByRole('button',{name:'Conferir passos do Polar',exact:true}).waitFor();
 await activity.locator('summary').click();
 assert.ok((await activity.innerText()).includes('12 passos nas amostras'));
 assert.ok((await activity.innerText()).includes('não comprovam o total de um dia completo'));
 assert.ok((await activity.innerText()).includes('Polar Flow · aparelho de exemplo'));
 const connectionGrid=page.locator('[data-connections]>.sourceStatusGrid');
 const gridBox=await connectionGrid.boundingBox(),connectionBoxes=await connectionGrid.locator(':scope>.sourceStatus').evaluateAll(nodes=>nodes.map(el=>({x:el.getBoundingClientRect().x,y:el.getBoundingClientRect().y,width:el.getBoundingClientRect().width})));
 assert.equal(connectionBoxes.length,2,'both existing connection cards remain present');
 assert.ok(connectionBoxes.every(box=>box.width>=gridBox.width*(width<=720?.95:.45)),'connection cards use their available panel width at '+width);
 assert.equal(Math.abs(connectionBoxes[0].y-connectionBoxes[1].y)<1,width>720,'connection cards share a desktop row and stack on mobile');
 assert.ok(await connectionGrid.locator('button,summary').evaluateAll(nodes=>nodes.filter(el=>el.getBoundingClientRect().height>0).every(el=>el.getBoundingClientRect().height>=44&&Number.parseFloat(getComputedStyle(el).fontSize)>=14)),'visible account actions remain readable touch targets at '+width);
 await page.screenshot({path:`artifacts/production-integration/source-history-${width}.png`,fullPage:true});
 await page.screenshot({path:`artifacts/production-integration/source-viewport-${width}.png`});
 await mfpCard.screenshot({path:`artifacts/production-integration/source-card-${width}.png`});
 // A missing-water action must reach its own receiving status, past Polar,
 // without opening setup, changing keys, or leaving a sticky jump on other visits.
 await page.evaluate(()=>{location.hash='hoje'});
 await page.locator('[data-week-pane="legacy"]').click();
 await page.locator('[data-dashboard-card="water"] [data-source-focus="water"]').waitFor();
 if(width===393)await page.setViewportSize({width,height:650});
 await page.locator('[data-dashboard-card="water"] [data-source-focus="water"]').click();
 await page.waitForFunction(()=>document.activeElement?.id==='health-auto-export-title');
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const receiver=page.locator('[data-health-auto-export]');
 assert.match(await receiver.locator('.pill').innerText(),/Água sem atualização/);
 assert.match(await receiver.locator('.healthSourceCaution').innerText(),/Chegaram outros dados/);
 const setup=receiver.locator('[data-disclosure="health-auto-export-setup"]');
 assert.equal(await setup.getAttribute('open'),null,'water diagnosis does not open configuration');
 for(const action of ['rotate','disconnect'])assert.equal(await receiver.locator(`[data-hae-action="${action}"]`).isVisible(),false,'configuration is secondary');
 assert.equal(await receiver.locator('[data-hae-check]').isVisible(),true,'receipt check remains directly available');
 for(const selector of ['.healthSourceCaution','details>summary'])assert.ok(await receiver.locator(selector).evaluate(el=>Number.parseFloat(getComputedStyle(el).fontSize))>=14,'receiving text remains readable at '+width);
 assert.ok(await receiver.locator('[data-hae-check]').evaluate(el=>el.getBoundingClientRect().height)>=44,'primary receiving action retains a touch target');
 const box=await receiver.locator('h2').boundingBox();
 assert.ok(box.y>=0&&box.y+box.height<(width===393?650:900),'receiving heading is actually in view at '+width+': '+JSON.stringify(box));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'targeted receiving status fits '+width);
 await page.screenshot({path:`artifacts/production-integration/water-receiving-focus-${width}.png`});
 await setup.locator('summary').click();
 assert.equal(await receiver.locator('[data-hae-action="rotate"]').isVisible(),true,'existing configuration remains accessible');
 await setup.locator('summary').click();
 await page.evaluate(()=>{location.hash='hoje'});await page.locator('[data-week-pane="legacy"], [data-health-dashboard]').first().waitFor();if(await page.locator('[data-week-pane="legacy"]').isVisible())await page.locator('[data-week-pane="legacy"]').click();await page.locator('[data-health-dashboard]').waitFor();
 if(await page.locator('[data-week-pane="legacy"]').isVisible())await page.locator('[data-week-pane="legacy"]').click();
 await page.locator('.studyFooter [data-route="dados"]').click();
 await page.getByRole('heading',{name:'Dados & fontes',exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelector('#screenHost')?.scrollTop===0);
 assert.equal(await page.evaluate(()=>document.activeElement?.id==='health-auto-export-title'),false,'ordinary source entry is not hijacked by prior context');
 if(width===393)await page.setViewportSize({width,height:900});
 await page.evaluate(()=>{location.hash='tratamentos'});
 await page.getByRole('heading',{name:'Protocolos',exact:true}).waitFor();
 await page.locator('[data-disclosure="protocol-events"] > summary').click();
 const legacy=await page.locator('.timelineItem.rich').filter({hasText:'Registro histórico de exemplo'}).innerText();
 assert.ok(legacy.includes('07:45 · glúteo esquerdo'),'bounded saved historical context survives the actual loader and renderer');
 await page.screenshot({path:`artifacts/production-integration/legacy-context-${width}.png`,fullPage:true});
 await page.evaluate(()=>{
  window.__statusOverrides['health-polar-connection'].last_scheduled_sync_at='2001-04-04T07:15:00Z';
  window.__statusOverrides['health-auto-export-connection'].last_received_at='2001-04-04T08:20:00Z';
  location.hash='dados';
 });
 await page.waitForFunction(()=>document.querySelector('[data-connections]')?.textContent.includes('04/04/2001, 04:15:00'));
 await revealReading(page,'accounts');
 assert.ok((await page.locator('[data-health-auto-export]').innerText()).includes('04/04/2001, 05:20:00'),'returning to Sources refreshes its receipt status');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'source dates fit '+width);
 assert.deepEqual(await page.evaluate(()=>window.__healthQA.writes),[],'status refresh and historical reading cannot mutate records or renew authorisation');
 await page.evaluate(async()=>{
  const common={metric_date:'2026-09-23',unit:'mL',canonical_status:'held',source_family:'google_health_takeout',confidence:'authenticated_google_takeout',source_name:'MyFitnessPal · Google Health'};
  window.__reviewDb.health_source_daily_metrics.push(
   {...common,source_record_id:'google_health_takeout:water-source:'+'a'.repeat(64),metric_type:'dietary_water_source_total_ml',value:1234},
   {...common,source_name:'Google Health App',source_record_id:'google_health_takeout:water-event:'+'b'.repeat(64),metric_type:'dietary_water_source_event_ml',value:130},
   {...common,source_family:'health_auto_export',confidence:'authenticated_auto_export',canonical_status:'canonical',source_name:'Telefone de teste',source_record_id:'health_auto_export:synthetic-water-source',metric_type:'dietary_water_ml',value:1364},
   {...common,metric_date:'2030-02-11',source_family:'myfitnesspal',source_name:'MyFitnessPal',confidence:'account_authenticated_export',canonical_status:'canonical',source_record_id:'mfp-water:2030-02-11',metric_type:'dietary_water_ml',value:1500},
   {...common,metric_date:'2030-02-11',source_family:'health_auto_export',source_name:'Telefone de teste',confidence:'authenticated_auto_export',canonical_status:'canonical',source_record_id:'health_auto_export:next-day',metric_type:'dietary_water_ml',value:1800}
  );
  const {refreshData}=await import('./src/data-layer.js');
  await refreshData('nutricao');
 });
 await navigate('nutricao');
 await revealReading(page,'nutrition-about');
 await revealReading(page,'nutrition-water-history');
 const waterHistory=page.getByRole('region',{name:'Histórico de água por origem',exact:true});
 assert.ok((await waterHistory.innerText()).includes('O registro de água mais recente recebido do iPhone é de 11/02/2030.'));
 const historyToggle=waterHistory.getByText('Comparar registros de 2 dias');
 await historyToggle.click();
 const sourceTable=waterHistory.getByRole('table');
 await sourceTable.waitFor({state:'visible'});
 const sourceText=await sourceTable.innerText();
 for(const label of ['23/09/2026','1.234','1.364','130 mL','Totais diferentes'])assert.ok(sourceText.includes(label),label);
 const directRow=await sourceTable.getByRole('row').filter({hasText:'11/02/2030'}).innerText();
 for(const label of ['Original MyFitnessPal','1.500','Sem registro','1.800','Totais diferentes'])assert.ok(directRow.includes(label),label);
 assert.equal(await waterHistory.evaluate(el=>el.querySelector('table').getBoundingClientRect().width<=el.querySelector('table').parentElement.clientWidth+1),true,'source history fits '+width);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'nutrition fits '+width);
 await waterHistory.screenshot({path:`artifacts/production-integration/water-source-history-${width}.png`});
 await historyToggle.click();assert.equal(await sourceTable.isVisible(),false);
 assert.deepEqual(await page.evaluate(()=>window.__healthQA.writes),[],'source inspection is read-only');
 await page.locator('#logoutBtn').click();await page.locator('#login:not(.hidden)').waitFor();
 assert.equal(await page.locator('#app').evaluate(e=>e.classList.contains('hidden')),true);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[],'no unexpected external request');await page.close();
}
// Missing real session must remain at login, not enter fixture or render data.
const page=await browser.newPage();
await page.route('**/*',route=>{
 if(new URL(route.request().url()).origin===parsed.origin)return route.continue();
 if(route.request().url().includes('@supabase/supabase-js'))return route.fulfill({contentType:'application/javascript',body:"window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}})}"});
 return route.abort();
});
await page.goto(base);await page.locator('#login:not(.hidden)').waitFor();
assert.equal(await page.locator('#app').evaluate(e=>e.classList.contains('hidden')),true);
await browser.close();console.log('Production entry at 320/393/1440px, 10 routes, status refresh/reentry, separate source coverage, literal historical context, logout, absent-session auth and operational forms passed; synthetic authenticated SDK only; no external writes.');
