import {brFoods} from './br-foods.js';
import {asDrink,beverageFoods,isMl} from './food-portions.js';
import {catalogGroup,historyGroup,customGroup,matchingItem,searchable,equivalentKey,drinkKey,matchFoods} from './food-matches.js';
import {portionKey} from './meal-photo-review.js';
import {foodKey,portionHistory} from './meal-portions.js';
import {mealDraft,validateItem,mealRecordedAt,slotGroups,mealSlots} from './meal-model.js';

export const slots=mealSlots;
const clock=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hourCycle:'h23',hour:'2-digit'});
export function localSlot(now=new Date()){
 const h=Number(clock.format(now));
 return h<5?'snack':h<11?'breakfast':h<15?'lunch':h<19?'snack':'dinner';
}
export const n=v=>Number(v).toLocaleString('pt-BR',{maximumFractionDigits:2});
export const amountText=i=>i.unitCount?n(i.unitCount)+' '+(i.unitLabel||'un.')+(i.grams?' · '+n(i.grams)+' g':''):n(i.grams)+' g';
export const macroText=i=>n(Math.round(i.kcal))+' kcal · '+n(Math.round(i.protein))+' g prot.';
const dayBefore=today=>new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
const normalize=i=>validateItem({...i,unitOnly:!i.grams&&i.unitCount>0});
const validDay=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const confirmed=r=>r?.entry_id&&validDay(r.entry_date)&&!r.pending&&!r.draft&&!r.voided&&r.confirmed!==false;
function checkedMeal(input){
 const {items,totals}=mealDraft(input);
 return {items,kcal:Math.round(totals.kcal)};
}
export function liveMeals(history=[]){
 const events=history.filter(confirmed);
 const reversed=new Set(events.filter(r=>r.kind==='undo'&&r.reverses&&r.reverses!==r.entry_id).map(r=>r.entry_date+'/'+r.reverses));
 const rows=new Map();
 for(const r of events){
  if(r.kind!=='meal'||reversed.has(r.entry_date+'/'+r.entry_id))continue;
  try{
   const meal={...r,created_at:mealRecordedAt(r),...checkedMeal(r.items)};
   const groups=slotGroups(r);
   rows.set(r.entry_id,groups.length===1?[{...meal,meal_slot:groups[0].slot}]:groups.map(({slot,indices})=>{
    const items=indices.map(i=>meal.items[i]);
    return {...meal,items,meal_slot:slot,shortcut_name:null,kcal:Math.round(items.reduce((s,i)=>s+i.kcal,0))};
   }));
  }catch{}
 }
 return [...rows.values()].flat().sort((a,b)=>b.entry_date.localeCompare(a.entry_date)||String(b.created_at).localeCompare(String(a.created_at)));
}
const dataFor=item=>matchingItem(item,historyGroup);
const base=[...brFoods.map(i=>asDrink(i)||i),...beverageFoods].map(i=>matchingItem(i,catalogGroup));
const catalogRecords=base.map(i=>searchable(i,shortcutFood));
const identity=i=>(i.key||foodKey(i.food))+'|'+(i.grams?'g':'unit:'+foodKey(i.unitLabel));
const byFrequent=(a,b)=>b.count-a.count||(b.last||'').localeCompare(a.last||'');
const comboKey=m=>JSON.stringify([m.slot,m.items.map(i=>JSON.stringify([
 foodKey(i.food),i.grams,i.unitCount,foodKey(i.unitLabel),i.kcal,i.protein,i.carbs,i.fat,i.fiber
])).sort()]);
// An alias changes which shortcut is shown, never the item's stored name,
// preparation, nutrition or quantity. Exact codes and units remain searchable.
export function shortcutFood(food){
 const key=portionKey(food);
 const plainRice=key.replace(/ (?:sem sal|sem oleo|sem gordura|[0-9]+ ?g)$/,'');
 if(/^arroz(?: (?:branco|cozido|tipo [12]|polido|agulhinha))+$/.test(plainRice))return 'arroz branco';
 return key;
}
function displayItem(item){
 const key=shortcutFood(item.food);
 if(key==='arroz branco')return 'Arroz branco';
 if(key==='feijao carioca')return 'Feijão carioca';
 if(/^(ovos?)( de galinha)?( cozidos?)?$/.test(key))return 'Ovos';
 if(/^whey( |$)/.test(key))return 'Whey';
 return item.food;
}
export function mealContents(meal){
 const names=[...new Set(meal.items.map(displayItem))];
 if(names.length===1)return names[0];
 return names.slice(0,2).map(v=>v.split(' ')[0]).join(' + ')+(names.length>2?' +'+(names.length-2):'');
}

