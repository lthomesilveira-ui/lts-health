// Local editor for one item inside one immutable native meal. No writes here.
import {validateItem,mealDraft,nutrients,mealRecordedAt} from './meal-model.js';
import {amountText,slots,n} from './meal-fast.js';
import {mealBlocks} from '../src/meal-blocks-model.js';

const round=(v,k=10)=>Math.round((v+Number.EPSILON)*k)/k;
const positive=v=>Number.isFinite(v)&&v>0&&v<=10000;
const parse=v=>/^\d+(?:[.,]\d+)?$/.test(v.trim())?Number(v.trim().replace(',','.')):NaN;
const fmt=value=>value==null?'—':n(value);

// Daily kcal reconcile to tenths. Keep a more precise value only for
// rescaling, and only when it rounds to the actual recorded calories.
function editableItem(raw){
  const item=validateItem(raw);
  if(Number.isFinite(raw.preciseKcal)&&raw.preciseKcal>=0&&raw.preciseKcal<=20000&&
      raw.preciseKcal!==item.kcal&&round(raw.preciseKcal)===item.kcal)item.preciseKcal=raw.preciseKcal;
  return item;
}

// Always scale against the selected portion, never the previous rounded preview.
// A unit count only has a mass equivalent when both were actually recorded.
export function resizeFood(original,amount,byGrams=false){
  if(!positive(amount))return null;
  const source=editableItem(original);
  const field=byGrams||!source.unitCount?'grams':'unitCount';
  if(!positive(source[field]))return null;
  const ratio=amount/source[field],item={...source,[field]:amount};
  if(ratio===1)return source;
  if(field==='unitCount'&&source.grams)item.grams=round(source.grams*ratio,100);
  if(field==='grams'&&source.unitCount)item.unitCount=round(source.unitCount*ratio,1000);
  // Persist sufficient precision so shrinking and then expanding a portion
  // does not lose small quantities of nutrients or turn them into zero.
  for(const k of ['protein','carbs','fat','fiber'])if(source[k]!=null)item[k]=Number((source[k]*ratio).toPrecision(12));
  item.preciseKcal=Number(((source.preciseKcal??source.kcal)*ratio).toPrecision(12));
  item.kcal=round(item.preciseKcal);
  try{return editableItem(item);}catch{return null;}
}

// All rows use the same column set for PostgREST's single INSERT statement.
// The unique reverse_meal_once index rejects two concurrent edits of a row.
export function revisedMeal(entry,index,replacement){
  if(entry.kind!=='meal'||!Number.isInteger(index)||!entry.items?.[index])throw Error('item');
  const updated=entry.items.slice();
  if(replacement===null)updated.splice(index,1);
  else updated[index]=editableItem(replacement);
  if(updated.length)mealDraft(updated);
  const recordedAt=mealRecordedAt(entry);
  const stamped=items=>recordedAt?[{...items[0],mealRecordedAt:recordedAt},...items.slice(1)]:items;
  const original={
    entry_date:entry.entry_date,kind:'meal',meal_slot:entry.meal_slot??null,
    shortcut_name:entry.shortcut_name??null,items:stamped(entry.items),photo_used:!!entry.photo_used,reverses:null
  };
  const reverse=id=>({entry_id:crypto.randomUUID(),entry_date:entry.entry_date,kind:'undo',
    meal_slot:null,shortcut_name:null,items:[],photo_used:false,reverses:id});
  const changes=[reverse(entry.entry_id)],restore=[];
  if(updated.length){
    const next={...original,entry_id:crypto.randomUUID(),items:stamped(updated)};
    changes.push(next);
    restore.push(reverse(next.entry_id));
  }
  restore.push({...original,entry_id:crypto.randomUUID()});
  return {changes,restore};
}

