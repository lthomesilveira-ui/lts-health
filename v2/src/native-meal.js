import {personalFoods} from '../meal-pilot/quick-food.js';
import {state,sb,esc,fmtNum,fmtDate} from './core.js';
import {localDay} from './week-model.js';
import {mealBlocks} from './meal-blocks-model.js';
import {mealDays,mealFields} from './native-meal-model.js';
import {mealVision} from '../meal-pilot/meal-api.js';
import {openFoodEdit} from '../meal-pilot/meal-edit.js';
import {mealDraft} from '../meal-pilot/meal-model.js';
import {openMealPilot} from '../meal-pilot/meal-ui.js';
import {quickIndex,liveMeals,populateQuick,amountText,slots} from '../meal-pilot/meal-fast.js';

const myFoods=owner=>personalFoods(owner,()=>state.session?.user?.id);
function foodIndex(owner,history,payload,date){
 return quickIndex(history,{...payload,customFoods:myFoods(owner).read()},date);
}

let collection=null;
function suggestions(owner){
  if(collection?.owner===owner)return collection;
  const cache=collection={owner,data:{}};
  cache.ready=(async()=>{
    try{
      const {data,error}=await sb.from('health_meal_suggestions').select('payload').eq('user_id',owner).range(0,0);
      if(error)throw error;
      if(collection===cache&&state.session?.user?.id===owner)cache.data=data?.[0]?.payload||{};
    }catch{if(collection===cache)collection=null;}
    return cache.data;
  })();
  return cache;
}

export function syncMealSearch(host,draft){
  const root=host.querySelector('.mealFast'),owner=state.session?.user?.id;
  if(!owner||!root)return;
  const cache=suggestions(owner),q=root.querySelector('[data-fast-search]');
  const open=host.querySelector('[data-meal-open]');
  if(!open||open.disabled){q.disabled=true;q.placeholder='Diário indisponível';return;}
  const target=root.querySelector('[data-fast-slot]'),hint=root.querySelector('[data-next-meal]');
  for(const button of root.querySelectorAll('.mfCapture button'))button.disabled=false;
  const gallery=root.querySelector('[data-food-image]');
  root.querySelector('[data-image-toggle]').onclick=()=>gallery.click();
  gallery.onchange=()=>{
    const file=gallery.files?.[0];
    gallery.value='';
    if(!file||!open.isConnected||open.disabled||state.session?.user?.id!==owner)return;
    open.mealImage=file;
    try{open.click();}finally{delete open.mealImage;}
  };
  if(target){
    if(mealTarget?.owner===owner&&mealTarget.date===localDay())target.value=mealTarget.slot;
    target.onchange=()=>{if(hint)hint.hidden=true;mealTarget={owner,date:localDay(),slot:target.value};};
  }
  if(draft)q.value=draft.text;
  function connect(payload){
    if(!root.isConnected||state.session?.user?.id!==owner)return;
    const index=foodIndex(owner,state.data.mealEntries,payload,localDay());
    if(target&&!(mealTarget?.owner===owner&&mealTarget.date===localDay())){
      target.value=index.next;
      if(hint){
        hint.textContent='Refeição selecionada';
        hint.hidden=false;
      }
    }
    populateQuick(root,index,pick=>{
      if(!open.isConnected||state.session?.user?.id!==owner||open.disabled)return;
      open.mealPick=pick;
      if(pick.create)open.refreshFoods=()=>connect(cache.data);
      try{open.click();}finally{delete open.mealPick;delete open.refreshFoods;}
    });
    root.querySelector('.mfScrollHint')?.remove();
    const firstStrip=root.querySelector('.mfStrip');
    if(firstStrip){
      const help=document.createElement('p');
      help.className='mfScrollHint';
      help.textContent='Deslize para ver mais atalhos →';
      help.hidden=true;
      firstStrip.before(help);
      const updateHint=()=>{help.hidden=!!q.value||![...root.querySelectorAll('.mfStrip')].some(el=>el.scrollWidth>el.clientWidth+1);};
      requestAnimationFrame(updateHint);
      const search=q.oninput;
      q.oninput=event=>{search?.call(q,event);updateHint();};
      q.onsearch=q.oninput;
    }
  }
  const first=cache.data;
  connect(first);
  if(draft?.focus){q.focus({preventScroll:true});q.setSelectionRange(draft.pos,draft.pos);}
  cache.ready.then(payload=>{if(first!==payload)connect(payload);});
}

