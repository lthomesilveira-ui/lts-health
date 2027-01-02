import {mealDraft,reconcileMealDay,mealRecordedAt,slotGroups,mealSlots} from '../meal-pilot/meal-model.js';

export const mealFields='entry_id,entry_date,kind,items,photo_used,created_at,meal_slot,item_slots,shortcut_name,reverses';
const nativeSource='LTS Health';
const macros=t=>({calories_kcal:t.kcal,protein_g:t.protein,carbs_g:t.carbs,fat_g:t.fat,
  ...(Number.isFinite(t.fiber)?{fiber_g:t.fiber}:{})});

const slots=mealSlots;
const normalized=text=>String(text??'').trim().normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ');
const importedSlots=new Map([
  ...Object.entries(slots).flatMap(([key,label])=>[[key,key],[normalized(label),key]]),
  ['lanche','snack'],['snacks','snack']
]);
const directSource=value=>['MyFitnessPal','MyFitnessPal export'].includes(value);
const mfpSource=value=>directSource(value)||['Apple Saúde · MyFitnessPal (Health Auto Export)','MyFitnessPal via Apple Health'].includes(value);
const valid=value=>(typeof value==='number'||typeof value==='string'&&value.trim()!=='')&&Number.isFinite(Number(value))&&Number(value)>=0;
const matches=(value,total)=>valid(value)&&Math.abs(Number(value)-total)<1e-6;
const partial=row=>[row.known_partial,row.knownPartial,row.partial,row.is_partial,row.excludeFromClosedMeans].includes(true);
const round=value=>Math.round(value*1000)/1000;

// A slot means the whole imported meal. A native slot replaces that source's
// subtotal, never an inferred food. Require both independent daily checks to
// agree before calculating *either* metric, even if only one is being rendered.
function mergeSlots(day,data,status={}){
  if(day.invalid||day.choice||!day.totals||day.groups.some(m=>!m.slot))return null;
  if(['meals','nutrition','mealEntries','energy','protein','sourceMetrics'].some(key=>['error','loading'].includes(status[key])))return null;
  const {date}=day;
  const groups=new Map();
  for(const row of data.meals||[]){
    if(row.meal_date!==date||!directSource(row.source))continue;
    const slot=importedSlots.get(normalized(row.meal_name));
    if(!slot||row.record_status!=='imported'||!valid(row.calories_kcal)||!valid(row.protein_g))return null;
    // The same projection may have been returned twice during pagination.
    const prior=groups.get(slot);
    if(prior&&(!row.source_record_id||row.source_record_id!==prior.source_record_id||
      ['source','calories_kcal','protein_g','carbs_g','fat_g','fiber_g'].some(k=>row[k]!==prior[k])))return null;
    groups.set(slot,row);
  }
  if(!groups.size)return null;
  const rows=[...groups.values()];
  const imported=(data.weekNutrition||data.nutrition||[]).filter(r=>r.nutrition_date===date&&
    !String(r.source_record_id||'').startsWith('native-food:')&&(r.calories_kcal!=null||r.protein_g!=null));
  if(imported.length!==1||!mfpSource(imported[0].source))return null;
  const daily=imported[0];
  for(const [key,type,field] of [['energy','dietary_energy_kcal','calories_kcal'],['protein','dietary_protein_g','protein_g']]){
    const total=rows.reduce((sum,row)=>sum+Number(row[field]),0);
    if(!matches(daily[field],total))return null;
    // The weekly model prioritizes source metrics. A conflicting or
    // ambiguous observation for either key must never get silently replaced.
    const observed=(data[key]||data.sourceMetrics||[]).filter(r=>r.metric_date===date&&r.metric_type===type&&
      ['candidate','canonical'].includes(r.canonical_status));
    if(observed.length>1||observed.some(r=>!mfpSource(r.source_name)||!matches(r.value,total)||partial(r)))return null;
  }
  const local=new Set(day.groups.map(m=>m.slot));
  const kept=Object.keys(slots).filter(slot=>groups.has(slot)&&!local.has(slot));
  const added={},totals={};
  for(const [key,field] of Object.entries({kcal:'calories_kcal',protein:'protein_g',carbs:'carbs_g',fat:'fat_g',fiber:'fiber_g'})){
    if(!valid(day.totals[key])||!kept.every(slot=>valid(groups.get(slot)[field])))continue;
    added[key]=round(kept.reduce((sum,slot)=>sum+Number(groups.get(slot)[field]),0));
    totals[key]=round(day.totals[key]+added[key]);
  }
  return {totals,added,labels:kept.map(slot=>slots[slot]),partial:partial(daily),daily};
}

