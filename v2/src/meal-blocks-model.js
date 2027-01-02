import {mealDays} from './native-meal-model.js';
import {dailyPoints} from './week-model.js';

const names={breakfast:'Café da manhã',lunch:'Almoço',dinner:'Jantar',snack:'Lanches'};
const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/\s+/g,' ');
const aliases=new Map([
  ...Object.entries(names).flatMap(([slot,name])=>[[slot,slot],[normalize(name),slot]]),
  ['lanche','snack'],['snacks','snack']
]);
// Never derive a missing category from a timestamp or the name of a food.
export const mealSlot=name=>aliases.get(normalize(name))??null;

const fields={kcal:'calories_kcal',protein:'protein_g',carbs:'carbs_g',fat:'fat_g',fiber:'fiber_g'};
const sources=['mealEntries','meals','sourceMetrics','nutrition','energy','protein'];
const value=x=>['number','string'].includes(typeof x)&&String(x).trim()&&Number.isFinite(+x)&&+x>=0?+x:null;
const macros=row=>Object.fromEntries(Object.entries(fields).map(([key,column])=>[key,value(row[column])]));
const different=(x,y)=>x!=null&&y!=null&&Math.abs(x-y)>1e-6;
function sum(rows){
  if(!rows.length)return null;
  const result={};
  for(const field of Object.keys(fields)){
    const parts=rows.map(r=>value(r.totals[field]));
    result[field]=parts.includes(null)?null:Math.round(parts.reduce((a,b)=>a+b,0)*1000)/1000;
  }
  return result;
}

// MFP exports one subtotal per slot. Replayed pages can repeat an identity,
// but a collision between distinct subtotals cannot be resolved by addition.
function importedMeals(rows,date){
  const bySlot=new Map(),seen=new Map();
  for(const r of rows){
    if(r.meal_date!==date||!['MyFitnessPal export','MyFitnessPal'].includes(r.source)||r.record_status!=='imported')continue;
    const label=String(r.meal_name??'').trim(),slot=mealSlot(label),key=slot||'other:'+normalize(label);
    const id=r.source_record_id,totals=macros(r);
    const signature=JSON.stringify([r.source,key,totals]);
    if(id&&seen.get(id)===signature)continue;
    if((id&&seen.has(id))||bySlot.has(key))return {conflict:true,rows:[]};
    if(id)seen.set(id,signature);
    bySlot.set(key,{id:id||date+'/'+key,slot,imported:true,label,items:[],totals});
  }
  return {conflict:false,rows:[...bySlot.values()]};
}

// Use the same source decision as the dashboard. When rendering a day
// outside the current window, reconstruct only that day's selected points.
function selectedPoints(store,date,entries,points){
  const {data,status}=store;
  const selected={},daily={mealEntries:entries,meals:data.meals};
  for(const key of ['energy','protein']){
    if(points[key]&&(!points[key].date||points[key].date===date))selected[key]=points[key];
  }
  if(selected.energy&&selected.protein)return selected;
  daily.nutrition=(data.weekNutrition||data.nutrition||[]).filter(r=>r.nutrition_date===date&&
    !String(r.source_record_id||'').startsWith('native-food:'));
  for(const key of ['energy','protein'])daily[key]=(data[key]||data.sourceMetrics||[]).filter(r=>r.metric_date===date);
  for(const key of ['energy','protein'])selected[key]??=dailyPoints(key,{data:daily,status},date).get(date)||{};
  return selected;
}

export function mealBlocks(store,date,points={}){
  const status=store.status||{},data={...store.data};
  const failed=key=>['error','loading'].includes(status[key]);
  for(const key of sources)if(failed(key))data[key]=[];
  if(failed('nutrition'))data.weekNutrition=[];
  const entries=(data.mealEntries||[]).filter(r=>r.entry_date===date&&!r.pending&&!r.draft&&!r.voided&&r.confirmed!==false);
  const day=mealDays(entries).get(date);
  const {energy,protein}=selectedPoints({data,status},date,entries,points);
  const aggregate={kcal:value(energy.value),protein:value(protein.value)};
  const importedOnly=!day||day.choice==='use_imported';
  const excludedNative=day?.choice==='use_imported'?day.groups:[];
  const active=importedOnly?[]:[...day.groups];
  const merged=energy.mealMerged&&protein.mealMerged;
  const imported=importedMeals(data.meals||[],date);
  if(importedOnly)active.push(...imported.rows);
  else if(merged){
    // No second reconciliation rule here. Only include segments accepted
    // independently for energy and protein by the diary resolver.
    const localSlots=new Set(active.map(r=>r.slot));
    active.push(...imported.rows.filter(r=>r.slot&&!localSlots.has(r.slot)&&
      energy.mealSlots?.includes(names[r.slot])&&protein.mealSlots?.includes(names[r.slot])));
  }
  const blocks=Object.entries(names).map(([slot,label])=>({slot,label,rows:[]}));
  const unknown={slot:null,label:'Sem categoria',rows:[]};
  for(const row of active)(blocks.find(b=>b.slot===row.slot)||unknown).rows.push(row);
  if(unknown.rows.length)blocks.push(unknown);
  for(const block of blocks)block.totals=sum(block.rows);

  // A daily total is never a fifth meal. A mirror may disagree slightly
  // with the original MFP subtotals; keep both readings independently.
  const breakdown=sum(blocks.filter(b=>b.totals));
  const unallocated=!breakdown&&(aggregate.kcal!=null||aggregate.protein!=null);
  const split=!importedOnly&&day.meals.some(m=>m.allocation);
  const exact=split&&day.totals?sum([{totals:day.totals},...active.filter(r=>r.imported)]):null;
  const totals=exact??(unallocated?{...aggregate,carbs:null,fat:null,fiber:null}:breakdown);
  const mismatch=different(aggregate.kcal,totals?.kcal)||different(aggregate.protein,totals?.protein);
  const pending=!!(energy.mealPending||protein.mealPending);
  const partial=!!(day?.invalid||pending||energy.ambiguous||protein.ambiguous||
    importedOnly&&imported.conflict||sources.some(failed)||
    totals&&[totals.kcal,totals.protein,totals.carbs,totals.fat].includes(null));
  return {blocks,day,totals,aggregate,mismatch,unallocated,partial,pending,excludedNative};
}
