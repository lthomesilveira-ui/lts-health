import {stepCountReview} from './steps-evidence.js';
import {num,norm,day} from './core.js';
import {validDay} from './history-tools.js';
import {localHealthDay,bodySourceLabel,bodyMetricSeries,bodyEvidenceCohort,labHighlights} from './health-context.js';
import {labGroups,labCohorts,labCohortPoints} from './labs-layout-v2.js';
import {compareLabResults} from './health-dashboard-labs.js';
import {addDays,normalizeMuscleGroup} from './integrated-analysis.js';
import {diaryHydration} from './diary-hydration.js';
import {reviewedWaterConflictDates} from './water-source-review.js';
import {nutritionPeriodModel} from './home-period-model.js';

const ready=(status,key)=>status?.[key]==='ready';
const ordered=(rows,key)=>rows.filter(r=>validDay(r[key])).slice().sort((a,b)=>day(a[key]).localeCompare(day(b[key])));
const inside=(date,b)=>Boolean(validDay(date)&&(!b.start||day(date)>=b.start)&&day(date)<=b.end);
const mean=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
const difference=(a,b)=>num(a)==null||num(b)==null?null:num(a)-num(b);
const days=(start,end)=>start?Math.round((Date.parse(`${end}T12:00:00Z`)-Date.parse(`${start}T12:00:00Z`))/86400000)+1:null;
function uniqueDates(rows,key){
  const map=new Map();for(const row of rows){const d=validDay(row[key]);if(!d)continue;if(!map.has(d))map.set(d,[]);map.get(d).push(row);}
  return [...map].filter(([,r])=>r.length===1).map(([,r])=>r[0]);
}
export function reportBounds(period='90',end=localHealthDay()){
  const size=['30','90','365'].includes(String(period))?Number(period):null;
  const current={start:size?addDays(end,1-size):null,end,days:size};
  const previous=size?{start:addDays(current.start,-size),end:addDays(current.start,-1),days:size}:null;
  return {current,previous};
}
export const bodyCohort=bodyEvidenceCohort;
export const segments=[['right_arm','Braço direito','arms'],['left_arm','Braço esquerdo','arms'],['trunk','Tronco','trunk'],['right_leg','Perna direita','legs'],['left_leg','Perna esquerda','legs']];
function friendlyPolarSources(data){
  const names=[...new Set([...(data.sourceMetrics||[]),...(data.polarSessions||[])].map(r=>r.source_name).filter(n=>/^Polar Flow · aparelho [a-f0-9]{10}$/.test(n||'')))].sort();
  return new Map(names.map((n,i)=>[n,`Polar Flow · aparelho ${i+1}`]));
}
export function segmentIdentity(row,body=[]){
  // Only the original file plus date can carry device identity across domains.
  const explicit=row.body_source_record_id?body.filter(b=>day(b.measured_at)===day(row.measured_at)&&b.source_record_id===row.body_source_record_id):[];
  const linked=row.body_source_record_id?explicit:row.source_file?body.filter(b=>day(b.measured_at)===day(row.measured_at)&&b.source_file===row.source_file):[];
  const device=String(row.device_name||((linked.length===1)?linked[0].device_name:'')||'').trim();
  return {key:(row.device_name||linked.length<2)?bodyEvidenceCohort({...row,device_name:device}):null,label:device||`${String(row.source||'Bioimpedância')} · modelo não informado`,device};
}
function measurementPair(rows,cohort,key='measured_at'){
  const sorted=ordered(rows,key),latestDate=day(sorted.at(-1)?.[key]);
  const onLatest=sorted.filter(r=>day(r[key])===latestDate);
  if(!sorted.length)return {available:false,reason:'empty',rows:[]};
  if(onLatest.length!==1)return {available:false,reason:'ambiguous',rows:sorted,latest:null};
  const latest=onLatest[0],identity=cohort(latest),prior=sorted.filter(r=>day(r[key])<latestDate).at(-1);
  if(!prior)return {available:false,reason:'single',rows:sorted,latest};
  if(sorted.filter(r=>day(r[key])===day(prior[key])).length!==1)return {available:false,reason:'ambiguous',rows:sorted,latest};
  if(!identity||identity!==cohort(prior))return {available:false,reason:'source_changed',rows:sorted,latest,previous:prior};
  return {available:true,rows:sorted,latest,previous:prior,start:day(prior[key]),end:latestDate};
}
export function compositionReport(data,status,bounds,source='all'){
  if(!ready(status,'body'))return {available:false,reason:'unavailable',rows:[],origins:[],series:{}};
  const rows=ordered((data.body||[]).filter(r=>inside(r.measured_at,bounds)),'measured_at');
  const origins=[...new Map(rows.map(r=>[bodyCohort(r),bodySourceLabel(r)])).entries()].filter(([k])=>k);
  const selection=origins.some(([k])=>k===source)?source:'all';
  const selected=selection==='all'?rows:rows.filter(r=>bodyCohort(r)===selection);
  const pair=measurementPair(selected,bodyCohort);
  const changes=pair.available?Object.fromEntries(['weight_kg','skeletal_muscle_mass_kg','fat_mass_kg','body_fat_pct','body_water_l'].map(k=>[k,difference(pair.latest[k],pair.previous[k])])):{};
  return {...pair,origins,selection,changes,series:Object.fromEntries(['weight_kg','skeletal_muscle_mass_kg','fat_mass_kg','body_fat_pct'].map(k=>[k,bodyMetricSeries(selected,k,bounds)]))};
}
const regionFor=value=>{
  const group=normalizeMuscleGroup(value);
  if(['Bíceps','Tríceps','Ombros'].includes(group))return 'arms';
  if(['Peito','Costas','Abdômen'].includes(group))return 'trunk';
  if(['Quadríceps','Posteriores','Panturrilhas','Adutores/abdutores','Pernas'].includes(group))return 'legs';
  return null;
};
export function trainingSummary(data,status,bounds,region=null){
  if(!ready(status,'workouts'))return {available:false,sessions:null,minutes:null,recordedMinutes:null,durationCoverage:null,durationTotal:null,durationComplete:false,sets:null,points:[]};
  const workouts=(data.workouts||[]).filter(r=>r.is_canonical===true&&r.record_status!=='quarantined'&&inside(r.workout_date,bounds));
  const ids=new Set(workouts.map(r=>r.source_record_id)),exercises=ready(status,'exercises')?(data.exercises||[]).filter(r=>ids.has(r.workout_source_record_id)&&(!region||regionFor(r.muscle_group)===region)):[];
  const exIds=new Set(exercises.map(r=>r.source_record_id));
  const sets=ready(status,'sets')&&ready(status,'exercises')?(data.sets||[]).filter(r=>exIds.has(r.exercise_source_record_id)&&ids.has(r.workout_source_record_id)):null;
  const sessions=region?ready(status,'exercises')?new Set(exercises.map(r=>r.workout_source_record_id)).size:null:workouts.length;
  const selected=region?workouts.filter(r=>exercises.some(e=>e.workout_source_record_id===r.source_record_id)):workouts;
  const knownDuration=selected.filter(r=>num(r.duration_minutes)!=null),groups=new Map();
  for(const row of selected){const date=day(row.workout_date);if(!groups.has(date))groups.set(date,[]);groups.get(date).push(row);}
  const points=[...groups].filter(([,list])=>list.every(r=>num(r.duration_minutes)!=null)).map(([date,list])=>({date,value:list.reduce((s,r)=>s+num(r.duration_minutes),0),cohort:'recorded-duration'})).sort((a,b)=>a.date.localeCompare(b.date));
  const recordedMinutes=knownDuration.length?knownDuration.reduce((s,r)=>s+num(r.duration_minutes),0):null;
  const durationComplete=selected.length>0&&knownDuration.length===selected.length;
  const setCoverage=sets?selected.filter(workout=>sets.some(set=>set.workout_source_record_id===workout.source_record_id)).length:null;
  const setComplete=sets!==null&&setCoverage===selected.length;
  return {available:true,sessions,sets:sets?.length??null,minutes:durationComplete?recordedMinutes:null,recordedMinutes,durationCoverage:knownDuration.length,durationTotal:selected.length,durationComplete,setCoverage,setTotal:selected.length,setComplete,points,groups:[...new Set(exercises.map(e=>normalizeMuscleGroup(e.muscle_group)))],rows:selected};
}
export function hydrationSummary(data,status,bounds){
  const timeline=diaryHydration(data,status),rows=timeline.rows.filter(r=>inside(r.date,bounds));
  if(!timeline.available)return {available:false,mean:null,days:null,rows:[],conflicts:[],origins:[]};
  const rowDates=new Set(rows.map(r=>r.date)),origins=[...new Set(rows.map(r=>norm(r.source)))];
  if((data.nutrition||[]).some(r=>rowDates.has(day(r.nutrition_date))&&num(r.water_ml)>0&&!norm(r.source)))origins.push(null);
  return {available:true,partial:timeline.partial,mean:mean(rows.map(r=>r.value)),days:rows.length,intervalDays:days(bounds.start,bounds.end),rows,conflicts:timeline.conflicts.filter(r=>inside(r.date,bounds)),origins};
}
export function nutritionSummary(data,status,bounds){
  if(!ready(status,'nutrition'))return {available:false,days:null,means:{},counts:{},rows:[],origins:[]};
  const rows=uniqueDates((data.nutrition||[]).filter(r=>inside(r.nutrition_date,bounds)),'nutrition_date');
  const fields=['calories_kcal','protein_g','carbs_g','fat_g','fiber_g','water_ml'],means={},counts={};
  const waterConflicts=reviewedWaterConflictDates(ready(status,'sourceMetrics')?data.sourceMetrics:[]);
  for(const k of fields){
    const eligible=k==='water_ml'?rows.filter(row=>!waterConflicts.has(day(row.nutrition_date))):rows;
    const values=eligible.map(r=>num(r[k])).filter(v=>v!=null);means[k]=mean(values);counts[k]=values.length;
  }
  if(ready(status,'waterEntries')&&data.waterEntries?.length){
    const water=hydrationSummary(data,status,bounds);
    means.water_ml=water.mean;counts.water_ml=water.days??0;
  }
  return {available:true,days:rows.length,intervalDays:days(bounds.start,bounds.end),means,counts,rows,origins:[...new Set(rows.map(r=>norm(r.source)))]};
}
export function polarTrainingSummary(data,status,bounds){
  if(!ready(status,'polarSessions'))return {available:false,rows:[],points:[]};
  const rows=ordered((data.polarSessions||[]).filter(r=>inside(r.workout_date,bounds)),'workout_date'),dates=new Map();
  for(const r of rows){const d=day(r.workout_date);if(!dates.has(d))dates.set(d,[]);dates.get(d).push(r);}
  const points=[...dates].filter(([,list])=>list.every(r=>num(r.duration_minutes)!=null)).map(([date,list])=>({date,value:list.reduce((s,r)=>s+num(r.duration_minutes),0),cohort:'polar-recorded-duration'}));
  const labels=friendlyPolarSources(data);
  return {available:true,rows:rows.map(r=>({...r,displaySource:labels.get(r.source_name)||r.source_name})),points};
}
export function segmentalReport(data,status,bounds,source='all',selectedRegion='right_arm',kind='lean'){
  if(!ready(status,'segmental'))return {available:false,reason:'unavailable',origins:[],rows:[],parts:[],points:[]};
  const rows=ordered((data.segmental||[]).filter(r=>inside(r.measured_at,bounds)),'measured_at');
  const identity=r=>segmentIdentity(r,ready(status,'body')?data.body||[]:[]);
  const origins=[...new Map(rows.map(r=>[identity(r).key,identity(r).label])).entries()].filter(([k])=>k);
  const selection=origins.some(([k])=>k===source)?source:'all',selected=selection==='all'?rows:rows.filter(r=>identity(r).key===selection);
  const pair=measurementPair(selected,r=>identity(r).key);
  if(pair.available&&!ready(status,'body')&&(!pair.latest.device_name||!pair.previous.device_name)){pair.available=false;pair.reason='unavailable_context';}
  const region=segments.some(([k])=>k===selectedRegion)?selectedRegion:'right_arm',metric=['lean','fat'].includes(kind)?kind:'lean',field=`${metric}_${region}_kg`;
  const parts=segments.map(([key,label,trainingRegion])=>({key,label,trainingRegion,current:num(pair.latest?.[`lean_${key}_kg`]),previous:num(pair.previous?.[`lean_${key}_kg`]),fat:num(pair.latest?.[`fat_${key}_kg`]),previousFat:num(pair.previous?.[`fat_${key}_kg`]),delta:pair.available?difference(pair.latest[`lean_${key}_kg`],pair.previous[`lean_${key}_kg`]):null,fatDelta:pair.available?difference(pair.latest[`fat_${key}_kg`],pair.previous[`fat_${key}_kg`]):null}));
  const regionKey=segments.find(([k])=>k===region)?.[2];
  const interval=pair.available?{start:addDays(pair.start,1),end:pair.end}:null;
  const intervalDays=interval?days(interval.start,interval.end):null;
  const previousInterval=intervalDays?{start:addDays(interval.start,-intervalDays),end:addDays(interval.start,-1)}:null;
  return {...pair,origins,selection,region,metric,parts,interval,previousInterval,training:interval?trainingSummary(data,status,interval,regionKey):null,previousTraining:previousInterval?trainingSummary(data,status,previousInterval,regionKey):null,nutrition:interval?nutritionSummary(data,status,interval):null,points:ordered(uniqueDates(selected,'measured_at'),'measured_at').filter(r=>num(r[field])!=null).map(r=>({date:day(r.measured_at),value:num(r[field]),cohort:identity(r).key,context:identity(r).label}))};
}
export function laboratoryReport(data,status,bounds,requested=null){
  if(!ready(status,'labs'))return {available:false,groups:[],rows:[],points:[],comparisons:[]};
  const evidenceRows=(data.labs||[]).filter(r=>validDay(r.collection_date)&&day(r.collection_date)<=bounds.end);
  const groups=labGroups(evidenceRows.filter(r=>inside(r.collection_date,bounds)),evidenceRows);
  const history=new Map(labGroups(evidenceRows).map(g=>[g.key,g]));
  const preferred=labHighlights.map(label=>groups.find(g=>g.key===norm(label))).filter(Boolean);
  const group=groups.find(g=>g.key===requested)||preferred[0]||groups[0];
  function comparison(g){
    const date=day(g.rows.at(-1)?.collection_date),latest=g.rows.filter(r=>day(r.collection_date)===date);
    const full=history.get(g.key)||g,current=latest.length===1&&!full.identityConflicts?.has(latest[0])?latest[0]:null;
    // Compare only with the immediately preceding collection. An intervening
    // note, conflict or incompatible report must never be skipped for an older
    // result that would happen to produce a numerical delta.
    const priorDate=day(full.rows.filter(r=>day(r.collection_date)<date).at(-1)?.collection_date);
    const previousRows=priorDate?full.rows.filter(r=>day(r.collection_date)===priorDate):[];
    const previous=previousRows.length===1&&!full.identityConflicts?.has(previousRows[0])?previousRows[0]:null;
    const compared=compareLabResults(current,previous,{ambiguous:latest.length!==1||previousRows.length>1||[...latest,...previousRows].some(row=>full.identityConflicts?.has(row))});
    const reason=({comparable:'comparable',ambiguous_collection:'ambiguous',no_previous:'single',non_exact_value:'non_exact',unknown_method:'unknown_method'})[compared.comparisonReason]||'incompatible';
    return {group:g,history:full,current,latestRows:latest,previous,previousRows,previousDate:priorDate||null,...compared,reason,baselineOutsideWindow:Boolean(priorDate&&bounds.start&&priorDate<bounds.start)};
  }
  const selected=group?comparison(group):null,cohorts=group?labCohorts(group):[],unit=String(selected?.current?.unit||cohorts[0]?.unit||'');
  const points=cohorts.filter(c=>c.unit===unit).flatMap(labCohortPoints).sort((a,b)=>a.date.localeCompare(b.date));
  const display=[...preferred,...groups.filter(g=>!preferred.includes(g))];
  return {available:true,groups,selected,unit,points,rows:group?.rows||[],comparisons:display.map(comparison)};
}
export function recoveryReport(data,status,bounds,requested=null){
  if(!ready(status,'sourceMetrics'))return {available:false,series:[],points:[]};
  const buckets=new Map(),labels=friendlyPolarSources(data);
  const supported=new Set(['sleep_duration_h','resting_heart_rate_bpm','hrv_sdnn_ms','steps']);
  for(const row of data.sourceMetrics||[]){
    if(!supported.has(row.metric_type)||!['candidate','held'].includes(norm(row.canonical_status))||num(row.value)==null||!inside(row.metric_date,bounds)||!row.unit||!row.source_name)continue;
    const key=JSON.stringify([row.metric_type,row.source_family,row.source_name,row.unit]);
    if(!buckets.has(key))buckets.set(key,{key,metric:row.metric_type,label:labels.get(row.source_name)||row.source_name,unit:row.unit,rows:[]});buckets.get(key).rows.push(row);
  }
  const series=[...buckets.values()].map(s=>({...s,reviewRows:s.metric==='steps'?s.rows.filter(row=>stepCountReview(row.value).reason):[],points:ordered(uniqueDates(s.rows,'metric_date'),'metric_date').filter(row=>s.metric!=='steps'||!stepCountReview(row.value).reason).map(r=>({date:day(r.metric_date),value:num(r.value),cohort:s.key,context:s.label}))})).sort((a,b)=>(a.metric==='sleep_duration_h'?-1:0)-(b.metric==='sleep_duration_h'?-1:0)||a.key.localeCompare(b.key));
  const selected=series.find(s=>s.key===requested)||series[0];
  return {available:true,series,selected,points:selected?.points||[]};
}
function selectedNutritionSummary(data,status,bounds,requested,today){
  const n=nutritionPeriodModel(data,status,bounds,{reportNutritionSource:requested},today);
  return {...n,days:n.available?n.closedRows.length:null,intervalDays:days(bounds.start,bounds.end),origins:n.source?[n.source.key]:[]};
}
export function usefulReports(data={},status={},ui={},today=localHealthDay()){
  const period=['30','90','365','all'].includes(ui.analysisPeriod)?ui.analysisPeriod:'90',windows=reportBounds(period,today);
  if(period==='all'){
    const dates=[['body','measured_at'],['segmental','measured_at'],['labs','collection_date'],['workouts','workout_date'],['polarSessions','workout_date'],['nutrition','nutrition_date'],['sourceMetrics','metric_date'],['waterEntries','entry_date']].flatMap(([key,dateKey])=>ready(status,key)?(data[key]||[]).map(r=>validDay(r[dateKey])).filter(d=>d&&d<=today):[]).sort();
    windows.current.start=dates[0]||today;
  }
  const bounds=windows.current,body=compositionReport(data,status,bounds,ui.reportBodySource),segmental=segmentalReport(data,status,bounds,ui.reportSegmentSource,ui.reportRegion,ui.reportSegmentMetric),labs=laboratoryReport(data,status,bounds,ui.reportLabMarker),training=trainingSummary(data,status,bounds),nutrition=selectedNutritionSummary(data,status,bounds,ui.homeNutritionSource||ui.reportNutritionSource,today),recovery=recoveryReport(data,status,bounds,ui.reportRecoverySource);
  const hydration=hydrationSummary(data,status,bounds);
  const prior=windows.previous?{training:trainingSummary(data,status,windows.previous),nutrition:selectedNutritionSummary(data,status,windows.previous,nutrition.source?.key||nutrition.requestedSource||'__no_selected_origin__',today),hydration:hydrationSummary(data,status,windows.previous),recovery:recoveryReport(data,status,windows.previous,recovery.selected?.key)}:null;
  // A prior device is never substituted for the selected current device.
  if(prior?.recovery.selected?.key!==recovery.selected?.key&&prior?.recovery)prior.recovery={...prior.recovery,selected:null,points:[]};
  const sourcesMatch=!nutrition.unknownRows&&!prior?.nutrition.unknownRows&&nutrition.origins.length===1&&nutrition.origins[0]&&prior?.nutrition.origins.length===1&&nutrition.origins[0]===prior.nutrition.origins[0];
  const waterSourcesMatch=!hydration.partial&&!prior?.hydration.partial&&hydration.origins.length===1&&hydration.origins[0]&&prior?.hydration.origins.length===1&&hydration.origins[0]===prior.hydration.origins[0];
  return {period,today,...windows,body,segmental,labs,training,polar:polarTrainingSummary(data,status,bounds),nutrition,hydration,recovery,prior,nutritionComparable:Boolean(sourcesMatch),hydrationComparable:Boolean(waterSourcesMatch),lastNutrition:nutritionPeriodModel(data,status,{end:today},{reportNutritionSource:nutrition.source?.key||nutrition.requestedSource||'__no_selected_origin__'},today).latest?.date||null,lastWorkout:ordered(ready(status,'workouts')?(data.workouts||[]).filter(r=>r.is_canonical===true&&r.record_status!=='quarantined'):[],'workout_date').at(-1)?.workout_date||null};
}
