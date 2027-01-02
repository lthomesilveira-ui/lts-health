// Read-only extension for legacy routes. Never change the rows used by
// integrations, backups or writes, including when a renderer fails.
import {fixtureMode,sb,state} from './core.js';
import {ensureRouteData as loadRoute,refreshData as reloadRoute,fetchAll} from './data-layer.js';
import {recheckWeekDiary} from './week-data.js';
import {waterScope} from './native-water-model.js';
import {mealDays,mealFields,withMeals} from './native-meal-model.js';

const routes=new Set(['nutricao','tendencias','analise','hoje','evolucao']);
const projections={
  waterEntries:['health_water_diary','entry_id,entry_date,kind,volume_ml,created_at'],
  mealEntries:['health_meal_diary',mealFields]
};
const requests=new Map();
async function readDiary(key,owner,force,background=false){
  const status=state.domainStatus;
  if(!force&&status[key]==='ready')return;
  const task=requests.get(key);
  if(!force&&task?.owner===owner&&task.status===status&&status[key]==='loading')return task.done;
  const [table,columns]=projections[key],filters={user_id:owner};
  if(key==='waterEntries')filters.scope=waterScope(location.search);
  const read={status,owner};
  requests.set(key,read);
  if(!background||status[key]!=='ready')status[key]='loading';
  const expected=status[key];
  const active=()=>requests.get(key)===read&&status===state.domainStatus&&state.session?.user?.id===owner&&status[key]===expected;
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

// Both projections must reflect the exact same server-acknowledged event.
// Only touch arrays already fetched for this account, never project a new
// day from an incomplete read. Retry UUIDs remain idempotent.
function showReceipt(data,key,op){
  const rows=data?.[key];
  if(!Array.isArray(rows))return;
  if(key==='mealEntries'&&op.kind==='move'){
    data[key]=rows.map(row=>row.entry_id===op.entry_id&&row.entry_date===op.entry_date&&row.kind==='meal'?
      {...row,...op.after}:row);
  }else if(op.kind==='correct'){
    data[key]=rows.map(row=>row.entry_id===op.entry_id&&row.entry_date===(op.original_date||op.entry_date)&&row.kind==='drink'?
      {...row,entry_date:op.entry_date,volume_ml:op.volume_ml}:row);
  }else if(!rows.some(row=>row.entry_id===op.entry_id)){
    data[key]=[{...op,created_at:new Date().toISOString()},...rows];
  }
}
let channel;
async function recheck(key,owner,redraw){
  if(!owner||owner!==state.session?.user?.id||fixtureMode)return;
  const pending=[recheckWeekDiary(key,owner)];
  if(state.domainStatus[key])pending.push(readDiary(key,owner,true,true).then(async()=>{
    // Bounded MFP segments are keyed by the previous diary array. Resolve
    // collisions again if this is a cold report returning from background.
    if(key==='mealEntries'&&state.route==='analise'&&owner===state.session?.user?.id)await loadReportMeals(owner);
    if(owner===state.session?.user?.id&&routes.has(state.route))redraw();
  }));
  await Promise.all(pending);
}
export async function diaryCommitted(key,op,redraw){
  const owner=state.session?.user?.id;
  if(!owner||fixtureMode)return;
  // Show an entire committed correction (reversal and replacement) in one
  // render, without ever exposing an intermediate empty or duplicated meal.
  for(const event of Array.isArray(op)?op:[op]){
    showReceipt(state.data,key,event);
    if(state.week?.owner===owner)showReceipt(state.week.data,key,event);
  }
  redraw();
  // Signal invalidation only. No diary contents or account IDs leave the tab.
  try{channel?.postMessage(key);}catch{}
  await recheck(key,owner,redraw);
}
export function watchDiaries(redraw){
  if(fixtureMode)return;
  const check=key=>void recheck(key,state.session?.user?.id,redraw);
  const resume=()=>{
    const owner=state.session?.user?.id;
    if(document.hidden||!owner)return;
    Object.keys(projections).forEach(check);
    void recheckWeekDiary('total',owner);
  };
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('pageshow',event=>{if(event.persisted)resume();});
  try{
    channel=new BroadcastChannel('lts-health-diary');
    channel.onmessage=event=>{if(Object.hasOwn(projections,event.data))check(event.data);};
  }catch{/* A foreground read also covers browsers without BroadcastChannel. */}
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
  const keys=route==='dados'?['waterEntries']:route==='tendencias'?['mealEntries']:Object.keys(projections);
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
