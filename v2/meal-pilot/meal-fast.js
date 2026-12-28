import {brFoods} from './br-foods.js';
import {foodKey,portionHistory} from './meal-portions.js';
import {mealDraft,validateItem} from './meal-model.js';

export const slots={breakfast:'Café da manhã',lunch:'Almoço',dinner:'Jantar',snack:'Lanches'};
export function localSlot(now=new Date()){
 const h=Number(new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hourCycle:'h23',hour:'2-digit'}).format(now));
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
  try{rows.set(r.entry_id,{...r,...checkedMeal(r.items)});}catch{}
 }
 return [...rows.values()].sort((a,b)=>b.entry_date.localeCompare(a.entry_date)||String(b.created_at).localeCompare(String(a.created_at)));
}
const dataFor=item=>({...item,key:foodKey(item.food),keywords:foodKey([item.food,...(item.aliases||[]),item.barcode].join(' '))});
const base=brFoods.map(dataFor);
const identity=i=>(i.key||foodKey(i.food))+'|'+(i.grams?'g':'unit:'+foodKey(i.unitLabel));
const byFrequent=(a,b)=>b.count-a.count||(b.last||'').localeCompare(a.last||'');
const comboKey=m=>JSON.stringify([m.slot,m.items.map(i=>JSON.stringify([
 foodKey(i.food),i.grams,i.unitCount,foodKey(i.unitLabel),i.kcal,i.protein,i.carbs,i.fat,i.fiber
])).sort()]);
export function quickIndex(history=[],payload={},today){
 const yday=dayBefore(today),rows=liveMeals(history).filter(r=>r.entry_date<=today);
 const native=rows.map(row=>({date:row.entry_date,slot:row.meal_slot,shortcut:row.shortcut_name,items:row.items,kcal:row.kcal,source:'LTS'}));
 const other=[];
 for(const meal of payload?.combos||[]){
  if(!Object.hasOwn(slots,meal?.slot)||!validDay(meal.date)||meal.date>today)continue;
  try{other.push({slot:meal.slot,date:meal.date,source:'MFP',...checkedMeal(meal.items.map(normalize))});}catch{}
 }
 // Never suggest the imported version as a second copy of a native meal.
 const localSlots=new Set(native.filter(m=>m.slot).map(m=>m.date+'/'+m.slot));
 const available=other.filter(m=>!localSlots.has(m.date+'/'+m.slot));
 const all=[...native,...available].sort((a,b)=>b.date.localeCompare(a.date));
 const combos=[],used=new Set(),labels=new Set();
 function combo(m,title){
  if(!m||used.has(comboKey(m))||labels.has(foodKey(title)))return;
  used.add(comboKey(m));labels.add(foodKey(title));
  combos.push({...m,title});
 }
 native.filter(m=>m.shortcut).forEach(m=>combo(m,m.shortcut));
 const newest=all[0];
 const mealName=m=>slots[m?.slot]||'Refeição';
 const yesterday=all.filter(m=>m.date===yday);
 for(const m of yesterday.filter(x=>x.slot==='breakfast'))combo(m,'Café de ontem');
 const coffee=all.find(m=>m.slot==='breakfast');
 if(!yesterday.some(m=>m.slot==='breakfast'))combo(coffee,'Café da manhã');
 if(newest)combo(newest,'Repetir último');
 for(const m of yesterday)combo(m,mealName(m)+' de ontem');
 for(const s of Object.keys(slots))combo(all.find(m=>m.slot===s),slots[s]);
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
 const frequent=[...foods.values()].sort(byFrequent);
 const byDate=frequent.filter(i=>i.last).sort((a,b)=>b.last.localeCompare(a.last)||byFrequent(a,b));
 const recent=byDate.slice(0,6);
 const candidates=[...frequent,...base];
 function search(q,limit=16){
  const value=foodKey(q);
  if(!value)return frequent.length?frequent.slice(0,limit):base.slice(0,limit);
  const terms=value.split(' ');
  const found=[];
  for(const f of candidates){
   if(!terms.every(k=>f.keywords.includes(k)))continue;
   const exact=f.key===value,atStart=f.key.startsWith(value)||f.barcode===value||f.aliases?.some(a=>foodKey(a)===value);
   const words=terms.every(k=>(' '+f.keywords).includes(' '+k));
   const score=(exact?120:atStart?65:words?40:0)+(f.source!=='TACO'?28:0);
   found.push({score,f});
  }
  const picked=new Set();
  return found.sort((a,b)=>b.score-a.score).filter(({f})=>{
   const k=identity(f);if(picked.has(k))return false;picked.add(k);return true;
  }).slice(0,limit).map(({f})=>f);
 }
 const more=available.filter(m=>!used.has(comboKey(m))&&!yesterday.includes(m)).sort((a,b)=>b.date.localeCompare(a.date));
 return {combos,frequent,recent,search,newest,yesterday,more};
}