export function suggestedSlot(meals,now=new Date()){
 const byTime=localSlot(now);
 const has=s=>meals.some(m=>m.slot===s);
 if(has('dinner'))return 'snack';
 if(byTime==='dinner')return 'dinner';
 const lunch=meals.find(m=>m.slot==='lunch');
 // A late lunch is often recorded in several photos. Keep lunch available
 // as the initial suggestion until 17:00 if missing or recently started.
 const hour=Number(clock.format(now));
 if(hour>=15&&hour<17&&(!lunch||meals.some(m=>{
   const elapsed=now-Date.parse(m.at);
   return m.slot==='lunch'&&elapsed>=0&&elapsed<=45*60000;
 })))return 'lunch';
 if(lunch){
  // A morning snack does not close the afternoon snack slot.
  const laterSnack=meals.some(m=>m.slot==='snack'&&(!m.at||!lunch.at||Date.parse(m.at)>=Date.parse(lunch.at)));
  return laterSnack?'dinner':'snack';
 }
 if(byTime==='breakfast'&&has('breakfast'))return has('snack')?'lunch':'snack';
 if(byTime==='snack'&&has('snack')&&has('breakfast'))return 'dinner';
 return byTime;
}

// A meal can be entered in several steps. Group only by the recorded day
// and slot, without reassigning a food by its name or time. Keep favorites
// independent and the last single entry available in the secondary picker.
function groupedMeals(meals){
 const groups=new Map();
 for(const m of meals){
  const key=m.slot?m.date+'/'+m.slot:m;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(m);
 }
 const result=[];
 for(const parts of groups.values()){
  if(parts.length===1){result.push(parts[0]);continue;}
  const items=parts.reverse().flatMap(m=>m.items);
  // Never offer a truncated repeat beyond the editor's hard limit.
  if(items.length<=40)result.push({...parts.at(-1),shortcut:null,...checkedMeal(items)});
 }
 return result;
}

