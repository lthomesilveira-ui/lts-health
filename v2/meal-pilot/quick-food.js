import {foodKey} from './meal-portions.js';
import {beverageKind} from './food-portions.js';
import {validateItem} from './meal-model.js';

// Personal food definitions live in a separate, account-scoped collection.
// Saving a definition must never create a journal entry or edit an import.
export function personalFoods(owner,active){
 const key='lts-health-foods-v1:'+owner;
 const checked=()=>{
  if(!owner||active()!==owner)throw Error('Entre novamente para guardar o alimento.');
  const list=JSON.parse(localStorage.getItem(key)||'[]');
  if(!Array.isArray(list))throw Error('Não foi possível carregar seus alimentos.');
  return list;
 };
 return {
  read(){
   try{return checked().flatMap(raw=>{try{return [validateItem(raw)];}catch{return [];}});}catch{return [];}
  },
  save(item){
   const record=validateItem(item);
   let list;
   try{list=checked();}catch{throw Error('Não foi possível carregar seus alimentos. Confira a sessão e o armazenamento disponível.');}
   if(record.barcode&&list.some(i=>typeof i?.barcode==='string'&&i.barcode.padStart(14,'0')===record.barcode.padStart(14,'0')))
    throw Error('Esse código já tem um alimento salvo. Confira a ficha existente.');
   if(list.some(i=>foodKey(i?.food)===foodKey(record.food)&&(i?.barcode||record.barcode)))
    throw Error('Já existe um alimento com esse nome. Diferencie a marca ou o sabor para manter as duas fichas.');
   try{
    const others=list.filter(i=>foodKey(i?.food)!==foodKey(record.food));
    localStorage.setItem(key,JSON.stringify([record,...others]));
   }catch{
    throw Error('Não foi possível salvar neste navegador. Confira a sessão e o armazenamento disponível.');
   }
   return record;
  }
 };
}

const numeric=value=>/^\d+(?:[.,]\d+)?$/.test(value.trim())?Number(value.trim().replace(',','.')):NaN;
export function createDefinition(values){
 const food=values.food?.trim();
 if(!foodKey(food)||food.length>140)throw Error('Informe um nome para o alimento.');
 const quantity=numeric(values.amount);
 if(!(quantity>0&&quantity<=10000)||!['ml','g'].includes(values.unit))throw Error('A porção deve ser maior que zero e de até 10.000 g ou ml.');
 const portion=values.unit==='g'?{grams:quantity}:{unitOnly:true,unitCount:quantity,unitLabel:'ml'};
 const macros=Object.fromEntries(['kcal','protein','carbs','fat'].map(k=>[k,numeric(values[k])]));
 return validateItem({food,...portion,...macros});
}

export function openQuickFood(parent,term,library,select,barcode=''){
 if(!parent.open||parent.quickCreator?.isConnected)return;
 const modal=document.createElement('dialog');
 parent.quickCreator=modal;
 modal.setAttribute('data-fast-create','');
 modal.setAttribute('aria-labelledby','fastCreateTitle');
 const number=(name,label,value='')=>'<label>'+label+'<input required name="'+name+'" value="'+value+'" maxlength="10" inputmode="decimal" placeholder="0"></label>';
 modal.innerHTML='<form autocomplete="off"><header><h2 id="fastCreateTitle">Criar alimento rápido</h2><button data-dismiss type="button" aria-label="Fechar">×</button></header>'+
 '<div class="fcBody"><label>Nome do alimento<input name="food" required maxlength="140"></label>'+
 '<div class="fcGrid">'+number('amount','Porção','100')+'<label>Unidade<select name="unit"><option value="g">Gramas (g)</option><option value="ml">Mililitros (ml)</option></select></label></div>'+
 '<p data-base></p><div class="fcGrid">'+number('kcal','Calorias (kcal)')+number('protein','Proteína (g)')+number('carbs','Carboidratos (g)')+number('fat','Gorduras (g)')+'</div>'+
 '<small>Fica em Meus alimentos neste navegador. A refeição só será registrada quando você confirmar.</small><p role="alert"></p></div>'+
 '<footer><button data-dismiss type="button">Cancelar</button><button type="submit">Salvar e selecionar</button></footer></form>';
 const form=modal.querySelector('form'),field=k=>form.elements.namedItem(k);
 if(barcode){
  modal.querySelector('h2').textContent='Criar pelo rótulo';
  modal.querySelector('small').textContent='O código '+barcode+' ficará vinculado a este alimento neste navegador. Confirme a refeição à parte.';
 }
 field('food').value=term.trim().slice(0,140);
 field('unit').value=beverageKind(term)?'ml':'g';
 const warning=modal.querySelector('p[role=alert]');
 const refresh=()=>{
  const qty=field('amount').value.trim(),unit=field('unit').value;
  modal.querySelector('[data-base]').textContent='Nutrientes em '+(numeric(qty)>0?qty+' '+unit:'uma porção');
  warning.textContent='';
 };
 refresh();form.oninput=refresh;
 const close=()=>{modal.close();modal.remove();parent.quickCreator=null;};
 for(const b of modal.querySelectorAll('[data-dismiss]'))b.onclick=close;
 modal.oncancel=e=>{e.preventDefault();close();};
 form.onsubmit=e=>{
  e.preventDefault();
  if(!modal.open||!parent.open)return;
  let item;
  try{item=library.save({...createDefinition(Object.fromEntries(new FormData(form))),...(barcode?{barcode}:{})});}
  catch(error){warning.textContent=error.message;return;}
  close();select({...item,source:'Meus alimentos',group:'Meus alimentos'});
 };
 document.body.append(modal);modal.showModal();
}
