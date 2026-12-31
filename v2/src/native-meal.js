import {state,sb,esc,fmtNum,fmtDate} from './core.js';
import {localDay} from './week-model.js';
import {mealBlocks} from './meal-blocks-model.js';
import {mealDays} from './native-meal-model.js';
import {mealVision} from '../meal-pilot/meal-api.js';
import {mealDraft} from '../meal-pilot/meal-model.js';
import {openMealPilot} from '../meal-pilot/meal-ui.js';

import {quickIndex,liveMeals,populateQuick,amountText,slots} from '../meal-pilot/meal-fast.js';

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
  if(target){
    if(mealTarget?.owner===owner&&mealTarget.date===localDay())target.value=mealTarget.slot;
    target.onchange=()=>{if(hint)hint.hidden=true;mealTarget={owner,date:localDay(),slot:target.value};};
  }
  if(draft)q.value=draft.text;
  function connect(payload){
    if(!root.isConnected||state.session?.user?.id!==owner)return;
    const index=quickIndex(state.data.mealEntries,payload,localDay());
    if(target&&!(mealTarget?.owner===owner&&mealTarget.date===localDay())){
      target.value=index.next;
      if(hint){
        hint.textContent='Sugestão agora · '+(index.next==='snack'?'Lanche':slots[index.next]);
        hint.hidden=false;
      }
    }
    populateQuick(root,index,pick=>{
      if(!open.isConnected||state.session?.user?.id!==owner||open.disabled)return;
      open.mealPick=pick;
      try{open.click();}finally{delete open.mealPick;}
    });
  }
  const first=cache.data;
  connect(first);
  if(draft?.focus){q.focus({preventScroll:true});q.setSelectionRange(draft.pos,draft.pos);}
  cache.ready.then(payload=>{if(first!==payload)connect(payload);});
}

const number=value=>fmtNum(value,0,0);
const macros=t=>number(t.protein)+' g de proteína · '+number(t.carbs)+' g de carboidratos · '+number(t.fat)+' g de gordura'+(Number.isFinite(t.fiber)?' · '+number(t.fiber)+' g de fibra':'');
export function blockMacros(t,compact=false){
  if(!t)return '';
  return '<div class="mbMacros">'+[['protein','Proteína'],['carbs','Carboidratos'],['fat','Gordura']].slice(compact?1:0).map(([key,label])=>
    '<span>'+label+' <strong>'+(Number.isFinite(t[key])?number(t[key])+' g':'—')+'</strong></span>').join('')+'</div>';
}
const clock=t=>t?new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date(t)):'';
let writing=false,modal=null,message='',messageOwner,mealTarget=null;
export function closeMeal(){collection=null;mealTarget=null;modal?.close();modal=null;message='';}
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
    <p>${day.choice?'Total selecionado':'Escolha qual registro usar hoje.'}</p>
    <div class="mealChoices"><button data-meal-choice="use_native" data-date="${date}" aria-pressed="${chosen==='use_native'}" ${disabled}>LTS${chosen==='use_native'?'':' · '+number(total.kcal)+' kcal'}</button>
    <button data-meal-choice="use_imported" data-date="${date}" aria-pressed="${chosen==='use_imported'}" ${imported?.value==null?'disabled':disabled}>Importado${imported?.value==null?' indisponível':chosen==='use_imported'?'':' · '+number(imported.value)+' kcal'}</button></div>`:'';
  const line=row=>row.imported
    ?row.slot?'':'<small data-meal-import>'+esc(row.label)+'</small>'
    :`<details data-meal-row data-disclosure="meal-${esc(row.id)}">
      <summary><span>${esc(row.items.map(x=>x.food).join(', '))}</span></summary>
      ${row.items.map(x=>`<p><b>${esc(x.food)} · ${esc(amountText(x))} · ${number(x.kcal)} kcal</b><small>${macros(x)}</small><small>${[x.uncertainty.portion?'Porção estimada':'',x.uncertainty.oil?'Óleo a conferir':'',x.uncertainty.sauce?'Molho a conferir':''].filter(Boolean).join(' · ')}</small></p>`).join('')}
      <small>${esc(clock(row.created))} · Confirmado${row.photoUsed?' com foto':''}</small></details>`;
  // A sole meal equals the full day. Its breakdown remains one tap away
  // while both the day total and every meal subtotal keep a stable identity.
  const single=blocks.filter(block=>block.totals).length===1;
  const group=({label,slot,rows,totals})=>{
    const subtotal=totals?.kcal!=null?`<b data-subtotal="${totals.kcal}">${number(totals.kcal)} kcal</b>`:'<span class="mbEmpty">—</span>';
    const add=allowAdd&&slot?`<button type="button" data-meal-add="${slot}" aria-label="Adicionar alimento em ${esc(label)}" ${disabled}><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h14M10 3v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>`:'';
    const fold=single&&totals?.kcal!=null;
    return `<section class="mbGroup" data-meal-block="${slot||'unknown'}" aria-label="${esc(label)}">
      ${fold?`<div class="mbSingle">
        <details data-disclosure="meal-subtotal-${esc(date)}-${slot||'other'}">
          <summary><span>${esc(label)}</span><small>Subtotal</small></summary>
          <div class="mbAmounts">${subtotal}${blockMacros(totals)}</div>
        </details>${add}</div>`:
        `<div class="mbHeader"><h3>${esc(label)}</h3>${subtotal}${add}</div>${blockMacros(totals)}`}
      ${rows.map(line).join('')}
    </section>`;
  };
  const undo=allowAdd&&rows.length?`<button type="button" data-meal-undo="${esc(rows[0].id)}" data-date="${date}" ${disabled}>Desfazer${rows.length>1?' último':''}</button>`:'';
  const compact=shownAbove&&totals?.kcal!=null&&!model.mismatch&&model.aggregate.kcal!=null;
  const control=excludedNative.length?'':undo;
  return `<section class="nativeDiary mbDiary" data-meal-diary${compact?' data-meal-kcal="'+totals.kcal+'"':''}>
    <div class="mealTop"><b>${allowAdd?'Refeições de hoje':'Refeições · '+fmtDate(date)}</b>${allowAdd&&!separateAction?mealActionButton(store):compact?control:''}</div>
    ${message&&messageOwner===state.session?.user?.id?`<p role="status">${esc(message)}</p>`:''}
    ${status==='error'?'<p>Diário indisponível. Atualize antes de registrar.</p>':''}
    ${compact?(totals.carbs!=null||totals.fat!=null?blockMacros(totals,true):''):totals?`<div class="mealSum mfSum"><div><b data-meal-kcal="${totals.kcal??''}">${totals.kcal==null?'Total indisponível':number(totals.kcal)+' kcal'}${model.partial?' · parcial':''}</b>${control}</div>
      ${blockMacros(totals)}</div>`:''}
    ${choices}
    ${model.mismatch?'<p>Confira a diferença no histórico alimentar.</p>':''}
    ${model.unallocated?'<p>Sem divisão por refeição.</p>':''}
    ${day?.invalid?'<p>Confira o lançamento incompleto.</p>':''}
    ${blocks.map(group).join('')}
    ${excludedNative.length?`<details class="mbInactive"><summary>LTS · fora do total selecionado</summary>
      ${[...new Set(excludedNative.map(r=>r.slot))].map(slot=>'<b>'+esc(slots[slot]||'Sem categoria')+'</b>'+excludedNative.filter(r=>r.slot===slot).map(line).join('')).join('')}${undo}</details>`:''}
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
    if(entry.kind==='meal'&&entry.entry_date===localDay()){
      // The optional invitation must never change a confirmed save into a retry.
      try{document.dispatchEvent(new CustomEvent('lts-water-invite',{detail:'meal'}));}catch{}
    }
    // A failed reread must never turn a persisted meal into another write.
    void refresh(entry).catch(()=>{message='Registro salvo. Atualize para conferir o total.';});
  }finally{writing=false;clearTimeout(timer);}
}