const make=(tag,txt)=>{const e=document.createElement(tag);e.textContent=txt;return e;};
function button(key,callback){
 const b=document.createElement('button');b.type='button';b.setAttribute('data-'+key,'');
 b.addEventListener('click',()=>callback(b));return b;
}
export function populateQuick(root,index,onPick){
 const q=root.querySelector('input[type=search]'),list=root.querySelector('[data-food-list]');
 const shortcuts=root.querySelector('[data-combos]'),quick=root.querySelector('[data-quick-foods]');
 const comboButton=(m,label)=>{
   const b=button('quick-combo',el=>onPick({combo:m},el));
   b.append(make('b',label),make('small',m.items.length+(m.items.length===1?' item':' itens')));
   b.title=m.items.map(i=>i.food).join(', ')+' · '+m.kcal+' kcal';return b;
 };
 shortcuts.replaceChildren(...index.combos.map(c=>comboButton(c,c.title)));
 shortcuts.hidden=!index.combos.length;
 const used=new Set(),picks=[];
 function chip(i,label){
   if(!i||used.has(identity(i)))return;
   used.add(identity(i));
   const b=button('quick-food',el=>onPick({item:i},el));
   b.append(make('small',label),make('b',i.food));b.title=amountText(i)+' · '+macroText(i);picks.push(b);
 }
 chip(index.frequent[0],'Frequente');
 chip(index.recent.find(i=>!used.has(identity(i))),'Recente');
 for(const f of index.frequent.slice(1,5))chip(f,'Frequente');
 for(const f of index.recent.slice(0,4))chip(f,'Recente');
 if(!picks.length)for(const f of base.slice(0,5))chip(f,'TACO');
 quick.replaceChildren(...picks);
 const picker=root.querySelector('[data-more-meals]');
 picker.hidden=!index.newest;
 const extra=picker.querySelector('div');
 extra.replaceChildren();
 if(index.newest)extra.append(comboButton(index.newest,'Repetir último registro'));
 for(const m of index.yesterday)extra.append(comboButton(m,(m.shortcut||slots[m.slot]||'Refeição')+' de ontem'));
 for(const m of index.more||[]){
   const day=m.date.slice(8)+'/'+m.date.slice(5,7);
   extra.append(comboButton(m,slots[m.slot]+' · '+day));
 }
 let cursor=-1;
 function show(){
   cursor=-1;list.replaceChildren();
   const typed=q.value.trim().length>0;
   root.toggleAttribute('data-querying',typed);
   list.hidden=!typed;q.setAttribute('aria-expanded',String(typed));
   q.removeAttribute('aria-activedescendant');
   if(!typed)return;
   const hits=index.search(q.value);
   for(const [k,i] of hits.entries()){
     const b=button('food-pick',el=>{q.value='';show();onPick({item:i},el);});
     b.setAttribute('role','option');b.id=list.id+'-'+k;
     const title=make('b',i.food),size=make('small',amountText(i)+' · '+i.source);
     const stats=make('span',macroText(i)),plus=make('i','+');
     plus.setAttribute('aria-hidden','true');b.append(title,size,stats,plus);
     list.append(b);
   }
   if(!hits.length){
    const add=button('food-manual',el=>{const manual=q.value.trim().slice(0,140);q.value='';show();onPick({manual},el);});
    add.textContent='Cadastrar “'+q.value.slice(0,45)+'” à mão';list.append(add);
   }
   list.scrollTop=0;
 }
 q.oninput=show;q.onsearch=show;
 q.onkeydown=e=>{
   if(!['ArrowUp','ArrowDown','Enter','Escape'].includes(e.key)||e.isComposing||list.hidden)return;
   e.preventDefault();e.stopPropagation();
   if(e.key==='Escape'){q.value='';show();return;}
   const rows=[...list.children];
   if(e.key==='Enter'){rows[Math.max(0,cursor)]?.click();return;}
   cursor=(cursor+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
   rows.forEach((b,i)=>b.setAttribute('aria-selected',String(cursor===i)));
   q.setAttribute('aria-activedescendant',rows[cursor].id);rows[cursor].scrollIntoView({block:'nearest'});
 };
 show();
}
export function quickMarkup(inDialog=false){
 const list=inDialog?'mealMatches':'nutritionMatches';
 return `<div class="mealFast">
   <div class="mfField">
    ${inDialog?'':'<select data-fast-slot aria-label="Adicionar em">'+Object.entries(slots).map(([k,label])=>'<option value="'+k+'" '+(k===localSlot()?'selected':'')+'>'+label+'</option>').join('')+'</select>'}
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
    <input type="search" ${inDialog?'data-food-query':'data-fast-search'} autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="none" enterkeyhint="search" aria-label="Buscar alimento" placeholder="${inDialog?'Buscar outro alimento':'Buscar alimento, ex. arroz'}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${list}">
   </div>
   <div id="${list}" data-food-list role="listbox" aria-label="Alimentos" hidden></div>
   <div class="mfStrip" data-combos></div>
   <div class="mfStrip" data-quick-foods></div>
   <details data-more-meals hidden><summary>Repetir ou copiar de ontem</summary><div class="mfStrip"></div></details>
 </div>`;
}