const number=value=>fmtNum(value,0,0);
const macros=t=>t.mealMacrosOnly?'Proteína informada apenas no total da refeição.':number(t.protein)+' g de proteína · '+number(t.carbs)+' g de carboidratos · '+number(t.fat)+' g de gordura'+(Number.isFinite(t.fiber)?' · '+number(t.fiber)+' g de fibra':'');
export function blockMacros(t){
  if(!t)return '';
  return '<div class="mbMacros">'+[['protein','Proteína'],['carbs','Carboidratos'],['fat','Gordura']].map(([key,label])=>
    '<span>'+label+' <strong>'+(Number.isFinite(t[key])?number(t[key])+' g':'Sem dado')+'</strong></span>').join('')+'</div>';
}
const clock=t=>t?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(t)):'';
let writing=false,modal=null,correction=null,message='',messageOwner,mealTarget=null;
export const mealCorrectionDate=()=>correction?.owner===state.session?.user?.id?correction?.date:null;
export function closeMeal(){correction=null;collection=null;mealTarget=null;modal?.close();modal=null;message='';}
export function snapMealButton(store){
  const disabled=writing||store.status.mealEntries!=='ready';
  return `<div class="snapTools"><button type="button" data-snap-meal aria-label="Fotografar refeição e identificar com Groq" ${disabled?'disabled':''}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h2l2-3h6l2 3h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="4"/></svg>
    <span>Foto rápida</span></button>
    <button type="button" data-scan-meal aria-label="Código de barras" ${disabled?'disabled':''}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M6 8v8m3-8v8m4-8v8m2-8v8m3-8v8"/></svg>
      <span>Código de barras</span></button></div>`;
}
export function mealActionButton(store,label='+ Refeição'){
  const disabled=writing||store.status.mealEntries!=='ready'?'disabled':'';
  if(label==='Mais opções')return `<button type="button" data-meal-open data-meal-capture ${disabled} aria-label="Mais opções de refeição">Mais opções</button>`;
  return `<button type="button" data-meal-open ${disabled}>${esc(label)}</button>`;
}
export function mealJournal(store,date=localDay(),points={},allowAdd=true,separateAction=false,shownAbove=false){
  const model=mealBlocks(store,date,points),{blocks,day,totals,excludedNative}=model;
  const rows=day?.meals||[],total=day?.totals,status=store.status.mealEntries;
  const disabled=writing||status!=='ready'?'disabled':'';
  const hasImport=points.energy?.imported||points.protein?.imported||points.energy?.overlap||points.protein?.overlap;
  const imported=points.energy?.imported;
  const merged=points.energy?.mealMerged;
  const chosen=day?.choice||'use_native';
  const choices=total&&!merged&&(hasImport||day.choice)&&points.energy?`
    <p>${day.choice?'Total selecionado':'Escolha qual registro usar.'}</p>
    <div class="mealChoices"><button data-meal-choice="use_native" data-date="${date}" aria-pressed="${chosen==='use_native'}" ${disabled}>LTS${chosen==='use_native'?'':' · '+number(total.kcal)+' kcal'}</button>
    <button data-meal-choice="use_imported" data-date="${date}" aria-pressed="${chosen==='use_imported'}" ${imported?.value==null?'disabled':disabled}>Importado${imported?.value==null?' indisponível':chosen==='use_imported'?'':' · '+number(imported.value)+' kcal'}</button></div>`:'';
  const line=(row,subtotalShown=false)=>row.imported
    ?row.slot?'':'<small data-meal-import>'+esc(row.label)+'</small>'
    :`<div data-meal-row>${row.items.map((x,i)=>`<div class="mealFood">
      <details data-disclosure="meal-${esc(row.id)}-${row.indices?.[i]??i}">
        <summary><span><b>${esc(x.food)}</b><small>${esc(amountText(x))}${subtotalShown?'':' · '+number(x.kcal)+' kcal'}</small></span></summary>
        <small>${macros(x)}</small>
        <small>${[x.uncertainty.portion?'Porção estimada':'',x.uncertainty.oil?'Óleo a conferir':'',x.uncertainty.sauce?'Molho a conferir':''].filter(Boolean).join(' · ')}</small>
        <small>Registro${row.recorded?' · '+esc(clock(row.recorded)):''}${row.photoUsed?' · Registro com foto':''}</small>
      </details>
      <button type="button" data-meal-edit="${esc(row.id)}" data-item="${row.indices?.[i]??i}" data-date="${date}" aria-label="Editar ${esc(x.food)}" ${disabled}>Editar</button>
    </div>`).join('')}</div>`;
  // A sole meal equals the full day. Its breakdown remains one tap away
  // while both the day total and every meal subtotal keep a stable identity.
  const single=blocks.filter(block=>block.totals).length===1;
  const group=({label,slot,rows,totals})=>{
    const subtotal=totals?.kcal!=null?`<b data-subtotal="${totals.kcal}">${number(totals.kcal)} kcal</b>`:'<span class="mbEmpty">Sem registro</span>';
    const add=allowAdd&&slot?`<button type="button" data-meal-add="${slot}" aria-label="Adicionar alimento em ${esc(label)}" ${disabled}><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h14M10 3v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>`:'';
    const fold=single&&totals?.kcal!=null;
    // A one-food meal already displays the same value in its heading.
    const sameAmount=!fold&&rows.length===1&&rows[0].items?.length===1&&totals?.kcal===rows[0].items[0].kcal;
    return `<section class="mbGroup" data-meal-block="${slot||'unknown'}" aria-label="${esc(label)}">
      ${fold?`<div class="mbSingle">
        <details data-disclosure="meal-subtotal-${esc(date)}-${slot||'other'}">
          <summary><span>${esc(label)}</span><small>Subtotal</small></summary>
          <div class="mbAmounts">${subtotal}${blockMacros(totals)}</div>
        </details>${add}</div>`:
        `<div class="mbHeader"><h3>${esc(label)}</h3>${subtotal}${add}</div>${blockMacros(totals)}`}
      ${[...rows].sort((a,b)=>String(b.recorded).localeCompare(String(a.recorded))).map(row=>line(row,sameAmount)).join('')}
    </section>`;
  };
  const moved=correction?.owner===state.session?.user?.id&&correction&&correction.origin!==correction.date;
  const canRestore=mealCorrectionDate()===date||moved&&correction.origin===date;
  const receipt=canRestore?`<div class="mealReceipt" role="status"><span>${correction.destination?'Movido para '+slots[correction.destination]+(moved?' · '+fmtDate(correction.date):''):moved?'Refeição movida para '+fmtDate(correction.date):correction.deleting?'Alimento excluído':'Alteração salva'}</span>
    <button type="button" data-meal-restore="${correction.restore.at(-1).entry_id}" ${disabled}>Desfazer</button></div>`:'';
  const undo=allowAdd&&rows.length&&!canRestore?`<button type="button" data-meal-undo="${esc(rows[0].id)}" data-date="${date}" ${disabled}>Desfazer${rows.length>1?' último':''}</button>`:'';
  const compact=shownAbove&&totals?.kcal!=null&&!model.mismatch&&model.aggregate.kcal!=null;
  const control=excludedNative.length?'':undo;
  return `<section class="nativeDiary mbDiary" data-journal-date="${esc(date)}" data-meal-diary${compact?' data-meal-kcal="'+totals.kcal+'"':''}>
    <div class="mealTop"><b>${allowAdd&&date===localDay()?'Refeições de hoje':'Refeições · '+fmtDate(date)}</b>${allowAdd&&!separateAction?mealActionButton(store):compact?control:''}</div>
    ${receipt}
    ${message&&messageOwner===state.session?.user?.id?`<p role="status">${esc(message)}</p>`:''}
    ${status==='error'?'<p>Diário indisponível. Atualize antes de registrar.</p>':''}
    ${compact?(totals.protein!=null||totals.carbs!=null||totals.fat!=null?blockMacros(totals):''):totals?`<div class="mealSum mfSum"><div><b data-meal-kcal="${totals.kcal??''}">${totals.kcal==null?'Total indisponível':number(totals.kcal)+' kcal'}${model.partial?' · parcial':''}</b>${control}</div>
      ${blockMacros(totals)}</div>`:''}
    ${choices}
    ${model.mismatch?'<p>Confira a diferença no histórico alimentar.</p>':''}
    ${model.unallocated?'<p>Sem divisão por refeição.</p>':''}
    ${day?.invalid?'<p>Confira o lançamento incompleto.</p>':''}
    ${blocks.map(group).join('')}
    ${excludedNative.length?`<details class="mbInactive"><summary>LTS · fora do total selecionado</summary>
      ${[...new Set(excludedNative.map(r=>r.slot))].map(slot=>'<b>'+esc(slots[slot]||'Sem categoria')+'</b>'+excludedNative.filter(r=>r.slot===slot).map(row=>line(row)).join('')).join('')}${undo}</details>`:''}
  </section>`;
}