export function quickIndex(history=[],payload={},today,now=new Date()){
 // Foods with only a shared protein total have no individual macro profile to copy.
 const yday=dayBefore(today),rows=liveMeals(history).filter(r=>r.entry_date<=today&&!r.items[0]?.mealMacrosOnly);
 const choices=new Map(),daysWithMeals=new Set(rows.map(r=>r.entry_date));
 for(const e of history){
  if(!confirmed(e)||!daysWithMeals.has(e.entry_date)||!['use_native','use_imported'].includes(e.kind))continue;
  const prior=choices.get(e.entry_date);
  if(!prior||e.created_at>prior.created_at||e.created_at===prior.created_at&&e.entry_id>prior.entry_id)choices.set(e.entry_date,e);
 }
 const native=rows.filter(r=>choices.get(r.entry_date)?.kind!=='use_imported').map(row=>({
  date:row.entry_date,slot:Object.hasOwn(slots,row.meal_slot)?row.meal_slot:null,at:row.created_at,
  shortcut:row.shortcut_name,items:row.items,kcal:row.kcal,source:'LTS'
 }));
 const localSlots=new Set(native.filter(m=>m.slot).map(m=>m.date+'/'+m.slot));
 const imported=new Map();
 for(const meal of payload?.combos||[]){
  if(!Object.hasOwn(slots,meal?.slot)||!validDay(meal.date)||meal.date>today)continue;
  if(localSlots.has(meal.date+'/'+meal.slot)||choices.get(meal.date)?.kind==='use_native')continue;
  try{
   const m={slot:meal.slot,date:meal.date,source:'MFP',...checkedMeal(meal.items.map(normalize))};
   imported.set(m.date+'/'+comboKey(m),m);
  }catch{}
 }
 const records=[...native,...imported.values()].sort((a,b)=>b.date.localeCompare(a.date));
 const next=suggestedSlot(records.filter(m=>m.date===today),now);
 const all=groupedMeals(records);
 const combos=[],used=new Set(),labels=new Set();
 function combo(m,title){
  if(!m||used.has(comboKey(m))||labels.has(foodKey(title)))return;
  used.add(comboKey(m));labels.add(foodKey(title));
  combos.push({...m,title});
 }
 native.filter(m=>m.shortcut).forEach(m=>combo(m,m.shortcut));
 const newest=records[0],yesterday=all.filter(m=>m.date===yday);
 if(all[0]?.date===today&&!combos.concat(yesterday).some(m=>m.slot===all[0].slot))combo(all[0],'Repetir último');
 for(const slot of new Set([next,'breakfast','lunch','snack','dinner'])){
  const m=all.find(m=>m.slot===slot&&m.date<today);
  if(m)combo(m,m.date===yday?(slot==='breakfast'?'Café':slots[slot])+' de ontem':slots[slot]);
 }
 if(!combos.length&&all[0])combo(all[0],'Repetir último');
 const foods=new Map();
 for(const item of payload?.foods||[]){
  try{
   const last=validDay(item.last)?item.last:null;
   if(last>today)continue;
   const count=Number(item.count);
   const f=dataFor({...normalize(item),count:Number.isSafeInteger(count)&&count>0?count:1,last,aliases:Array.isArray(item.aliases)?item.aliases:[],source:'MFP'});
   const old=foods.get(identity(f));
   if(!old||byFrequent(f,old)<0)foods.set(identity(f),f);
  }catch{}
 }
 // No conversion is implied between grams, slices or other units. Keep the
 // latest portion in each named unit and count each meal only once.
 const locals=portionHistory(rows),dates=new Map(),units=new Map();
 for(const r of rows){
  const seen=new Set();
  for(const i of r.items){
   const k=identity(i);
   if(!dates.has(k))dates.set(k,r.entry_date);
   if(!i.unitOnly||seen.has(k))continue;
   seen.add(k);
   if(!units.has(k))units.set(k,{...i,count:0});
   units.get(k).count++;
  }
 }
 for(const item of [...locals,...units.values()]){
  const f=dataFor({...item,source:'LTS',last:dates.get(identity(item))});
  const old=foods.get(identity(f));
  if(old?.last>f.last)f.last=old.last;
  foods.set(identity(f),{...f,count:f.count+(old?.count||0),keywords:f.keywords+' '+(old?.keywords||'')});
 }
 // Build presentation rows independently of the original diary. A historical
 // drink must carry a known volume. A gram weight alone is not a volume.
 const known=new Map(),barcodes=new Map(),undimensioned=[];
 for(const original of foods.values()){
  const drink=asDrink(original);
  if(original.barcode)barcodes.set(original.barcode,drink||original);
  if(!drink){undimensioned.push(original);continue;}
  const f=drink===original?original:{...dataFor(drink),keywords:original.keywords};
  const id=isMl(f)?equivalentKey(f,shortcutFood):identity(f);
  const old=known.get(id);
  if(!old){known.set(id,f);continue;}
  const latest=(old.last||'')<(f.last||'')?f:old;
  known.set(id,{...latest,keywords:old.keywords+' '+f.keywords,count:old.count+f.count});
 }
 const frequent=[...known.values()].sort(byFrequent);
 const byDate=frequent.filter(i=>i.last).sort((a,b)=>b.last.localeCompare(a.last)||byFrequent(a,b));
 const recent=byDate.slice(0,6);
 const personal=[];
 if(Array.isArray(payload?.customFoods))for(const item of payload.customFoods){
  try{
   const checked=normalize(item);
   if(!checked.mealMacrosOnly)personal.push(matchingItem({...checked,source:'Pessoal'},customGroup));
  }catch{}
 }
 // Preserve a lookup by brand or barcode when the only recorded serving
 // has no reliable volume. Don't mix gram records into a drink search.
 const legacy=undimensioned.filter(i=>!known.has('ml|'+drinkKey(i.key)));
 const recordsForSearch=[...personal,...frequent,...legacy].map(i=>searchable(i,shortcutFood)).concat(catalogRecords);
 function search(q,limit=16){
  const value=foodKey(q);
  if(!value)return frequent.length?frequent.slice(0,limit):base.slice(0,limit);
  if(barcodes.has(value))return [barcodes.get(value)].slice(0,limit);
  return matchFoods(recordsForSearch,value,limit);
 }
 const more=[];
 for(const m of [newest,...all]){
  if(!m||used.has(comboKey(m)))continue;
  used.add(comboKey(m));more.push(m);
 }
 return {combos,frequent,recent,search,newest,yesterday,more,next,today,yday};
}