export function projectedFood(store,entry,index,replacement){
  const date=entry.entry_date;
  const items=entry.items.slice();
  items[index]=replacement;
  const mealEntries=store.data.mealEntries.filter(r=>r.entry_date===date).map(r=>
    r.entry_id===entry.entry_id?{...r,items}:r);
  const model=mealBlocks({data:{...store.data,mealEntries},status:store.status},date);
  const block=model.blocks.find(b=>b.rows.some(r=>r.id===entry.entry_id));
  if(block)return {item:replacement,meal:block.totals,day:model.totals};
  // When the user explicitly chose MFP, native corrections do not modify
  // the selected imported daily total.
  const others=model.excludedNative.filter(m=>m.slot===(entry.meal_slot||null));
  const meal=others.length?Object.fromEntries(nutrients.map(k=>[k,round(others.reduce((sum,m)=>sum+m.totals[k],0))])):null;
  return {item:replacement,meal,day:model.totals,excluded:others.length>0};
}

export function openFoodEdit({entry,index,store,lookup,commit}){
  const original=editableItem(entry.items[index]);
  let basis=original,preview=null,locked=false,pending=null;
  const dialog=document.createElement('dialog');
  dialog.className='mealEdit';
  dialog.setAttribute('aria-labelledby','editFoodTitle');
  dialog.innerHTML=`
    <header><h2 id="editFoodTitle">Editar alimento</h2><button type="button" data-edit-close aria-label="Fechar">×</button></header>
    <div class="editContent">
      <div class="editName"><strong></strong><button type="button" data-edit-swap aria-expanded="false">Trocar</button></div>
      <div data-swap-panel hidden><input data-food-query type="search" autocomplete="off" placeholder="Buscar outro alimento" aria-label="Buscar outro alimento">
        <div data-edit-options></div>
      </div>
      <div class="editAmount">
        <label for="editQuantity"></label>
        <div class="editStepper">
          <button type="button" data-edit-minus aria-label="Diminuir quantidade">−</button>
          <input id="editQuantity" data-edit-amount inputmode="decimal" maxlength="12" autocomplete="off">
          <button type="button" data-edit-plus aria-label="Aumentar quantidade">+</button>
        </div>
        <label class="editMass">Peso em gramas<input data-edit-grams inputmode="decimal" maxlength="12" autocomplete="off"></label>
      </div>
      <div class="editNutrition" aria-live="polite">
        <div class="editTotals"><span>Alimento</span><strong data-edit-item-kcal></strong></div>
        <div class="editMacros"></div>
        <div class="editTotals"><span data-edit-slot></span><strong data-edit-meal-kcal></strong></div>
        <small data-edit-meal-macros></small>
        <div class="editTotals editDay"><span>Total do dia</span><strong data-edit-day-kcal></strong></div>
        <small data-edit-day-macros></small>
        <small data-edit-info></small>
      </div>
    </div>
    <footer><p role="alert"></p><div><button type="button" data-edit-delete>Excluir</button><button type="button" data-edit-save>Salvar</button></div></footer>`;
  const get=s=>dialog.querySelector(s);
  const amount=get('[data-edit-amount]'),grams=get('[data-edit-grams]'),mass=get('.editMass');
  const save=get('[data-edit-save]'),remove=get('[data-edit-delete]'),cancel=get('[data-edit-close]');
  const minus=get('[data-edit-minus]'),plus=get('[data-edit-plus]'),swap=get('[data-edit-swap]');
  const alert=get('[role=alert]'),hint=get('[data-edit-info]');
  const query=get('[data-food-query]'),panel=get('[data-swap-panel]'),choices=get('[data-edit-options]');
  const step=()=>!basis.unitCount||/^ml$/i.test(basis.unitLabel)?10:1;
  const present=v=>String(v).replace('.',',');
  const total=(scope,value)=>{
    const el=get('[data-edit-'+scope+'-kcal]');
    el.setAttribute('data-edit-'+scope+'-kcal',value??'');
    el.textContent=value==null?'—':fmt(value)+' kcal';
  };
  function project(byGrams=false){
    const v=parse(byGrams?grams.value:amount.value);
    preview=resizeFood(basis,v,byGrams);
    if(!mass.hidden){
      if(byGrams)amount.value=preview?present(preview.unitCount):'';
      else grams.value=preview?present(preview.grams):'';
    }
    minus.disabled=!preview||parse(amount.value)<=step();
    plus.disabled=!preview||parse(amount.value)+step()>10000;
    const updated=preview&&projectedFood(store(),entry,index,preview);
    total('item',preview?.kcal);
    total('meal',updated?.meal?.kcal);
    total('day',updated?.day?.kcal);
    for(const scope of ['meal','day']){
      const totals=updated?.[scope];
      get('[data-edit-'+scope+'-macros]').textContent=totals?
        [['Prot.','protein'],['Carb.','carbs'],['Gord.','fat']].map(([label,k])=>
          label+' '+(totals[k]==null?'—':fmt(totals[k])+' g')).join(' · '):'';
    }
    const macros=get('.editMacros');macros.replaceChildren();
    for(const [key,label] of [['protein','Proteína'],['carbs','Carboidratos'],['fat','Gordura']]){
      const col=document.createElement('span'),value=document.createElement('b');
      col.textContent=label;value.textContent=preview?fmt(preview[key])+' g':'—';col.append(value);macros.append(col);
    }
    get('[data-edit-slot]').textContent=slots[entry.meal_slot]||'Sem categoria';
    hint.textContent=updated?.excluded?'O dia usa o diário importado.':'';
    alert.textContent=preview?'':'Informe uma quantidade válida acima de zero.';
    save.disabled=!preview||JSON.stringify(preview)===JSON.stringify(original)||!panel.hidden;
  }
  function presentFood(item){
    basis=editableItem(item);
    get('.editName strong').textContent=basis.food;
    get('.editAmount label').textContent=!basis.unitCount?'Porção em gramas':
      /^ml$/i.test(basis.unitLabel)?'Volume em mL':'Quantidade · '+(basis.unitLabel||'unidades');
    mass.hidden=!(basis.unitCount&&basis.grams);
    amount.value=present(basis.unitCount||basis.grams);
    project();
  }
  function showResults(){
    choices.replaceChildren();
    for(const item of lookup().search(query.value,12)){
      const b=document.createElement('button'),small=document.createElement('small');
      b.type='button';b.dataset.foodPick='';
      b.textContent=item.food;
      small.textContent=amountText(item)+' · '+fmt(item.kcal)+' kcal · '+item.source;
      b.append(small);
      b.onclick=()=>{toggle(false);presentFood(item);get('.editContent').scrollTop=0;};
      choices.append(b);
    }
    if(!choices.childElementCount)choices.textContent='Nenhum alimento encontrado. Tente outro nome.';
  }
  function toggle(show){
    panel.hidden=!show;
    swap.textContent=show?'Cancelar troca':'Trocar';
    swap.setAttribute('aria-expanded',String(show));
    remove.disabled=show;
    if(show){query.value='';query.focus();showResults();}
    else choices.replaceChildren();
    project();
  }
  swap.onclick=()=>toggle(panel.hidden);query.oninput=showResults;
  query.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();choices.querySelector('button')?.click();}};
  amount.oninput=()=>project();
  grams.oninput=()=>project(true);
  for(const input of [amount,grams]){
    input.onfocus=()=>input.select();
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();input.blur();}};
  }
  for(const [b,sign] of [[minus,-1],[plus,1]]){
    b.onclick=()=>{amount.value=present(round(parse(amount.value)+sign*step(),1000));project();};
  }
  function close(){
    if(!dialog.isConnected)return;
    dialog.close();dialog.remove();
  }
  cancel.onclick=()=>{if(!locked)close();};
  dialog.oncancel=e=>{e.preventDefault();if(!locked){if(panel.hidden)close();else toggle(false);}};
  async function confirm(deleting){
    if(locked||(!deleting&&!preview)||!panel.hidden)return;
    pending??={...revisedMeal(entry,index,deleting?null:preview),deleting};
    locked=true;
    for(const field of dialog.querySelectorAll('button,input'))field.disabled=true;
    alert.textContent='Salvando…';
    try{
      await commit(pending);
      close();
    }catch(error){
      locked=false;cancel.disabled=false;
      const conflict=error?.code==='23505'||error?.message==='changed';
      if(conflict){alert.textContent='O registro já mudou. Feche e atualize o diário.';return;}
      alert.textContent='Não foi possível confirmar a alteração. Tente novamente.';
      const retry=deleting?remove:save;
      retry.disabled=false;retry.textContent='Tentar de novo';
    }
  }
  remove.onclick=()=>confirm(true);
  save.onclick=()=>confirm(false);
  presentFood(original);
  document.body.append(dialog);dialog.showModal();
  return {dialog,close};
}