async function save(owner,entry,refresh){
  if(!owner||state.session?.user?.id!==owner||writing)throw Error('unavailable');
  writing=true;message='';messageOwner=owner;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
    const {error}=await sb.from('health_meal_diary').upsert({...entry,user_id:owner},
      {onConflict:'user_id,entry_id',ignoreDuplicates:true}).abortSignal(controller.signal);
    if(error)throw error;
    if(state.session?.user?.id!==owner)return;
    if(entry.kind==='meal'||entry.kind==='undo')correction=null;
    const viewed=state.route==='hoje'&&state.ui.diaryDay||localDay();
    if(entry.kind==='meal'&&entry.entry_date!==viewed)message='Refeição salva em '+fmtDate(entry.entry_date)+'.';
    if(entry.kind==='meal'&&entry.entry_date===localDay()){
      // The optional invitation must never change a confirmed save into a retry.
      try{document.dispatchEvent(new CustomEvent('lts-water-invite',{detail:'meal'}));}catch{}
    }
    // A failed reread must never turn a persisted meal into another write.
    void refresh(entry).catch(()=>{message='Registro salvo. Atualize para conferir o total.';});
  }finally{writing=false;clearTimeout(timer);}
}

function editStore(owner,date){
  const archive={data:state.data,status:state.domainStatus};
  if(state.route==='nutricao'||state.domainStatus.mealEntries==='ready'&&
    (!state.week||state.week.owner!==owner||state.week.status.mealEntries!=='ready'||
      date&&state.data.mealEntries?.some(row=>row.entry_date===date)))return archive;
  if(state.week?.owner===owner)return state.week;
  return {data:{mealEntries:[]},status:{}};
}
// A move changes only the routing of the original record. Its expected
// allocation is also the compare-and-set guard for two simultaneous edits.
export async function persistMove(client,owner,op,signal){
  const matches=record=>record?.entry_id===op.entry_id&&record.entry_date===op.entry_date&&
    record.kind==='meal'&&(record.meal_slot??null)===op.after.meal_slot&&
    JSON.stringify(record.item_slots??null)===JSON.stringify(op.after.item_slots);
  const table=()=>client.from('health_meal_diary');
  const {meal_slot,item_slots}=op.after;
  const scope=query=>query.eq('user_id',owner).eq('entry_id',op.entry_id);
  let request=scope(table().update({meal_slot,item_slots})).eq('entry_date',op.entry_date).eq('kind','meal');
  for(const key of ['meal_slot','item_slots']){
    const value=op.before[key];
    request=value===null?request.is(key,null):request.eq(key,key==='item_slots'?JSON.stringify(value):value);
  }
  let result;
  try{result=await request.select(mealFields).abortSignal(signal);}
  catch(error){result={error};}
  if(!result.error&&result.data?.length===1&&matches(result.data[0]))return;
  // A lost response is not permission to send another update. Check the
  // original ID. Never fall back to a reversal or a replacement insert.
  const read=await scope(table().select(mealFields)).abortSignal(signal);
  if(read.error)throw read.error;
  if(read.data?.length===1&&matches(read.data[0]))return;
  throw result.error||Error('changed');
}