const make=(tag,txt)=>{const e=document.createElement(tag);e.textContent=txt;return e;};
function button(key,callback){
 const b=document.createElement('button');b.type='button';b.setAttribute('data-'+key,'');
 b.addEventListener('click',()=>callback(b));return b;
}
export function populateQuick(root,index,onPick){
 const q=root.querySelector('input[type=search]'),list=root.querySelector('[data-food-list]');
 const shortcuts=root.querySelector('[data-combos]'),quick=root.querySelector('[data-quick-foods]');
 const comboButton=m=>{
   const b=button('quick-combo',el=>onPick({combo:m},el));
   const day=m.date===index.yday?'Ontem':m.date===index.today?'Hoje':m.date.slice(8)+'/'+m.date.slice(5,7);
   const slot=m.slot==='breakfast'?'Café':slots[m.slot];
   const when=m===index.newest?'Último registro':day;
   const caption=m.shortcut||(slot&&m.items.length>1?slot+' · '+day:when);
   b.append(make('b',mealContents(m)),make('small',caption));
   b.title=m.items.map(i=>i.food).join(', ')+' · '+n(m.kcal)+' kcal';
   b.setAttribute('aria-label',[m.shortcut,slot,day,b.title].filter(Boolean).join(' · '));
   return b;
 };
 // Show a single entry for equivalent suggestions. Distinct saved recipes
 // retain their own names, and alternate servings remain available on tap.
 const primary=[],alternatives=[],seen=new Set();
 const ordered=[...index.combos].sort((a,b)=>Number(b.slot===index.next)-Number(a.slot===index.next));
 for(const combo of ordered){
  const contents=JSON.stringify(combo.items.map(i=>shortcutFood(i.food)).sort());
  if(!combo.shortcut&&seen.has(contents))alternatives.push(combo);
  else{primary.push(combo);seen.add(contents);}
 }
 shortcuts.replaceChildren(...primary.map(comboButton));
 shortcuts.hidden=!primary.length;
 const used=new Set(),picks=[];
 const key=i=>shortcutFood(i.food);
 for(const combo of index.combos)if(combo.items.length===1)used.add(key(combo.items[0]));
 for(const chip of root.closest('dialog')?.querySelectorAll('[data-usual-key]')||[])used.add(chip.dataset.usualKey);
 const local=new Map();
 for(const i of index.frequent)if(i.source==='LTS'&&!local.has(key(i)))local.set(key(i),i);
 function chip(i,label){
   if(!i||used.has(key(i)))return;
   i=local.get(key(i))||i;
   used.add(key(i));
   const b=button('quick-food',el=>onPick({item:i},el));
   b.append(make('small',label),make('b',i.food));b.title=amountText(i)+' · '+macroText(i);picks.push(b);
 }
 chip(index.frequent.find(i=>!used.has(key(i))),'Frequente');
 chip(index.recent.find(i=>!used.has(key(i))),'Recente');
 for(const f of index.frequent){if(picks.length>=5)break;chip(f,'Frequente');}
 for(const f of index.recent.slice(0,4))chip(f,'Recente');
 if(!picks.length&&!index.frequent.length)for(const f of base.slice(0,5))chip(f,'TACO');
 quick.replaceChildren(...picks);quick.hidden=!picks.length;
 const picker=root.querySelector('[data-more-meals]');
 const extra=[...alternatives,...index.more];
 picker.hidden=!extra.length;
 // The archive can span years. Only build its controls on demand.
 const archive=picker.querySelector('div');
 archive.replaceChildren();
 picker.ontoggle=()=>{if(picker.open&&!archive.childElementCount)archive.append(...extra.map(comboButton));};
 if(picker.open)picker.ontoggle();
 const tools=root.querySelector('[data-find-actions]'),create=tools.querySelector('[data-food-manual]');
 create.onclick=()=>{if(q.value.trim())onPick({create:q.value.trim().slice(0,140)},create);};
 let cursor=-1;
 function show(){
   cursor=-1;list.replaceChildren();
   const typed=q.value.trim().length>0;
   root.toggleAttribute('data-querying',typed);
   tools.hidden=list.hidden=!typed;q.setAttribute('aria-expanded',String(typed));
   q.removeAttribute('aria-activedescendant');
   if(!typed)return;
   const hits=index.search(q.value);
   tools.querySelector('[role=status]').textContent=hits.length===0?'Sem resultados':hits.length===1?'1 resultado':hits.length+' resultados';
   let last;
   for(const [k,i] of hits.entries()){
     if(i.group&&i.group!==last){
      const heading=make('div',i.group);
      heading.dataset.foodGroup='';heading.setAttribute('role','presentation');
      list.append(heading);last=i.group;
     }
     const b=button('food-pick',el=>{q.value='';show();onPick({item:i},el);});
     b.setAttribute('role','option');b.id=list.id+'-'+k;
     const origin=i.source==='MFP'?'MyFitnessPal':i.source==='LTS'?'LTS Health':i.source;
     const title=make('b',i.food),size=make('small',amountText(i)+' · '+origin);
     const stats=make('span',macroText(i)),plus=make('i','+');
     plus.setAttribute('aria-hidden','true');b.append(title,size,stats,plus);
     list.append(b);
   }
   list.scrollTop=0;
 }
 q.oninput=show;q.onsearch=show;
 q.onkeydown=e=>{
   if(!['ArrowUp','ArrowDown','Enter','Escape'].includes(e.key)||e.isComposing||list.hidden)return;
   e.preventDefault();e.stopPropagation();
   if(e.key==='Escape'){q.value='';show();return;}
   const rows=[...list.querySelectorAll('button[data-food-pick]')];
   if(!rows.length){if(e.key==='Enter')create.click();return;}
   if(e.key==='Enter'){rows[Math.max(0,cursor)]?.click();return;}
   cursor=(cursor+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
   rows.forEach((b,i)=>b.setAttribute('aria-selected',String(cursor===i)));
   q.setAttribute('aria-activedescendant',rows[cursor].id);rows[cursor].scrollIntoView({block:'nearest'});
 };
 show();
}
// Keep capture controls outside both the results and the scrolling shortcuts.
// The inline search opens the editor. An open draft handles its own actions.
function searchTools(inDialog){
 const camera='<path d="M3 8a2 2 0 0 1 2-2h2l2-3h6l2 3h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="4"/>';
 const image='<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m4 17 4-4 3 3 4-5 6 6"/>';
 const code='<path d="M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M6 8v8m3-8v8m4-8v8m2-8v8m3-8v8"/>';
 const button=(attr,label,icon)=>`<button type="button" ${attr} ${inDialog?'':'disabled'}>
   <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${label}</button>`;
 return `<div class="mfCapture" role="group" aria-label="Adicionar alimento">
   ${button(inDialog?'data-camera-toggle':'data-snap-meal','Foto',camera)}
   ${button('data-image-toggle','Imagem',image)}
   ${button(inDialog?'data-code-toggle':'data-scan-meal','Código de barras',code)}
   ${inDialog?'':'<input hidden type="file" accept="image/*" data-food-image>'}
 </div>`;
}
export function quickMarkup(inDialog=false){
 const list=inDialog?'mealMatches':'nutritionMatches';
 return `<div class="mealFast">
   ${inDialog?'':'<small data-next-meal hidden></small>'}
   <div class="mfField">
    ${inDialog?'':'<select data-fast-slot aria-label="Adicionar em">'+Object.entries(slots).map(([k,label])=>'<option value="'+k+'" '+(k===localSlot()?'selected':'')+'>'+label+'</option>').join('')+'</select>'}
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
    <input type="search" ${inDialog?'data-food-query':'data-fast-search'} autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="none" enterkeyhint="search" aria-label="Buscar alimento" placeholder="${inDialog?'Buscar outro alimento':'Buscar alimento'}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${list}">
   </div>
   ${searchTools(inDialog)}
   <div data-find-actions hidden><span role="status" aria-live="polite"></span><button type="button" data-food-manual>Criar alimento rápido</button></div>
   <div id="${list}" data-food-list role="listbox" aria-label="Alimentos" hidden></div>
   <div class="mfStrip" data-combos></div>
   <div class="mfStrip" data-quick-foods></div>
   <details data-more-meals hidden><summary>Outras refeições</summary><div class="mfStrip"></div></details>
 </div>`;
}

// Both dialogs use identical, natively accessible day and local-time controls.
export const mealDateFields=`<div class="mealWhen">
 <label>Data da refeição<input aria-label="Data da refeição" type="date" required data-meal-date></label>
 <label>Hora (opcional)<input aria-label="Hora da refeição" type="time" data-meal-time></label>
</div>`;
