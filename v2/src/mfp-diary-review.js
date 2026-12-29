import {isAutoExportNutrition} from './health-auto-export-data.js';
import {originalMyFitnessPalWater} from './water-source-review.js';

const file='MyFitnessPal · diário autenticado';
const bridges=['Apple Saúde · MyFitnessPal','Apple Saúde · Origem não informada pelo Saúde'];
const legacy='MyFitnessPal via Apple Health';
const macros=new Map([
  ['dietary_energy_kcal','calories_kcal'],['dietary_protein_g','protein_g'],
  ['dietary_carbs_g','carbs_g'],['dietary_carbohydrates_g','carbs_g'],
  ['dietary_fat_g','fat_g'],['dietary_fiber_g','fiber_g']
]);
const observed=value=>['number','string'].includes(typeof value)&&String(value).trim()!==''&&
  Number.isFinite(Number(value))&&Number(value)>=0;
const hasTotals=row=>observed(row.calories_kcal)&&observed(row.protein_g);
const mirror=row=>isAutoExportNutrition(row)&&bridges.some(source=>row.source===source+' (Health Auto Export)');
const mirroredMetric=row=>['canonical','candidate'].includes(row.canonical_status)&&(
  row.source_family==='health_auto_export'&&bridges.includes(row.source_name)&&
    row.confidence==='authenticated_auto_export'&&String(row.source_record_id).startsWith('health_auto_export:')||
  row.source_family==='myfitnesspal'&&row.source_name===legacy&&
    row.source_record_id==='apple_mfp:'+row.metric_date+':'+row.metric_type
);
const authenticated=row=>row.source==='MyFitnessPal export'&&row.confidence==='high'&&row.source_file===file&&
  /^\d{4}-\d\d-\d\d$/.test(row.nutrition_date)&&row.source_record_id==='mfp:'+row.nutrition_date;

// Only a mirror of an earlier day can be displaced by a closed diary.
export const needsDiaryReview=(rows,today)=>rows.some(row=>
  row.metric_date<today&&macros.has(row.metric_type)&&mirroredMetric(row));

// Read projection only. Closing the original diary supersedes its Apple
// mirror. An open snapshot instead yields to the next authenticated sync.
// The raw responses and the separately fetched structured backup are intact.
export function reviewMfpDiary(rows,today){
  const closed=new Map(),synced=new Set();
  for(const row of rows){
    const date=row.nutrition_date;
    if(mirror(row)&&hasTotals(row))synced.add(date);
    if(authenticated(row)&&date<today&&row.known_partial===false&&hasTotals(row))closed.set(date,row);
  }
  const nutrition=[];
  for(const row of rows){
    const date=row.nutrition_date;
    if(closed.has(date)&&mirror(row))continue;
    if(authenticated(row)){
      if(row.known_partial===true&&synced.has(date))continue;
      // A correction only applies to an existing authenticated water record.
      // Never expose the same drink as a second, standalone daily total.
      if(row.water_ml!=null){nutrition.push({...row,water_ml:null});continue;}
    }
    nutrition.push(row);
  }
  function metrics(source){
    if(!closed.size)return source;
    const result=[];
    for(const row of source){
      const day=closed.get(row.metric_date);
      if(day){
        const field=macros.get(row.metric_type);
        if(field&&observed(day[field])&&mirroredMetric(row))continue;
        const water=Number(day.water_ml);
        if(originalMyFitnessPalWater(row)&&observed(day.water_ml)&&Number.isInteger(water)&&water>0&&water<=100000){
          result.push({...row,value:water,source_file:day.source_file,known_partial:false,
            updated_at:day.created_at||row.updated_at,reviewed_from:day.source_record_id});
          continue;
        }
      }
      result.push(row);
    }
    return result;
  }
  return {nutrition,metrics};
}