async function persistRevision(owner,changes,signal){
  if(changes.length===1&&changes[0].kind==='move')return persistMove(sb,owner,changes[0],signal);
  const payload=changes.map(event=>({...event,user_id:owner}));
  // A reversal and replacement must either both commit or both fail.
  const {error}=await sb.from('health_meal_diary').insert(payload).abortSignal(signal);
  if(!error)return;
  if(error.code!=='23505'||state.session?.user?.id!==owner)throw error;
  const ids=changes.map(e=>e.entry_id);
  const {data,error:readError}=await sb.from('health_meal_diary').select('entry_id')
    .eq('user_id',owner).in('entry_id',ids).abortSignal(signal);
  if(readError||!ids.every(id=>data?.some(r=>r.entry_id===id)))throw error;
}

async function saveRevision(owner,changes,receipt,refresh,redraw){
  if(!owner||state.session?.user?.id!==owner||writing)throw Error('unavailable');
  writing=true;messageOwner=owner;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
    await persistRevision(owner,changes,controller.signal);
    if(state.session?.user?.id!==owner)return;
    correction=receipt;
    void refresh(changes).catch(()=>{message='Alteração salva. Atualize para conferir o total.';});
  }finally{writing=false;clearTimeout(timer);}
  requestAnimationFrame(()=>{
    if(state.session?.user?.id!==owner)return;
    redraw();
    if(receipt)document.querySelector('[data-meal-restore]')?.closest('.mealReceipt')?.scrollIntoView({block:'nearest',behavior:'instant'});
  });
}

