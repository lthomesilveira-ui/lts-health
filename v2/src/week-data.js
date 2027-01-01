import {documentedNutritionPlanProjection} from './documented-nutrition-plan.js';
import {mealFields} from './native-meal-model.js';
import {fixtureMode,sb,state} from './core.js';
import {waterScope} from './native-water-model.js';
import {needsDiaryReview,reviewMfpDiary} from './mfp-diary-review.js';
import {calendar,localDay,metrics,shift,currentPolarTotals,intradayEnergy} from './week-model.js';

const projection={
  goals:['health_personal_goals','effective_from','effective_from,calories_kcal,protein_g,carbs_g,fat_g,fiber_g,water_ml,notes'],
  nutritionPlans:['health_documents','document_date',documentedNutritionPlanProjection],
  meals:['health_nutrition_meals','meal_date','source_record_id,meal_date,meal_name,calories_kcal,protein_g,carbs_g,fat_g,fiber_g,source,record_status'],
  mealEntries:['health_meal_diary','entry_date',mealFields],
  waterEntries:['health_water_diary','entry_date','entry_id,entry_date,kind,volume_ml,created_at'],
  workouts:['health_workouts','workout_date','source_record_id,workout_date,workout_type,location,reported_start_clock:source_payload->>reported_start_clock,is_canonical,record_status,created_at,source,calories_kcal,heart_rate_avg,heart_rate_max,raw_exercises,measurement_issue_reported:source_payload->measurement_issue_reported,polar_measurement_issue_reported:source_payload->polar->measurement_issue_reported,polar_reliability:source_payload->>polar_reliability,energy_kind:source_payload->>energy_kind'],
  exercises:['health_workout_exercises','workout_date','source_record_id,workout_source_record_id,workout_date,order_index,exercise,machine,muscle_group,source,notes,source_text,primary_group:source_payload->>primary_muscle_group,secondary_groups:source_payload->secondary_muscle_groups,variation:source_payload->>variation,variant:source_payload->>variant'],
  sets:['health_workout_sets','workout_date','source_record_id,workout_source_record_id,exercise_source_record_id,workout_date,set_index,phase,weight,weight_unit,weight_is_approximate:source_payload->weight_approximate,reps_numeric,reps_raw,failure,near_failure,technique,notes,source,source_text,side:source_payload->>side,both_sides:source_payload->both_sides,reps_convention:source_payload->>reps_convention,load_convention:source_payload->>load_convention,rir:source_payload->rir,rir_min:source_payload->rir_min,rir_max:source_payload->rir_max,rest_seconds:source_payload->rest_seconds,rest_pause_seconds:source_payload->rest_pause_seconds'],
  nutrition:['health_daily_nutrition','nutrition_date','source_record_id,nutrition_date,source,source_file,confidence,calories_kcal,protein_g,water_ml,created_at,known_partial:source_payload->partial_day'],
  body:['health_body_composition','measured_at','source_record_id,measured_at,weight_kg,bmr_kcal,skeletal_muscle_mass_kg,fat_mass_kg,body_fat_pct,source,device:source_payload->>device,conditions:source_payload->measurement_conditions'],
  lastLab:['health_lab_results','collection_date','collection_date'],
  labs:['health_lab_results','collection_date','source_record_id,collection_date,biomarker,result_raw,result_numeric,unit,reference_range,laboratory'],
  evidence:['health_workout_source_evidence','workout_date','source_record_id,workout_source_record_id,workout_date,source_family,evidence_kind,evidence_status,field_names,source_name']
};
let active=null,epoch=0;
// Re-read only the diary that changed. No full dashboard refresh, stale
// pre-save read or loading flash while verifying a confirmed operation.
export function recheckWeekDiary(key,owner){
  if(state.week?.owner===owner)return active?.recheck(key);
}
export async function primeWeek(){
  if(fixtureMode||location.search||history.state?.week?.pane)return;
  let route=location.hash.slice(1);
  try{route=route||localStorage.getItem('lts-health-v2-route')||'hoje';}catch{return;}
  if(route!=='hoje')return;
  const startEpoch=epoch;
  const {data}=await sb.auth.getSession();
  if(startEpoch!==epoch||state.session||active||!data.session?.user?.id)return;
  await loadWeek(null,'7',{owner:data.session.user.id});
}
export function clearWeek(){epoch++;active=null;state.week=null;state.ui.diaryDay=null;state.ui.weekPane=null;state.ui.weekPeriod='7';}
export async function loadWeek(redraw,period='7',{refresh=false,consult=false,session=false,owner=state.session?.user?.id}={}){
  if(!owner)return;
  // Keep yesterday instant. Older diary dates use a bounded window around
  // the chosen day, never a multi-year fetch or a stale response from today.
  const current=localDay(),selection=state.ui.diaryDay;
  const today=selection&&selection<shift(current,-28)?selection:current;
  const cal=calendar(period,today),start=[cal.previousBounds.start,shift(today,-28)].sort()[0];
  const scope=waterScope(location.search);
  const signature=[owner,start,today,consult,scope].join('/');
  if(active?.signature===signature&&!refresh){
    if(redraw){active.redraw=redraw;redraw();}
    return session?active.expand():active.done;
  }
  const old=state.week;
  const store={owner,signature,diaryBounds:{start,end:today},data:{},status:{},readAt:{}};
  // Keep the last good result visible during the same account/window refresh.
  if(old?.signature===signature){Object.assign(store.data,old.data);Object.assign(store.readAt,old.readAt);}
  state.week=store;
  const task={signature,redraw,done:null};active=task;
  const valid=()=>state.week===store&&(!state.session||state.session.user?.id===owner);
  let review;
  const diaryMetrics=['energy','protein','water'];
  const revisions=new Map();
  // A suspended iPhone tab can resume on another local day. Rebuild the
  // window in that case, otherwise the old upper bound excludes new entries.
  task.recheck=key=>localDay()===current?read(key,false,true,true):
    loadWeek(task.redraw,period,{consult,session,owner});
  async function read(key,allDates=false,retry=true,background=false){
    const revision=Symbol();
    revisions.set(key,revision);
    const current=()=>valid()&&revisions.get(key)===revision;
    const type=metrics[key]?.[1];
    const [table,date,fields]=type?['health_source_daily_metrics','metric_date','source_record_id,metric_date,metric_type,value,unit,source_name,source_family,confidence,canonical_status,updated_at,source_file,known_partial:source_payload->partial_day,nutrition_review:source_payload->nutrition_review'+(key==='total'?',flow_sync:source_payload->>flow_last_sync,report_closed:source_payload->report_date_closed,components_summed:source_payload->components_summed,flow_date:source_payload->>local_date':'')]:projection[key];
    if(!allDates&&!(background&&store.status[key]==='ready'))store.status[key]='loading';
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
    try{
      let rows=[];
      // Publish only a complete response.
        for(let from=0;;from+=1000){
          let q=sb.from(table).select(fields).lte(date,today);
          if(!allDates&&!['body','labs','lastLab','goals','nutritionPlans'].includes(key))q=q.gte(date,start);
          if(key==='nutritionPlans')q=q.eq('document_type','nutrition_plan');
          if(key==='goals')q=q.eq('user_id',owner);
          if(key==='waterEntries')q=q.eq('scope',scope).eq('user_id',owner);
          if(key==='mealEntries')q=q.eq('user_id',owner);
          if(key==='water')q=q.in('metric_type',['dietary_water_ml','dietary_water_source_total_ml']);
          else if(key==='total')q=q.in('metric_type',[type,intradayEnergy]);
          else if(type)q=q.eq('metric_type',type);
          if(key==='workouts')q=q.eq('is_canonical',true);
          q=q.order(date,{ascending:false});
          if(key!=='goals'&&key!=='lastLab')q=q.order(['waterEntries','mealEntries'].includes(key)?'entry_id':'source_record_id');
          const {data,error}=await q.range(from,key==='lastLab'?0:from+999).abortSignal(controller.signal);
          if(!current())return;
          if(error)throw error;
          if(!Array.isArray(data))throw new Error('invalid_week_response');
          rows.push(...data);
          if(key==='lastLab'||data.length<1000)break;
        }
      if(key==='total')rows=currentPolarTotals(rows,localDay());
      // A redraw follows each request. Keep the requests parallel, but do
      // not publish an Apple mirror while its original is still loading.
      if(!review&&(key==='energy'||key==='protein')&&needsDiaryReview(rows,today)){
        await jobs.nutrition;
        if(!current())return;
      }
      if(key==='nutrition'){
        review=reviewMfpDiary(rows,today);
        for(const k of diaryMetrics)if(store.status[k]==='ready')store.data[k]=review.metrics(store.data[k]);
        store.data[key]=review.nutrition;
      }else if(!review&&(key==='energy'||key==='protein')&&store.status.nutrition==='error'&&store.data.nutrition){
        // Same account/window only. Suppress known copies without ever
        // promoting the failed diary's old totals to fresh observations.
        store.data[key]=reviewMfpDiary(store.data.nutrition,today).metrics(rows);
      }else store.data[key]=review&&diaryMetrics.includes(key)?review.metrics(rows):rows;
      store.status[key]='ready';store.readAt[key]=new Date().toISOString();
    }catch(err){
      if(!current())return;
      if(retry&&['waterEntries','water','nutrition'].includes(key)){
        // Retry the complete read once, with a fresh timeout and no partial pages.
        clearTimeout(timer);
        await new Promise(resolve=>setTimeout(resolve,300));
        if(current())return read(key,allDates,false,background);
        return;
      }
      console.warn('weekly_read_failed',key,err?.code||err?.name);
      if(allDates)store.historyFailed=true;else store.status[key]='error';
    }
    finally{clearTimeout(timer);if(current())task.redraw?.();}
  }
  const keys=['energy','protein','water','goals','nutritionPlans','waterEntries','mealEntries','workouts','exercises','sets','nutrition','total','active','sleep','evidence','body',...(consult?['labs']:['lastLab'])];
  // Keep the live week visible. Fetch older comparable sets once, only
  // when opening a session. Do not reload unrelated domains on navigation.
  const trainingKeys=['workouts','exercises','sets'];
  const jobs=Object.fromEntries(keys.map(key=>[key,read(key)]));
  // The selected day may have MFP meals only. Read the bounded window
  // independently of the native diary, including today and past day details.
  jobs.meals=read('meals');
  task.done=Promise.all(Object.values(jobs));
  task.expand=()=>task.expansion??=(async()=>{
    store.historyLoading=true;task.redraw?.();
    await Promise.all(trainingKeys.map(k=>jobs[k]));
    if(!valid())return;
    await Promise.all(trainingKeys.map(k=>read(k,true)));
    if(valid()){store.historyLoading=false;task.redraw?.();}
  })();
  task.redraw?.();await (session?task.expand():task.done);
}
