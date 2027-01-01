import {canonicalTakeoutWater,originalMyFitnessPalWater,reviewedWaterConflictDates} from './water-source-review.js';
// Imported daily totals and native consumption events are independent.
export function manualWaterDay(rows=[],date){
 const unique=new Map();
 for(const row of rows){
  if(row.entry_date!==date||!row.entry_id||!['drink','use_manual','use_imported'].includes(row.kind))continue;
  unique.set(row.entry_id,row);
 }
 const all=[...unique.values()].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))||b.entry_id.localeCompare(a.entry_id));
 const drinks=all.filter(r=>r.kind==='drink'&&Number.isInteger(r.volume_ml)&&r.volume_ml>0);
 const decision=all.find(r=>r.kind!=='drink')?.kind||null;
 return {drinks,total:drinks.reduce((sum,r)=>sum+r.volume_ml,0),decision,updated:drinks[0]?.created_at};
}
export function resolveWaterDay(rows,date,imported,importedPresent=!!imported){
 const manual=manualWaterDay(rows,date);
 if(!manual.drinks.length)return {point:imported,manual,needsReview:false,imported,overlap:importedPresent};
 const needsReview=importedPresent&&!manual.decision;
 if(needsReview)return {point:{date,ambiguous:true},manual,needsReview,imported,overlap:importedPresent};
 if(importedPresent&&manual.decision==='use_imported')return {point:imported||{date,ambiguous:true},manual,needsReview:false,imported,overlap:importedPresent};
 return {point:{date,value:manual.total,source:'LTS Health',cohort:'lts-health-native-water',updated:manual.updated},manual,needsReview:false,imported,overlap:importedPresent};
}
export function waterVolume(raw){
 const value=typeof raw==='number'?raw:Number(String(raw).trim());
 if(!Number.isInteger(value)||value<1||value>100000)throw new Error('invalid_volume');
 return value;
}

// Only consecutive native drinks count. Imported daily totals and source
// selections aren't taps. A correction to zero is an undo, not a new drink.
export function repeatsLastDrink(entries,volume,now=Date.now()){
 let last=null,latest=-Infinity;
 for(const row of entries||[]){
  if(row.kind!=='drink'||!(row.volume_ml>0))continue;
  const time=Date.parse(row.created_at);
  if(time>latest){latest=time;last=row;}
 }
 return last?.volume_ml===volume&&now>=latest&&now-latest<60000;
}

export function waterScope(search=''){
 const token=new URLSearchParams(search).get('water-test');
 return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(token||'')?'qa-'+token:'live';
}

// Only dates with active native events override an earlier report. Reuse
// the same source choice everywhere, without altering the imported evidence.
export function waterDiaryDays(data,status){
 const result=new Map();
 if(status.waterEntries!=='ready'||!data.waterEntries?.length)return result;
 const grouped=new Map();
 for(const entry of data.waterEntries){
  if(!grouped.has(entry.entry_date))grouped.set(entry.entry_date,[]);
  grouped.get(entry.entry_date).push(entry);
 }
 const active=new Map([...grouped].filter(([date,entries])=>manualWaterDay(entries,date).drinks.length));
 if(!active.size)return result;
 const metrics=status.sourceMetrics==='ready'?data.sourceMetrics||[]:[];
 const nutrition=status.nutrition==='ready'?data.nutrition||[]:[];
 const incomplete=status.sourceMetrics!=='ready'||status.nutrition!=='ready';
 const conflicts=reviewedWaterConflictDates(metrics),observed=new Set(),imports=new Map();
 function observe(date,value,source,updated,partial,identity){
  if(!imports.has(date))imports.set(date,new Map());
  imports.get(date).set(identity+":"+Number(value),{date,value:Number(value),source,updated,partial:partial===true,cohort:identity});
 }
 for(const row of metrics){
  const date=row.metric_date;
  if(!active.has(date)||!['dietary_water_ml','dietary_water_source_total_ml'].includes(row.metric_type)||!(Number(row.value)>0))continue;
  observed.add(date);
  if(row.metric_type!=='dietary_water_ml'||row.unit!=='mL'||row.canonical_status!=='canonical'||Number(row.value)>100000||!row.source_name)continue;
  const confirmed=row.source_family==='myfitnesspal'&&row.source_name==='MyFitnessPal'&&row.confidence==='user_confirmed'&&row.source_record_id==='mfp-water:'+date;
  const iphone=row.source_family==='health_auto_export'&&row.confidence==='authenticated_auto_export'&&String(row.source_record_id).startsWith('health_auto_export:');
  if(!confirmed&&!iphone&&!originalMyFitnessPalWater(row)&&!canonicalTakeoutWater(row))continue;
  observe(date,row.value,row.source_name,row.updated_at,row.known_partial,JSON.stringify([row.source_family,row.source_name,'canonical','mL']));
 }
 for(const row of nutrition){
  const date=row.nutrition_date;
  if(!active.has(date)||!(Number(row.water_ml)>0))continue;
  observed.add(date);
  if(!row.source||row.source.includes('|')||Number(row.water_ml)>100000)continue;
  observe(date,row.water_ml,row.source,row.created_at,row.known_partial,JSON.stringify(['nutrition',row.source,'mL']));
 }
 for(const [date,entries] of active){
  const candidates=Array.from(imports.get(date)?.values()||[]);
  const imported=conflicts.has(date)||new Set(candidates.map(r=>r.value)).size>1?{date,ambiguous:true}:candidates[0];
  const overlap=observed.has(date);
  const choice=resolveWaterDay(entries,date,imported,overlap);
  // Never silently replace a previously selected, temporarily unreadable
  // imported total with native intake.
  if(!overlap&&incomplete&&choice.manual.decision==='use_imported')choice.point={date,ambiguous:true};
  result.set(date,{...choice.point,incomplete,manual:choice.manual,needsReview:choice.needsReview,imported,overlap});
 }
 return result;
}

