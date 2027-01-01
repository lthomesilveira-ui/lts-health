import {mealDraft,nutrients,validateItem} from './meal-model.js';

// Match spelling variations without merging different preparations.
export function foodKey(name){
  return typeof name==='string'?name.normalize('NFD').replace(/\p{M}/gu,'')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim():'';
}

const round=(n,scale=10)=>Math.round((n+Number.EPSILON*Math.max(1,n))*scale)/scale;
const fields=[...nutrients,'fiber','unitCount'];

// Keep only fields a person can review. A past photo's confidence and an
// earlier confirmation never carry over to a new meal.
export function resizePortion(item,grams){
  if(!foodKey(item?.food))return null;
  if(typeof grams!=='number'&&typeof grams!=='string')return null;
  const g=round(Number(grams));
  if(!(g>0&&g<=10000))return null;
  let original;
  try{original=validateItem(item);}catch{return null;}
  if(!original.grams)return null;
  const out={food:original.food,grams:g};
  if(original.unitLabel)out.unitLabel=original.unitLabel;
  if(original.barcode)out.barcode=original.barcode;
  for(const key of fields){
    if(original[key]==null)continue;
    const value=round(original[key]*g/original.grams,key==='unitCount'?100:10);
    if(!Number.isFinite(value)||value>(key==='kcal'?20000:10000))return null;
    if(key==='unitCount'&&value===0)continue;
    out[key]=value;
  }
  return out;
}

// Count one eating occasion even if the same food was added in two steps.
function servings(items,keyOf){
  const byFood=new Map();
  for(const item of items){
    if(item.unitOnly)continue;
    const key=keyOf(item.food),prior=byFood.get(key);
    if(!prior){byFood.set(key,{...item});continue;}
    prior.grams+=item.grams;
    for(const field of fields){
      if(prior[field]==null||item[field]==null)delete prior[field];
      else prior[field]+=item[field];
    }
  }
  return byFood;
}

const recentLimit=9;
export function portionHistory(rows,keyOf=foodKey){
  if(!Array.isArray(rows))return [];
  const entries=new Map(),conflicts=new Set();
  for(const row of rows){
    if(row?.kind!=='meal'||row.items?.[0]?.mealMacrosOnly||!row.entry_id||row.voided||row.confirmed===false||row.pending||row.draft)continue;
    const date=row.entry_date;
    if(!/^\d{4}-\d\d-\d\d$/.test(date))continue;
    const day=Date.parse(date);
    if(!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==date)continue;
    let items;
    try{items=mealDraft(row.items).items;}catch{continue;}
    if(row.items.some(i=>!foodKey(i.food)))continue;
    const first=entries.get(row.entry_id);
    if(first){
      if(first.day!==day||JSON.stringify(first.items)!==JSON.stringify(items))conflicts.add(row.entry_id);
      continue;
    }
    entries.set(row.entry_id,{day,at:Date.parse(row.created_at)||day,items});
  }
  for(const id of conflicts)entries.delete(id);
  const ordered=[...entries.values()].sort((a,b)=>b.day-a.day||b.at-a.at);
  const groups=new Map();
  for(const {items} of ordered){
    for(const [key,item] of servings(items,keyOf)){
      if(!groups.has(key))groups.set(key,{count:0,recent:[]});
      const group=groups.get(key);
      group.count++;
      if(group.recent.length<recentLimit)group.recent.push(item);
    }
  }
  // Stable sort preserves recency for ties. Scale a real portion closest
  // to the median, preferring the latest when two portions are equally near.
  const ranked=[];
  for(const {count,recent} of groups.values()){
    const weights=recent.map(x=>x.grams).sort((a,b)=>a-b),middle=Math.floor(weights.length/2);
    const median=weights.length%2?weights[middle]:(weights[middle-1]+weights[middle])/2;
    const closest=recent.reduce((a,b)=>Math.abs(b.grams-median)<Math.abs(a.grams-median)?b:a);
    const portion=resizePortion(closest,median);
    if(portion)ranked.push({...portion,count});
  }
  return ranked.sort((a,b)=>b.count-a.count);
}