export async function mealAction(button,refresh,redraw){
  const owner=state.session?.user?.id;
  if(!owner||writing||button.disabled||modal?.dialog?.isConnected)return;
  message='';
  const quickPhoto=button.hasAttribute('data-snap-meal'),quickCode=button.hasAttribute('data-scan-meal');
  if(quickCode||quickPhoto||button.hasAttribute('data-meal-open')||button.hasAttribute('data-meal-add')){
    const date=localDay();
    const history=state.route==='nutricao'?state.data.mealEntries:
      state.week?.owner===owner?state.week.data.mealEntries:[];
    const cache=suggestions(owner);
    const explicitlyChosen=state.route==='nutricao'&&mealTarget?.owner===owner&&mealTarget.date===date?mealTarget.slot:null;
    const initialSlot=button.dataset.mealAdd||explicitlyChosen||null;
    modal=openMealPilot({quickPhoto,quickCode,initialSlot,history:liveMeals(history||[]),initial:button.mealPick,capture:!button.mealPick&&button.hasAttribute('data-meal-capture'),fastIndex:quickIndex(history,cache.data,date),
      loadedIndex:cache.ready.then(payload=>state.session?.user?.id===owner?quickIndex(history,payload,date):null),vision:mealVision(sb,owner,()=>state.session?.user?.id),onConfirm:async draft=>{
      const reviewed=mealDraft(draft.items,{photoUsed:draft.photoUsed});
      await save(owner,{entry_id:draft.entry_id,entry_date:date,kind:'meal',meal_slot:draft.slot,shortcut_name:draft.shortcut||null,items:reviewed.items,photo_used:reviewed.photoUsed},refresh);
      if(state.session?.user?.id===owner){mealTarget=null;requestAnimationFrame(redraw);}
    }});
  }else if(button.dataset.mealUndo){
    const date=button.dataset.date,id=button.dataset.mealUndo;
    const entries=state.route==='nutricao'?state.data.mealEntries:state.week?.owner===owner?state.week.data.mealEntries:[];
    if(date!==localDay()||!mealDays(entries).get(date)?.meals.some(m=>m.id===id))return;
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
