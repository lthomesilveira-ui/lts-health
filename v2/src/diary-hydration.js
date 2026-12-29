import {hydrationModel} from './hydration.js';
import {waterDiaryDays} from './native-water-model.js';

// Reconciliation affects presentation only. If a competing import failed,
// keep only the independent diary reading and label it provisional.
export function diaryHydration(data,status){
 const importsReady=status.sourceMetrics==='ready'&&status.nutrition==='ready';
 const diary=waterDiaryDays(data,status);
 const partial=!importsReady||Boolean(status.waterEntries&&status.waterEntries!=='ready');
 // A synthetic food summary is not another imported water total.
 const nutrition=(data.nutrition||[]).filter(row=>!String(row.source_record_id).startsWith('native-food:'));
 const imported=importsReady?hydrationModel({...data,nutrition}):{rows:[],conflicts:[]};
 const rows=imported.rows.filter(r=>!diary.has(r.date));
 const conflicts=imported.conflicts.filter(r=>!diary.has(r.date));
 for(const [date,point] of diary){
  if(point.value==null)conflicts.push({date,count:2,needsReview:point.needsReview});
  else rows.push({date,value:point.value,source:point.source,native:point.cohort==='lts-health-native-water',partial:point.incomplete||point.partial===true});
 }
 rows.sort((a,b)=>a.date.localeCompare(b.date));
 conflicts.sort((a,b)=>a.date.localeCompare(b.date));
 return {rows,conflicts,partial,available:(importsReady&&status.waterEntries!=='error')||diary.size>0};
}
