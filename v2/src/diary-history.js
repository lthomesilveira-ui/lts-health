// Read-only extension for legacy routes. Never change the rows used by
// integrations, backups or writes, including when a renderer fails.
import {fixtureMode,sb,state} from './core.js';
import {ensureRouteData as loadRoute,refreshData as reloadRoute,fetchAll} from './data-layer.js';
import {waterScope} from './native-water-model.js';
import {mealFields,withMeals} from './native-meal-model.js';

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
  read.done=fetchAll(table,columns,'entry_date',false,'entry_id',sb,filters)
    .then(rows=>{if(active()){state.data[key]=rows;status[key]='ready';}})
    .catch(()=>{if(active()){state.data[key]=[];status[key]='error';}})
    .finally(()=>{if(requests.get(key)===read)requests.delete(key);});
  return read.done;
}

async function withHistory(route,progress,force){
  const owner=state.session?.user?.id;
  // reloadRoute resets domainStatus synchronously; capture it afterwards.
  const base=(force?reloadRoute:loadRoute)(route,progress);
  if(fixtureMode||!owner||(!routes.has(route)&&route!=='dados'))return base;
  const keys=route==='dados'?['waterEntries']:Object.keys(projections);
  await Promise.all([base,...keys.map(key=>readDiary(key,owner,force))]);
  if(keys.some(key=>state.domainStatus[key]==='error'))progress?.('Atualização parcial');
}

export const ensureRouteData=(route,progress)=>withHistory(route,progress,false);
export const refreshData=(route,progress)=>withHistory(route,progress,true);

export function renderWithDiaries(render){
  if(fixtureMode||!routes.has(state.route)||state.domainStatus.mealEntries!=='ready')return render();
  const original=state.data;
  try{
    state.data=withMeals(original);
    return render();
  }finally{state.data=original;}
}