export async function mealAction(button,refresh,redraw){
  const owner=state.session?.user?.id;
  if(!owner||writing||button.disabled||modal?.dialog?.isConnected)return;
  message='';
  if(button.dataset.mealRestore){
    if(correction?.owner!==owner||correction.restore.at(-1).entry_id!==button.dataset.mealRestore)return;
    button.disabled=true;
    try{await saveRevision(owner,correction.restore,null,refresh,redraw);}
    catch(error){
      if(state.session?.user?.id!==owner)return;
      if(error?.code==='23505'||error?.message==='changed'){correction=null;message='O registro mudou. Atualize o diário.';}
      else message='Não foi possível desfazer. Tente novamente.';
      redraw();
    }
    return;
  }
  if(button.dataset.mealEdit){
    const id=button.dataset.mealEdit,date=button.dataset.date,index=Number(button.dataset.item);
    const store=()=>editStore(owner,date),history=store().data.mealEntries||[];
    const entry=history.find(r=>r.entry_date===date&&r.entry_id===id&&r.kind==='meal');
    if(!entry?.items?.[index]||!mealDays(history).get(date)?.rows.has(id))return;
    const cache=suggestions(owner);
    let current,indexData;
    const lookup=()=>{
      if(current!==cache.data){current=cache.data;indexData=foodIndex(owner,history,current,date);}
      return indexData;
    };
    modal=openFoodEdit({entry,index,store,lookup,library:myFoods(owner),onCreate:()=>{current=null;redraw();},commit:({changes,restore,deleting,destination})=>
      saveRevision(owner,changes,{owner,origin:date,date:changes.at(-1).entry_date,restore,deleting,destination},refresh,redraw)});
    return;
  }
  const quickPhoto=button.hasAttribute('data-snap-meal'),quickCode=button.hasAttribute('data-scan-meal');
  if(quickCode||quickPhoto||button.hasAttribute('data-meal-open')||button.hasAttribute('data-meal-add')){
    const date=button.dataset.date||button.closest('[data-journal-date]')?.dataset.journalDate||
      (state.route==='hoje'&&state.ui.diaryDay)||localDay();
    const history=editStore(owner,date).data.mealEntries||[];
    const cache=suggestions(owner);
    const explicitlyChosen=state.route==='nutricao'&&mealTarget?.owner===owner&&mealTarget.date===date?mealTarget.slot:null;
    const initialImage=button.mealImage;
    const inline=(quickPhoto||quickCode||initialImage)&&button.closest('.ltsNutritionProduct');
    const initialSlot=button.dataset.mealAdd||explicitlyChosen||(inline&&inline.querySelector('[data-fast-slot]')?.value)||null;
    const initialQuery=inline?inline.querySelector('[data-fast-search]')?.value:'';
    modal=openMealPilot({library:myFoods(owner),onCreate:button.refreshFoods||redraw,quickPhoto,quickCode,initialQuery,initialImage,initialSlot,initialDate:date,
      indexForDay:day=>foodIndex(owner,history,cache.data,day),
      history:liveMeals(history).filter(m=>m.entry_date<=date&&!m.items[0]?.mealMacrosOnly),initial:button.mealPick,capture:!button.mealPick&&button.hasAttribute('data-meal-capture'),fastIndex:foodIndex(owner,history,cache.data,date),
      loadedIndex:cache.ready.then(payload=>state.session?.user?.id===owner?foodIndex(owner,history,payload,date):null),vision:mealVision(sb,owner,()=>state.session?.user?.id),onConfirm:async draft=>{
      const reviewed=mealDraft(draft.items,{photoUsed:draft.photoUsed});
      reviewed.items[0].mealRecordedAt=draft.recordedAt;
      await save(owner,{entry_id:draft.entry_id,entry_date:draft.entry_date,kind:'meal',meal_slot:draft.slot,shortcut_name:draft.shortcut||null,items:reviewed.items,photo_used:reviewed.photoUsed},refresh);
      if(state.session?.user?.id===owner){mealTarget=null;requestAnimationFrame(redraw);}
    }});
  }else if(button.dataset.mealUndo){
    const date=button.dataset.date,id=button.dataset.mealUndo;
    const entries=editStore(owner,date).data.mealEntries;
    if(date>localDay()||!mealDays(entries).get(date)?.meals.some(m=>m.id===id))return;
    try{
      const done=save(owner,{entry_id:crypto.randomUUID(),entry_date:date,kind:'undo',reverses:id,items:[],photo_used:false},refresh);
      redraw();await done;
    }catch{message='Não foi possível desfazer. Atualize para conferir.';}
    finally{if(state.session?.user?.id===owner)redraw();}
  }else if(['use_native','use_imported'].includes(button.dataset.mealChoice)){
    try{
      const done=save(owner,{entry_id:crypto.randomUUID(),entry_date:button.dataset.date,kind:button.dataset.mealChoice},refresh);
      redraw();await done;
    }catch{message='Não foi possível trocar a fonte. Tente novamente.';}
    finally{if(state.session?.user?.id===owner)redraw();}
  }
}
