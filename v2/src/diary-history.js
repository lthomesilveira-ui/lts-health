// Read-only extension for legacy routes. Never change the rows used by
// integrations, backups or writes, including when a renderer fails.
import {fixtureMode,sb,state} from './core.js';
import {ensureRouteData as loadRoute,refreshData as reloadRoute,fetchAll} from './data-layer.js';
import {waterScope} from './native-water-model.js';
import {mealDays,mealFields,withMeals} from './native-meal-model.js';

const routes=new Set(['nutricao','analise','hoje','evolucao']);
const projections={
  waterEntries:['health_water_diary','entry_id,entry_date,kind,volume_ml,created_at'],
  mealEntries:['health_meal_diary',mealFields]
};
const requests=new Map();
async function readDiary(key,owner,force){
  const status=state.domainStatus;
  if(!force&&status[key]==='ready')return;
  const task=requests.get(key);
  if(!force&&task?.owner===owner&&task.status===status&&status[key]==='loading')return task.done;
  const [table,columns]=projections[key],filters={user_id:owner};
  if(key==='waterEntries')filters.scope=waterScope(location.search);
  const read={status,owner};
  requests.set(key,read);
  const active=()=>requests.get(key)===read&&status===state.domainStatus&&state.session?.user?.id===owner&&status[key]==='loading';
  status[key]='loading';
  const fetchDiary=async()=>{
    const controller=key==='waterEntries'?new AbortController():null;
    const timer=controller&&setTimeout(()=>controller.abort(),18000);
    try{return await fetchAll(table,columns,'entry_date',false,'entry_id',sb,filters,controller?.signal);}
    finally{clearTimeout(timer);}
  };
  read.done=fetchDiary()
    .catch(async error=>{
      if(key!=='waterEntries'||!active())throw error;
      await new Promise(resolve=>setTimeout(resolve,300));
      if(active())return fetchDiary();
    })
    .then(rows=>{if(active()){state.data[key]=rows;status[key]='ready';}})
    .catch(()=>{if(active()){state.data[key]=[];status[key]='error';}})
    .finally(()=>{if(requests.get(key)===read)requests.delete(key);});
  return read.done;
}

// A cold report has daily totals, not a full nutrition archive. Fetch only
// colliding dates. Never mark this bounded response as the archive itself.
const reportMeals=new WeakMap();
async function loadReportMeals(owner){
  const data=state.data,entries=data.mealEntries;
  if(state.domainStatus.meals==='ready'||state.domainStatus.mealEntries!=='ready'||!entries)return;
  const active=()=>state.session?.user?.id===owner&&state.data===data&&state.data.mealEntries===entries;
  const imported=new Set((data.weekNutrition||data.nutrition||[]).filter(r=>r.source?.includes('MyFitnessPal')).map(r=>r.nutrition_date));
  const dates=[...mealDays(entries).values()].filter(d=>imported.has(d.date)&&!d.choice&&!d.invalid&&
      d.meals.every(m=>m.slot)).map(d=>d.date);
  if(!dates.length||!active())return;
  reportMeals.delete(entries);
  const rows=[],controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
    for(let i=0;i<dates.length&&active();i+=60){
      const {data:part,error}=await sb.from('health_nutrition_meals')
        .select('source_record_id,meal_date,meal_name,calories_kcal,protein_g,carbs_g,fat_g,fiber_g,source,record_status')
        .in('meal_date',dates.slice(i,i+60)).in('source',['MyFitnessPal','MyFitnessPal export'])
        .range(0,999).abortSignal(controller.signal);
      if(error||!part||part.length>=1000)return;
      rows.push(...part);
    }
    if(active())reportMeals.set(entries,rows);
  }catch{/* The resolver keeps a single partial source when segments are unavailable. */}
  finally{clearTimeout(timer);}
}
async function withHistory(route,progress,force){
  const owner=state.session?.user?.id;
  // reloadRoute resets domainStatus synchronously; capture it afterwards.
  const base=(force?reloadRoute:loadRoute)(route,progress);
  if(fixtureMode||!owner||(!routes.has(route)&&route!=='dados'))return base;
  const keys=route==='dados'?['waterEntries']:Object.keys(projections);
  await Promise.all([base,...keys.map(key=>readDiary(key,owner,force))]);
  if(route==='analise'&&owner===state.session?.user?.id)await loadReportMeals(owner);
  if(keys.some(key=>state.domainStatus[key]==='error'))progress?.('Atualização parcial');
}

export const ensureRouteData=(route,progress)=>withHistory(route,progress,false);
export const refreshData=(route,progress)=>withHistory(route,progress,true);

export function renderWithDiaries(render){
  if(fixtureMode||!routes.has(state.route)||state.domainStatus.mealEntries!=='ready')return render();
  const original=state.data;
  try{
    const segments=state.route==='analise'&&!state.domainStatus.meals&&reportMeals.get(original.mealEntries);
    state.data=withMeals(segments?{...original,meals:segments}:original);
    return render();
  }finally{state.data=original;}
}
