import {state,sb,esc,fmtNum,fmtDate} from './core.js';
import {localDay} from './week-model.js';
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
  if(draft)q.value=draft.text;
  function connect(payload){
    if(!root.isConnected||state.session?.user?.id!==owner)return;
    populateQuick(root,quickIndex(state.data.mealEntries,payload,localDay()),pick=>{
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
const clock=t=>t?new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date(t)):'';
let writing=false,modal=null,message='',messageOwner;
export function closeMeal(){collection=null;modal?.close();modal=null;message='';}
export function mealActionButton(store,label='+ Refeição'){
  const disabled=writing||store.status.mealEntries!=='ready'?'disabled':'';
  return `<button type="button" data-meal-open ${label==='Foto ou código'?'data-meal-capture':''} ${disabled}>${esc(label)}</button>`;
}
export function mealJournal(store,date=localDay(),points={},allowAdd=true,separateAction=false){
  const day=mealDays(store.data.mealEntries).get(date);
  const rows=day?.meals||[],total=day?.totals,status=store.status.mealEntries;
  const disabled=writing||status!=='ready'?'disabled':'';
  const hasImport=points.energy?.imported||points.protein?.imported||points.energy?.overlap||points.protein?.overlap;
  const imported=points.energy?.imported;
  const selected=points.energy?.value??(day?.choice==='use_imported'?null:total?.kcal);
  const merged=points.energy?.mealMerged;
  const choices=total&&merged?`<p>Vale o registro do LTS para a mesma refeição.${points.energy.mealSlots.length?' Do MyFitnessPal entram apenas '+esc(points.energy.mealSlots.join(', '))+'.':''}</p>`:total&&(hasImport||day.choice)&&points.energy?`
    <p>${day.choice==='use_imported'?'Total importado selecionado.':day.choice?'Total do Health selecionado.':'O total parcial usa só o Health.'} Escolha uma fonte para o dia. Os valores não se somam.</p>
    <div class="mealChoices"><button data-meal-choice="use_native" data-date="${date}" aria-pressed="${day.choice!=='use_imported'}" ${disabled}>Health · ${number(total.kcal)} kcal</button>
    <button data-meal-choice="use_imported" data-date="${date}" aria-pressed="${day.choice==='use_imported'}" ${imported?.value==null?'disabled':disabled}>Importado${imported?.value!=null?' · '+number(imported.value)+' kcal':' indisponível'}</button></div>`:'';
  return `<section class="nativeDiary" data-meal-diary>
    <div class="mealTop"><b>${allowAdd?'Refeições de hoje':'Refeições · '+fmtDate(date)}</b>${allowAdd&&!separateAction?mealActionButton(store):''}</div>
    ${message&&messageOwner===state.session?.user?.id?`<p role="status">${esc(message)}</p>`:''}
    ${status==='error'?'<p>Diário indisponível. Atualize antes de registrar.</p>':''}
    ${day?.invalid?'<p>Registro incompleto. Total parcial.</p>':''}
    ${total?`<div class="mealSum mfSum"><div><b data-meal-kcal="${selected??''}">${selected==null?'Total indisponível':number(selected)+(allowAdd?' kcal hoje':' kcal')}</b>
      ${allowAdd?`<button type="button" data-meal-undo="${esc(rows[0].id)}" data-date="${date}" ${disabled}>Desfazer${rows.length>1?' última':''}</button>`:''}</div>
      <small>${day.choice==='use_imported'?'Total importado':macros(points.energy?.mealTotals||total)}</small></div>`:''}
    ${choices}
    ${rows.map(row=>`<details data-meal-row data-disclosure="meal-${esc(row.id)}"><summary>${row.slot?slots[row.slot]+' · ':''}${esc(clock(row.created))} · ${esc(row.items.map(x=>x.food).join(', '))} · ${number(row.totals.kcal)} kcal</summary>
      ${row.items.map(x=>`<p><b>${esc(x.food)} · ${esc(amountText(x))} · ${number(x.kcal)} kcal</b><small>${macros(x)}</small><small>${[x.uncertainty.portion?'Porção estimada':'',x.uncertainty.oil?'Óleo a conferir':'',x.uncertainty.sauce?'Molho a conferir':''].filter(Boolean).join(' · ')}</small></p>`).join('')}
      <small>Estimativa confirmada${row.photoUsed?' com foto':''}</small></details>`).join('')}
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
    // Only reflect a server-confirmed event. A retry has the same immutable id.
    for(const store of [state,state.week?.owner===owner?state.week:null]){
      const rows=store?.data?.mealEntries;
      if(Array.isArray(rows)&&!rows.some(r=>r.entry_id===entry.entry_id))
        store.data.mealEntries=[{...entry,created_at:new Date().toISOString()},...rows];
    }
    if(state.route!=='nutricao')delete state.domainStatus.mealEntries;
    // A failed reread must never turn a persisted meal into another write.
    void refresh().catch(()=>{message='Registro salvo. Atualize para conferir o total.';});
  }finally{writing=false;clearTimeout(timer);}
}

export async function mealAction(button,refresh,redraw){
  const owner=state.session?.user?.id;
  if(!owner||writing||button.disabled||modal?.dialog?.isConnected)return;
  message='';
  if(button.hasAttribute('data-meal-open')){
    const date=localDay();
    const history=state.route==='nutricao'?state.data.mealEntries:
      state.week?.owner===owner?state.week.data.mealEntries:[];
    const cache=suggestions(owner);
    modal=openMealPilot({history:liveMeals(history||[]),initial:button.mealPick,capture:!button.mealPick&&button.hasAttribute('data-meal-capture'),fastIndex:quickIndex(history,cache.data,date),
      loadedIndex:cache.ready.then(payload=>state.session?.user?.id===owner?quickIndex(history,payload,date):null),vision:mealVision(sb,owner,()=>state.session?.user?.id),onConfirm:async draft=>{
      const reviewed=mealDraft(draft.items,{photoUsed:draft.photoUsed});
      await save(owner,{entry_id:draft.entry_id,entry_date:date,kind:'meal',meal_slot:draft.slot,shortcut_name:draft.shortcut||null,items:reviewed.items,photo_used:reviewed.photoUsed},refresh);
      if(state.session?.user?.id===owner)requestAnimationFrame(redraw);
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