// Convert a reconciled date to the presentation shape used by the three
// historical charts. Never inject observations into nutrition or a source.
export function waterObservations(original,data,status,today,bounds){
 const dates=waterDiaryDays(data,status);
 if(!dates.size)return original;
 const rows=original.filter(row=>!dates.has(row.date));
 for(const [date,point] of dates){
  if(date>today||bounds&&(date<bounds.start||date>bounds.end)||point.value==null)continue;
  const knownPartial=point.incomplete||point.partial===true;
  const selected=point.manual.decision==='use_imported'&&point.overlap
   ?original.find(o=>o.date===date&&o.label===point.source&&o.status==='canonical'&&Number(o.value??o.values?.value)===point.value)
   :null;
  const key=selected?.key||selected?.originKey||JSON.stringify(['waterEntries',point.source,'canonical','ml']);
  rows.push({...selected,date,key,originKey:key,label:point.source,domain:selected?.domain||'waterEntries',
   status:'canonical',unit:'ml',displayUnit:'mL',value:point.value,values:{value:point.value},receivedAt:point.updated,
   hasReceivedValue:true,receivedValue:point.value,receivedRaw:point.value,knownPartial,partial:knownPartial||date===today,
   excludeFromClosedMeans:knownPartial,waterConflict:knownPartial});
 }
 return rows;
}

// The default mixed-period view is a sequence of daily totals, not a
// device/source cohort. Keep each original series independently selectable.
export const dailyWaterSource={key:'water-by-day',label:'Health e importações · uma fonte por dia'};
export function mixedWaterObservations(observations,bounds){
 if(!observations.some(row=>row.domain==='waterEntries'&&row.date>=bounds.start&&row.date<=bounds.end))return [];
 const groups=new Map();
 for(const row of observations){
  const value=row.value??row.values?.value;
  if(row.status!=='canonical'||!(value>0&&value<=100000)||row.waterConflict||row.excludeFromClosedMeans)continue;
  if(!groups.has(row.date))groups.set(row.date,[]);
  groups.get(row.date).push(row);
 }
 const daily=[];
 for(const group of groups.values()){
  // No aggregation or arbitration between competing import channels.
  if(new Set(group.map(row=>row.value??row.values?.value)).size!==1||new Set(group.map(row=>row.key)).size!==group.length)continue;
  const row=group[0];
  daily.push({...row,...dailyWaterSource,domain:'dailyWater',sourceFamily:null,dailySource:row.label,cohort:row.key});
 }
 const visible=daily.filter(row=>row.date>=bounds.start&&row.date<=bounds.end);
 if(!visible.some(row=>row.dailySource==='LTS Health')||!visible.some(row=>row.dailySource!=='LTS Health'))return [];
 return daily;
}

// Calendar dates are stored directly. created_at remains the server's audit
// timestamp; it is never used as a proxy for the user's day of consumption.
export function waterDate(date,today){
 if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||date<'0001-01-01'||date>today||
    !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw new Error('invalid_date');
 return date;
}
