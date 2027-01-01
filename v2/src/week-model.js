import {applyMealDays} from './native-meal-model.js';
import {waterDiaryDays} from './native-water-model.js';
import {nutritionSourceReview} from './nutrition-source-review.js';
import {originalMyFitnessPalWater,canonicalTakeoutWater,reviewedWaterConflictDates} from './water-source-review.js';
import {trainingSessionSummary} from './training-session-summary.js';
import {isSetExtension} from './training-session.js';
import {trainingComparability} from './training-comparability.js';
import {healthDashboardCalendar} from './health-dashboard-model.js';

export const localDay=(now=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
export const shift=(day,days)=>new Date(Date.parse(day+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
// Keep intraday observations intact in storage and backups. Only the latest
// coverage of the active São Paulo day is eligible for the live balance.
// A closed day is read exclusively from a real daily total.
export const intradayEnergy='polar_intraday_energy_kcal';
export function currentPolarTotals(rows,today){
  const base=[],prefix='polar_flow:intraday_energy_kcal:'+today+'T';
  let latest=null;
  for(const row of rows){
    if(row.metric_type!==intradayEnergy){base.push(row);continue;}
    if(row.metric_date!==today||row.flow_date!==today||row.unit!=='kcal'||
      row.source_family!=='polar_flow'||row.confidence!=='authenticated_provider_daily_report'||
      row.canonical_status!=='candidate'||row.known_partial!==true||row.report_closed!==false||
      row.components_summed!==false||!(Number(row.value)>0)||
      !row.source_record_id?.startsWith(prefix)||
      !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?$/.test(row.source_record_id.slice(prefix.length)))continue;
    if(!latest||row.source_record_id>latest.source_record_id)latest=row;
  }
  if(latest&&!base.some(r=>r.metric_type==='total_energy_kcal'&&r.metric_date===today&&
    ['candidate','canonical'].includes(r.canonical_status)&&['polar','polar_flow'].includes(r.source_family)&&
    r.report_closed===true&&Number(r.value)>0))
    base.push({...latest,metric_type:'total_energy_kcal'});
  return base;
}
export const metrics={
  energy:['Calorias consumidas','dietary_energy_kcal','kcal','calories_kcal'],
  protein:['Proteína','dietary_protein_g','g','protein_g'],
  water:['Água','dietary_water_ml','mL'],
  total:['Gasto total estimado','total_energy_kcal','kcal'],
  active:['Gasto ativo','active_energy_kcal','kcal'],
  sleep:['Sono','sleep_duration_h','h']
};
export const periods={'7':'Últimos 7 dias encerrados','30':'30 dias','60':'60 dias','90':'90 dias','6m':'6 meses','1y':'1 ano'};
export function calendar(period='7',today=localDay()){
  return healthDashboardCalendar({}, {}, {dashboardPeriod:period},today);
}
function validNumber(value){return ['string','number'].includes(typeof value)&&String(value).trim()!==''&&Number.isFinite(Number(value))&&Number(value)>=0;}
const knownPartial=row=>row.known_partial===true||row.knownPartial===true||row.partial===true||row.is_partial===true||row.excludeFromClosedMeans===true;
export function dailyPoints(key,store,today){
  const [,type,unit,field]=metrics[key],byDay=new Map();
  function add(date,source,value,rank,partial,updated,id,cohort){
    if(!date||date>today||!source||!validNumber(value))return;
    if(key==='sleep'&&(Number(value)<.05||Number(value)>24))return;
    const entry={date,source,cohort,value:Number(value),rank,partial:date===today||partial,updated,id};
    if(!byDay.has(date))byDay.set(date,[]);
    byDay.get(date).push(entry);
  }
  const conflicts=key==='water'?reviewedWaterConflictDates(store.data.water||[]):null;
  for(const row of store.data[key]||[]){
    if(row.metric_type!==type||row.unit?.toLowerCase()!==unit.toLowerCase()||!['canonical','candidate'].includes(row.canonical_status))continue;
    if(key==='total'&&(!(Number(row.value)>0)||row.components_summed===true||(row.flow_date&&row.flow_date!==row.metric_date)))continue;
    if(key==='water'&&!originalMyFitnessPalWater(row)&&!canonicalTakeoutWater(row)&&!(row.source_family==='myfitnesspal'&&row.source_name==='MyFitnessPal'&&row.canonical_status==='canonical'&&row.confidence==='user_confirmed'&&row.source_record_id==='mfp-water:'+row.metric_date&&Number(row.value)>0))continue;
    const review=field?nutritionSourceReview(row):null;
    if(row.source_name?.includes('|')||review?.state==='review_invalid')continue;
    const rank=key==='water'&&originalMyFitnessPalWater(row)?0:row.canonical_status==='canonical'?1:2;
    add(row.metric_date,row.source_name,row.value,rank,knownPartial(row)||(key==='total'&&row.report_closed===false)||review?.excludeFromClosedMeans===true,row.updated_at,row.source_record_id,JSON.stringify([row.source_family,row.source_name,row.canonical_status,unit,review?.sourceHash]));
  }
  if(field)for(const row of store.data.nutrition||[]){
    if(!row.source||row.source.includes('|'))continue;
    add(row.nutrition_date,row.source,row[field],3,knownPartial(row),row.created_at,row.source_record_id,JSON.stringify(['nutrition',row.source,unit]));
  }
  const chosen=new Map();
  for(const [date,rows] of byDay){
    if(conflicts?.has(date)){chosen.set(date,{date,ambiguous:true});continue;}
    const best=Math.min(...rows.map(r=>r.rank)),top=rows.filter(r=>r.rank===best);
    // A repeated observation with the same identity can be read twice.
    // Distinct totals of equal priority require reconciliation.
    const unique=new Map(top.map(r=>[JSON.stringify([r.id,r.cohort,r.value,r.partial]),r]));
    chosen.set(date,unique.size===1?[...unique.values()][0]:{date,ambiguous:true});
  }
  if(key==='water'){
    // Failed reads can still have the last refresh's rows cached. Never
    // mistake these for current observations or use them to block a drink.
    if(store.status.water==='error')chosen.clear();
    const resolved=waterDiaryDays({...store.data,sourceMetrics:store.data.water},{...store.status,sourceMetrics:store.status.water});
    for(const [date,point] of resolved){
      if(date<=today)chosen.set(date,{...point,partial:date===today||point.incomplete||point.partial});
    }
  }
  if(field&&store.data.mealEntries?.length)applyMealDays(chosen,key,store,today);
  return chosen;
}
function pointsIn(map,bounds){
  return Array.from({length:bounds.days},(_,i)=>{const date=shift(bounds.start,i);return map.get(date)||{date};});
}
function summarize(points,open){
  const used=points.filter(p=>p.value!=null&&(open||!p.partial));
  return {used,count:used.length,value:used.length?used.reduce((s,p)=>s+p.value,0)/used.length:null};
}
export function readingsForRecovery(store,bounds,today){
  return summarize(pointsIn(dailyPoints('sleep',store,today),bounds),false);
}
export function readings(store,period='7',today=localDay()){
  // A failed refresh may leave the previous response in memory. Never
  // promote those rows to a new daily balance or closed-day mean.
  const data={...store.data};
  for(const key of Object.keys(data)){
    if(['loading','error'].includes(store.status[key]))data[key]=[];
  }
  store={...store,data};
  const {bounds,previousBounds}=calendar(period,today);
  const readings={};
  for(const key of Object.keys(metrics)){
    const map=dailyPoints(key,store,today),points=pointsIn(map,bounds),prior=pointsIn(map,previousBounds);
    const current=summarize(points,false),previous=summarize(prior,false);
    const sources=key==='water'?[store.status.water,store.status.waterEntries,store.status.nutrition].filter(Boolean):metrics[key][3]?[store.status[key],store.status.mealEntries,store.status.nutrition].filter(Boolean):[store.status[key]];
    const status=sources.includes('error')?'error':sources.includes('loading')?'loading':store.status[key];
    const complete=status==='ready';
    const matched=complete&&current.count>=Math.max(5,Math.ceil(points.length*.7))&&points.every((p,i)=>{
      const a=p.value!=null&&!p.partial,b=prior[i].value!=null&&!prior[i].partial;
      return a===b&&(!a||p.cohort===prior[i].cohort);
    });
    const ordered=[...map.values()].filter(p=>p.value!=null).sort((a,b)=>b.date.localeCompare(a.date));
    const latest=ordered[0],lastClosed=ordered.find(p=>!p.partial);
    readings[key]={...current,key,points,today:map.get(today)||{date:today},latest,lastClosed,
      updated:points.filter(p=>p.value!=null&&p.updated).map(p=>p.updated).sort().at(-1),
      status,incomplete:(key==='water'||!!metrics[key][3])&&!complete,previous:matched?previous.value:null,previousBounds};
  }
  return {metrics:readings,bounds,today};
}
// Adapt the historical routes to the exact same ranking, overlap resolution
// and denominators as Hoje. Synthetic archive rows already exist in mealEntries.
export function diaryReadings(data,status,period='7',today=localDay()){
  return readings(diaryStore(data,status),period,today);
}
export function diaryStore(data,status){
  const rows=data.sourceMetrics||[],daily={...data},health={...status};
  for(const [key,[,type]] of Object.entries(metrics)){
    daily[key]=rows.filter(r=>r.metric_type===type||key==='water'&&r.metric_type==='dietary_water_source_total_ml');
    health[key]=status.sourceMetrics;
  }
  daily.nutrition=(data.weekNutrition||data.nutrition||[]).filter(row=>!String(row.source_record_id||'').startsWith('native-food:'));
  return {data:daily,status:health};
}
export function uniqueSessions(rows){
  const byId=new Map(),conflicts=new Set();
  for(const w of rows||[]){
    if(w?.is_canonical!==true||typeof w.source_record_id!=='string'||!w.source_record_id.trim()||
      typeof w.workout_date!=='string'||!w.workout_date)continue;
    if(/^(quarantined|cancelled|canceled|deleted|excluded|voided)$/i.test(w.record_status)||
      w.deleted_at||w.cancelled_at||w.canceled_at)continue;
    const id=w.source_record_id;
    if(byId.has(id)&&JSON.stringify(byId.get(id))!==JSON.stringify(w))conflicts.add(id);
    byId.set(id,w);
  }
  return [...byId.values()].filter(w=>!conflicts.has(w.source_record_id)).sort((a,b)=>b.workout_date.localeCompare(a.workout_date)||a.source_record_id.localeCompare(b.source_record_id));
}
export function training(store,bounds){
  const all=uniqueSessions(store.data.workouts),sessions=all.filter(w=>w.workout_date>=bounds.start&&w.workout_date<=bounds.end);
  const groups=new Map();
  for(const w of sessions){
    const summary=trainingSessionSummary(w,store.data,store.status);
    for(const ex of summary.acceptedExercises){
      const add=(label,kind)=>{
        if(!label)return;
        const key=kind+' '+label;
        if(!groups.has(key))groups.set(key,{key,label,kind,sessions:new Set(),exercises:new Set(),primary:0,working:0,unknown:0});
        const g=groups.get(key);g.sessions.add(w.source_record_id);g.exercises.add(ex.exercise);
        const sets=summary.acceptedSets.filter(s=>s.exercise_source_record_id===ex.source_record_id&&!isSetExtension(s));
        g.primary+=sets.length;g.working+=sets.filter(s=>s.phase==='working').length;g.unknown+=sets.filter(s=>!s.phase||s.phase==='unknown').length;
      };
      add(ex.primary_group||ex.muscle_group,ex.primary_group?'Direto':'Grupo da ficha');
      for(const label of Array.isArray(ex.secondary_groups)?ex.secondary_groups:[])add(label,'Secundário');
    }
  }
  return {all,sessions,groups:[...groups.values()].sort((a,b)=>b.primary-a.primary),days:new Set(sessions.map(w=>w.workout_date)).size};
}
export function comparableLoad(store,bounds){
  if(!['workouts','exercises','sets'].every(key=>store.status[key]==='ready'))return null;
  const cohorts=trainingComparability(store.data,{bounds:{start:shift(bounds.end,-27),end:bounds.end}}).comparable;
  return cohorts.filter(c=>c.latest.date>=bounds.start&&c.recordedDelta!==0&&!/^(máquina|maquina|machine)$/i.test(c.machine)).filter(c=>{
    const sides=new Set(c.records.map(r=>JSON.stringify([r.set.side??null,r.set.both_sides??null,r.set.reps_convention??null,r.set.load_convention??null,r.set.rir??null,r.set.rir_min??null,r.set.rir_max??null])));
    return sides.size===1&&!(/unilateral/i.test(c.exercise)&&c.records.some(r=>!r.set.side&&!r.set.both_sides));
  }).sort((a,b)=>b.latest.date.localeCompare(a.latest.date))[0]||null;
}
