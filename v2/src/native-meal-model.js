import {mealDraft,reconcileMealDay} from '../meal-pilot/meal-model.js';

export const mealFields='entry_id,entry_date,kind,items,photo_used,created_at';
const nativeSource='LTS Health';
const macros=t=>({calories_kcal:t.kcal,protein_g:t.protein,carbs_g:t.carbs,fat_g:t.fat,
  ...(Number.isFinite(t.fiber)?{fiber_g:t.fiber}:{})});

// Only a confirmed diary entry contributes. Never infer a meal from an image,
// a meal plan, a daily sum, or from the presence of a source in another field.
export function mealDays(entries=[]){
  const days=new Map();
  for(const row of entries){
    if(!row.entry_id||!row.entry_date)continue;
    const date=row.entry_date;
    if(!days.has(date))days.set(date,{date,rows:new Map(),choice:null});
    const day=days.get(date);
    if(row.kind==='meal'){
      try{
        const draft=mealDraft(row.items,{photoUsed:row.photo_used});
        day.rows.set(row.entry_id,{...draft,id:row.entry_id,date,created:row.created_at});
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
    daily.push({source_record_id:'native-food:'+date,nutrition_date:date,source:nativeSource,...macros(day.totals)});
    for(const m of day.meals)meals.push({source_record_id:'native-meal:'+m.id,meal_date:date,
      source:nativeSource,meal_name:m.items.map(item=>item.food).join(', '),...macros(m.totals)});
  }
  if(!daily.length)return data;
  return {...data,nutrition:[...daily,...(data.nutrition||[])],meals:[...meals,...(data.meals||[])]};
}