// Only a confirmed diary entry contributes. Never infer a meal from an image,
// a meal plan, a daily sum, or from the presence of a source in another field.
export function mealDays(entries=[]){
  const days=new Map(),undone=new Map();
  // Undo entries are immutable and may precede their targets in a paged read.
  for(const row of entries){
    if(row.kind!=='undo'||!row.entry_id||!row.entry_date||!row.reverses||row.reverses===row.entry_id)continue;
    if(!undone.has(row.entry_date))undone.set(row.entry_date,new Set());
    undone.get(row.entry_date).add(row.reverses);
  }
  for(const row of entries){
    if(!row.entry_id||!row.entry_date||row.kind==='undo')continue;
    if(row.kind==='meal'&&undone.get(row.entry_date)?.has(row.entry_id))continue;
    const date=row.entry_date;
    if(!days.has(date))days.set(date,{date,rows:new Map(),choice:null});
    const day=days.get(date);
    if(row.kind==='meal'){
      try{
        const draft=mealDraft(row.items,{photoUsed:row.photo_used});
        const slot=Object.hasOwn(slots,row.meal_slot)?row.meal_slot:null;
        const shortcut=typeof row.shortcut_name==='string'?row.shortcut_name.trim()||null:null;
        const allocation=row.item_slots?slotGroups(row):null;
        day.rows.set(row.entry_id,{...draft,id:row.entry_id,date,created:row.created_at,recorded:mealRecordedAt(row),
          slot:allocation?.length===1?allocation[0].slot:slot,shortcut,...(allocation?.length>1?{allocation}:{})});
      }catch{day.invalid=true;}
    }else if(['use_imported','use_native'].includes(row.kind)){
      if(!day.choice||row.created_at>day.choice.created_at||
        row.created_at===day.choice.created_at&&row.entry_id>day.choice.entry_id)day.choice=row;
    }
  }
  for(const [date,day] of days){
    day.meals=[...day.rows.values()].sort((a,b)=>String(b.created).localeCompare(String(a.created)));
    if(!day.meals.length&&!day.invalid){days.delete(date);continue;}
    day.choice=day.choice?.kind;
    day.totals=reconcileMealDay(day.meals,date,null).totals;
    // Compute the daily total once from intact records. The grouping below is
    // presentational. Never distribute a protein total between unknown foods.
    day.groups=day.meals.flatMap(meal=>!meal.allocation?[meal]:meal.allocation.map(({slot,indices})=>{
      const items=indices.map(i=>meal.items[i]);
      const totals=items[0].mealMacrosOnly?
        {kcal:Math.round(items.reduce((s,i)=>s+i.kcal,0)*10)/10,protein:null,carbs:null,fat:null}:
        mealDraft(items).totals;
      return {...meal,items,slot,indices,totals};
    }));
  }
  return days;
}

export function applyMealDays(chosen,key,store,today){
  const field=key==='energy'?'kcal':'protein';
  for(const [date,day] of mealDays(store.data.mealEntries)){
    if(date>today)continue;
    const imported=chosen.get(date);
    if(day.choice==='use_imported'){
      chosen.set(date,{...(imported||{date}),imported,mealChoice:day.choice});
      continue;
    }
    if(!day.totals){chosen.set(date,{date,ambiguous:true,imported});continue;}
    const overlap=!!imported||(store.data.nutrition||[]).some(r=>r.nutrition_date===date&&(r.calories_kcal!=null||r.protein_g!=null))||
      ['energy','protein'].some(k=>(store.data[k]||[]).some(r=>r.metric_date===date&&r.value!=null));
    const combined=overlap&&imported&&!imported.ambiguous&&mergeSlots(day,store.data,store.status);
    if(combined&&matches(imported.value,combined.daily[key==='energy'?'calories_kcal':'protein_g'])){
      chosen.set(date,{date,source:combined.labels.length?'LTS Health + MyFitnessPal':nativeSource,
        cohort:combined.labels.length?'native-and-mfp-slots':'native-meals',value:combined.totals[field],
        updated:day.meals[0]?.created,imported,overlap,mealMerged:true,mealPending:false,
        mealSlots:combined.labels,mealImportedTotal:combined.added[field],mealTotals:combined.totals,
        partial:date===today||!!imported.partial||combined.partial});
      continue;
    }
    const pending=overlap&&!day.choice;
    chosen.set(date,{date,source:nativeSource,cohort:'native-meals',value:day.totals[field],
      updated:day.meals[0]?.created,imported,mealChoice:day.choice,overlap,mealPending:pending,
      partial:date===today||!!day.invalid||pending||store.status.mealEntries==='error'});
  }
}

// This is a read-only projection. Keep imported meals and totals in their own
// source archive. Legacy summaries already select a single source per period.
export function withMeals(data){
  const daily=[],meals=[];
  for(const [date,day] of mealDays(data.mealEntries)){
    if(day.choice==='use_imported'||!day.totals||day.invalid)continue;
    const merged=mergeSlots(day,data);
    daily.push({source_record_id:'native-food:'+date,nutrition_date:date,
      source:merged?.labels.length?'LTS Health + MyFitnessPal':nativeSource,
      ...(merged?{mealMerged:true,mealSlots:merged.labels,known_partial:merged.partial}:{}),
      ...macros(merged?.totals||day.totals)});
    for(const m of day.groups)meals.push({source_record_id:'native-meal:'+m.id+(m.indices?':'+m.slot:''),meal_date:date,
      source:nativeSource,meal_slot:m.slot,meal_name:m.items.map(item=>item.food).join(', '),...macros(m.totals)});
  }
  if(!daily.length)return data;
  return {...data,nutrition:[...daily,...(data.nutrition||[])],meals:[...meals,...(data.meals||[])]};
}
