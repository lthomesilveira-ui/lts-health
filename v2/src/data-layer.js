import {intervalRecord} from './protocol-dates.js';
import {sb,state,fixtureMode,fixtureError,fixtureData} from './core.js';
import {stableAppleMetricTypes,isAppleSource,isAppleActivitySummarySource,isMyFitnessPalViaApple} from './source-status.js';
import {visibleWorkoutEvidence,decorateWorkoutProvenance} from './workout-evidence.js';
import {nutritionWithAutoExport} from './health-auto-export-data.js';
import {reviewMfpDiary} from './mfp-diary-review.js';
import {localDay,uniqueSessions,currentPolarTotals} from './week-model.js';
import {trainingPlanProjection,treatmentStatusProjection} from './documented-training-plan.js';
import {bodyOriginalDocumentColumns} from './body-original-link.js';
import {labOriginalColumns,labOriginalDocumentColumns,attachLabOriginals} from './lab-original-link.js';

const initialKeys=['body','segmental','workouts','workoutEvidence','exercises','sets'];
const routeDomains={
  bio:['bodyOriginals'],
  treinos:['trainingPlans','workoutPlans','polarSessions','sourceMetrics'],
  tendencias:['nutrition','meals','sourceMetrics'],
  evolucao:['labs','treatments','regimens','nutrition','meals','sourceMetrics','nutritionPlans','goals','trainingPlans','workoutPlans','polarSessions'],
  analise:['nutrition','metrics','sourceMetrics','labs','treatments','regimens','polarSessions','goals','waterReferences','nutritionPlans'],
  tratamentos:['treatments','regimens','docs','nutritionPlans','treatmentStatuses','protocolIntervals'],
  hoje:['nutrition','meals','metrics','sourceMetrics','labs','docs','uploads','treatments','regimens','goals','waterReferences','nutritionPlans','polarSessions'],
  timeline:['nutrition','activity','metrics','sourceMetrics','labs','docs','treatments'],
  saude:['labs','docs'],
  nutricao:['nutrition','meals','sourceMetrics','goals','waterReferences','nutritionPlans'],
  dados:['nutrition','meals','activity','metrics','sourceMetrics','labs','docs','uploads','previews','quality','treatments','regimens','polarSessions']
};

export async function fetchAll(table,select='*',orderColumn=null,ascending=false,tieBreaker='source_record_id',client=sb,filters={},signal){
  const pageSize=1000,rows=[];
  for(let from=0;;from+=pageSize){
    let q=client.from(table).select(select).range(from,from+pageSize-1);
    for(const [column,value] of Object.entries(filters))q=q.eq(column,value);
    if(orderColumn)q=q.order(orderColumn,{ascending});
    if(tieBreaker&&tieBreaker!==orderColumn)q=q.order(tieBreaker,{ascending:true});
    if(signal&&q.abortSignal)q=q.abortSignal(signal);
    const{data,error}=await q;
    if(error)throw error;
    if(table==='health_water_diary'&&!Array.isArray(data))throw new Error('invalid_water_response');
    const page=data||[];
    rows.push(...page);
    if(page.length<pageSize)break;
  }
  return rows;
}

export function fetchNutritionPlans(client=sb){
  return fetchAll('health_documents','source_record_id,document_date,document_type,source_file,source,checksum,extraction_status,confidence,nutrition_plan:source_payload->nutrition_plan_ui','document_date',false,'source_record_id',client,{document_type:'nutrition_plan'});
}

export async function fetchLaboratoryRows(client=sb){
  const [results,originals]=await Promise.allSettled([
    fetchAll('health_lab_results','id,source_record_id,collection_date,report_date,laboratory,biomarker,result_raw,result_numeric,unit,reference_range,flag,method,numeric_kind:source_payload->>numeric_kind,reference_verification:source_payload->reference_verification,numeric_reading_verification:source_payload->numeric_reading_verification,source,source_file,confidence,notes,'+labOriginalColumns,'collection_date',false,'source_record_id',client),
    fetchAll('health_documents',labOriginalDocumentColumns,'document_date',false,'source_record_id',client,{document_type:'laboratory_report'})
  ]);
  if(results.status==='rejected')throw results.reason;
  return attachLabOriginals(results.value,originals.status==='fulfilled'?originals.value:[],originals.status==='fulfilled');
}

const loaders={
  trainingPlans:()=>fetchAll('health_documents',trainingPlanProjection,'document_date',false,'source_record_id',sb,{document_type:'training_plan'}),
  workoutPlans:()=>fetchAll('health_workout_plans','source_record_id,plan_date,title,location,planned_content,source,status,notes','plan_date',true),
  // Only Protocolos loads the interval. Reduce before entering application state.
  protocolIntervals:async()=>(await fetchAll('health_medication_regimens','source_record_id,frequency_raw,reported_through:source_payload->>reported_through','source_record_id',true)).map(intervalRecord),
  treatmentStatuses:()=>fetchAll('health_documents',treatmentStatusProjection,'document_date',false,'source_record_id',sb,{document_type:'patient_status'}),
  nutritionPlans:()=>fetchNutritionPlans(),
  waterReferences:()=>fetchAll('health_documents','source_record_id,document_date,document_type,source_file,source,checksum,extraction_status,confidence,water_reference:source_payload->water_reference_ui,clinical_baseline:source_payload->clinical_baseline','document_date',false),
  goals:()=>fetchAll('health_personal_goals','effective_from,calories_kcal,protein_g,carbs_g,fat_g,fiber_g,water_ml,notes','effective_from',true,null),
  polarSessions:()=>fetchAll('health_polar_sessions','source_record_id,updated_at,workout_date,recorded_start,session_name,duration_minutes,heart_rate_avg,heart_rate_max,source_name,recorded_stop:source_payload->>recorded_stop,recorded_calories:source_payload->session_calories_kcal','workout_date',false),
  body:()=>fetchAll('health_body_composition','source_record_id,measured_at,weight_kg,skeletal_muscle_mass_kg,fat_mass_kg,body_fat_pct,body_water_l,visceral_fat_level,score,waist_hip_ratio,bmr_kcal,source,source_file,confidence,notes,device_name:source_payload->>device','measured_at',true),
  segmental:()=>fetchAll('health_segmental_composition','source_record_id,measured_at,lean_right_arm_kg,lean_left_arm_kg,lean_trunk_kg,lean_right_leg_kg,lean_left_leg_kg,fat_right_arm_kg,fat_left_arm_kg,fat_trunk_kg,fat_right_leg_kg,fat_left_leg_kg,source,source_file,confidence,notes,body_source_record_id:source_payload->>body_source_record_id','measured_at',true),
  workouts:()=>fetchAll('health_workouts','source_record_id,workout_date,workout_type,location,duration_minutes,calories_kcal,heart_rate_avg,heart_rate_min,heart_rate_max,muscle_groups,sets_by_group,raw_exercises,source,source_file,confidence,notes,record_status,is_canonical,session_comment:source_payload->>user_reported_completion_note,reported_start_clock:source_payload->>reported_start_clock,measurement_issue_reported:source_payload->measurement_issue_reported,polar_measurement_issue_reported:source_payload->polar->measurement_issue_reported,polar_reliability:source_payload->>polar_reliability,documented_energy_kind:source_payload->>energy_kind,documented_duration_kind:source_payload->>duration_kind','workout_date',false),
  workoutEvidence:()=>fetchAll('health_workout_source_evidence','source_record_id,workout_source_record_id,workout_date,source_family,source_name,evidence_kind,evidence_status,field_names,confidence,source_file,notes','workout_date',false),
  exercises:()=>fetchAll('health_workout_exercises','source_record_id,workout_source_record_id,workout_date,order_index,exercise,machine,muscle_group,sets,reps,weight_kg,source_text,source,confidence,notes,primary_group:source_payload->>primary_muscle_group,secondary_groups:source_payload->secondary_muscle_groups,variation:source_payload->>variation,variant:source_payload->>variant','workout_date',false),
  sets:()=>fetchAll('health_workout_sets','source_record_id,workout_source_record_id,exercise_source_record_id,workout_date,exercise_name,exercise_order,set_index,phase,weight,weight_unit,reps_numeric,reps_raw,failure,near_failure,technique,source,confidence,notes,weight_is_approximate:source_payload->weight_approximate,side:source_payload->>side,both_sides:source_payload->both_sides,reps_convention:source_payload->>reps_convention,load_convention:source_payload->>load_convention,rir:source_payload->rir,rir_min:source_payload->rir_min,rir_max:source_payload->rir_max,rest_seconds:source_payload->rest_seconds,rest_pause_seconds:source_payload->rest_pause_seconds','workout_date',false),
  labs:()=>fetchLaboratoryRows(),
  bodyOriginals:()=>fetchAll('health_documents',bodyOriginalDocumentColumns,'document_date',false,'source_record_id',sb,{document_type:'body_composition_report',extraction_status:'validated'}),
  docs:()=>fetchAll('health_documents','source_record_id,document_date,title,document_type,source_file,source,extraction_status,confidence,notes,care_context:source_payload->care_ui','document_date',false),
  treatments:()=>fetchAll('health_medication_events','source_record_id,event_date,medication,event_type,source,source_file,confidence,local_time:source_payload->>local_time,recorded_timezone:source_payload->>timezone,recorded_site:source_payload->>site,recorded_side:source_payload->>side','event_date',false),
  regimens:()=>fetchAll('health_medication_regimens','source_record_id,medication,source,source_file,confidence,document_date:source_payload->>documented_on,recorded_status:source_payload->>status,start_date:source_payload->>start_date,started_by_user_confirmation:source_payload->started_by_user_confirmation','medication',true),
  uploads:()=>fetchAll('health_uploads','id,source_type,original_filename,mime_type,size_bytes,status,created_at,processed_at,notes','created_at',false,'id'),
  previews:()=>fetchAll('health_ingestion_previews','upload_id,source_type,parser_version,detected_format,detected_schema,row_count,date_min,date_max,status,warnings,error_message,updated_at,lab_preview:sample->lab_preview','updated_at',false,'upload_id'),
  quality:()=>fetchAll('health_data_quality_issues','source_record_id,issue_code,category,severity,status,entity_name,record_ref,description,detected_at,resolution_notes','detected_at',false,'issue_code'),
  nutrition:()=>fetchAll('health_daily_nutrition','source_record_id,nutrition_date,calories_kcal,protein_g,carbs_g,fat_g,fiber_g,water_ml,source,source_file,confidence,created_at,known_partial:source_payload->partial_day','nutrition_date',false),
  meals:()=>fetchAll('health_nutrition_meals','source_record_id,meal_date,meal_name,calories_kcal,protein_g,carbs_g,fat_g,fiber_g,source,source_file,confidence,record_status','meal_date',false),
  activity:()=>fetchAll('health_activity_records','source_record_id,activity_date,activity_name,activity_type,calories_kcal,duration_minutes,steps,source,source_file,confidence,record_status,is_adjustment','activity_date',false),
  metrics:()=>fetchAll('health_metrics','source_record_id,measured_at,metric_type,value,unit,source,source_file,confidence,notes','measured_at',false),
  sourceMetrics:()=>fetchAll('health_source_daily_metrics','source_record_id,metric_date,metric_type,value,unit,source_name,source_family,canonical_status,confidence,source_file,updated_at,nutrition_review:source_payload->nutrition_review,known_partial:source_payload->partial_day,sample_count:source_payload->sample_count,flow_sync:source_payload->>flow_last_sync,report_closed:source_payload->report_date_closed,components_summed:source_payload->components_summed,flow_date:source_payload->>local_date','metric_date',false)
};

const {bodyOriginals:_bodyOriginals,protocolIntervals:_protocolIntervals,...backupLoaders}=loaders;
const wait=milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds));

async function loadRows(key){
  let firstError=null;
  for(let attempt=0;attempt<2;attempt+=1){
    try{return await loaders[key]();}
    catch(error){
      firstError=error;
      if(attempt===0)await wait(180);
    }
  }
  throw firstError;
}

const fixtureSourceMetrics=[{
  source_record_id:'source-metric-candidate-1',metric_date:'2026-02-02',metric_type:'steps',value:7100,unit:'count',
  source_name:'Dispositivo de teste',source_family:'test_device',canonical_status:'candidate',confidence:'high',source_file:'fixture-source'
}];
const fixtureWorkoutEvidence=[{
  source_record_id:'workout-evidence-polar-1',workout_source_record_id:'workout-2',workout_date:'2026-02-02',
  source_family:'polar_flow',source_name:'Polar Flow',evidence_kind:'telemetry',evidence_status:'confirmed',
  field_names:['duration_minutes','calories_kcal','heart_rate_avg','heart_rate_max'],confidence:'high',source_file:'fixture-source'
}];
const fixtureRegimens=[
  {source_record_id:'regimen-1',medication:'Protocolo de teste',source:'Cadastro de teste',source_file:'fixture-regimens.csv',confidence:'high'},
  {source_record_id:'regimen-2',medication:'Suplementação de teste',source:'Cadastro de teste',source_file:'fixture-regimens.csv',confidence:'medium'}
];

export function visibleRowsForDomain(key,rows=[]){
  if(key==='metrics')return rows.filter(row=>{
    if(!isAppleSource(row))return true;
    return isAppleActivitySummarySource(row)&&stableAppleMetricTypes.has(row?.metric_type);
  });
  if(key==='nutrition')return nutritionWithAutoExport(rows,rows.filter(row=>!isMyFitnessPalViaApple(row)));
  if(key==='workouts')return uniqueSessions(rows);
  return rows;
}

export function visibleWorkoutChildren(workouts=[],exercises=[],sets=[]){
  const workoutIds=new Set((workouts||[]).map(row=>row?.source_record_id).filter(Boolean));
  return {
    exercises:(exercises||[]).filter(row=>workoutIds.has(row?.workout_source_record_id)),
    sets:(sets||[]).filter(row=>workoutIds.has(row?.workout_source_record_id))
  };
}

function enforceStructuredWorkoutBoundary(){
  if(state.domainStatus.workouts!=='ready')return;
  const {exercises,sets}=visibleWorkoutChildren(state.data.workouts||[],state.data.exercises||[],state.data.sets||[]);
  if(state.domainStatus.exercises==='ready')state.data.exercises=exercises;
  if(state.domainStatus.sets==='ready')state.data.sets=sets;
  if(state.domainStatus.workoutEvidence==='ready'){
    state.data.workoutEvidence=visibleWorkoutEvidence(state.data.workouts||[],state.data.workoutEvidence||[]);
    state.data.workouts=decorateWorkoutProvenance(state.data.workouts||[],state.data.workoutEvidence||[]);
  }
}

function setFixture(){
  state.data={...fixtureData(),sourceMetrics:fixtureSourceMetrics,workoutEvidence:fixtureWorkoutEvidence,regimens:fixtureRegimens,nutritionPlans:[],workoutPlans:state.data.workoutPlans||[]};state.errors={};state.domainStatus={};
  Object.keys(loaders).forEach(k=>state.domainStatus[k]='ready');
  if(fixtureError&&Object.hasOwn(loaders,fixtureError)){
    state.data[fixtureError]=[];
    state.errors[fixtureError]='Falha simulada de carregamento.';
    state.domainStatus[fixtureError]='error';
  }
  enforceStructuredWorkoutBoundary();
  state.loaded=true;state.loading=false;
}

export function refreshFailureMessage(error,hadPrevious=false){
  const base='Não foi possível atualizar esta fonte.';
  return hadPrevious?`${base} Dados anteriores mantidos.`:base;
}

// The status object is replaced on refresh/sign-out. Keep the resolver
// scoped to that request set, independently of which source loads first.
const diaryReviews=new WeakMap();
function applyDiaryReview(status,rows){
  const review=reviewMfpDiary(rows,localDay());
  diaryReviews.set(status,review);
  if(status.sourceMetrics==='ready')state.data.sourceMetrics=review.metrics(state.data.sourceMetrics);
  return review.nutrition;
}
async function loadKey(key,force=false){
  if(fixtureMode)return;
  if(!force&&state.domainStatus[key]==='ready')return;
  if(state.domainStatus[key]==='loading')return;
  const owner=state.session?.user?.id,status=state.domainStatus;
  const hadPrevious=Object.hasOwn(state.data,key);
  state.domainStatus[key]='loading';
  try{
    let rows=await loadRows(key);
    if(key==='sourceMetrics')rows=currentPolarTotals(rows,localDay());
    if(state.session?.user?.id!==owner||state.domainStatus!==status)return;
    // Keep the daily candidates for the common week reader. The archive
    // retains its original per-source filters and the backup is unchanged.
    if(key==='nutrition'){
      rows=state.data.weekNutrition=applyDiaryReview(status,rows);
    }else if(key==='sourceMetrics'&&diaryReviews.has(status))rows=diaryReviews.get(status).metrics(rows);
    state.data[key]=visibleRowsForDomain(key,rows);
    delete state.errors[key];state.domainStatus[key]='ready';
  }catch(error){
    if(state.session?.user?.id!==owner||state.domainStatus!==status)return;
    console.warn('domain_read_failed',key,error?.code||error?.name);
    // On refresh the previous projection can still identify settled
    // mirrors. The failed diary itself remains unavailable.
    if(key==='nutrition'&&hadPrevious&&state.data.weekNutrition)applyDiaryReview(status,state.data.weekNutrition);
    if(!hadPrevious)state.data[key]=[];
    state.errors[key]=refreshFailureMessage(error,hadPrevious);
    state.domainStatus[key]='error';
  }
}

export async function loadInitialData(onProgress=()=>{}){
  state.loading=true;state.errors={};onProgress('Atualizando…');
  if(fixtureMode){setFixture();onProgress(fixtureError?'Alguns dados não carregaram':'Atualizado');return;}
  await Promise.all(initialKeys.map(k=>loadKey(k,true)));
  enforceStructuredWorkoutBoundary();
  state.loaded=true;state.loading=false;
  onProgress(initialKeys.some(k=>state.domainStatus[k]==='error')?'Alguns dados não carregaram':'Atualizado');
}

export function isRouteReady(route){
  if(!state.loaded)return false;
  return(routeDomains[route]||[]).every(k=>state.domainStatus[k]==='ready'||state.domainStatus[k]==='error');
}

export async function ensureRouteData(route,onProgress=()=>{}){
  if(fixtureMode)return;
  const keys=routeDomains[route]||[],missing=keys.filter(k=>state.domainStatus[k]!=='ready'&&state.domainStatus[k]!=='error');
  if(!missing.length)return;
  onProgress('Carregando…');await Promise.all(missing.map(k=>loadKey(k)));
  state.ui.dashboardLoadedAt=new Date().toISOString();
  onProgress(missing.some(k=>state.domainStatus[k]==='error')?'Alguns dados não carregaram':'Atualizado');
}

export async function refreshData(route,onProgress=()=>{}){
  if(fixtureMode){setFixture();onProgress(fixtureError?'Alguns dados não carregaram':'Atualizado');return;}
  state.domainStatus={};state.errors={};
  await loadInitialData(onProgress);
  await ensureRouteData(route,onProgress);
  const refreshed=[...new Set([...initialKeys,...(routeDomains[route]||[])])];
  if(refreshed.some(k=>state.domainStatus[k]==='error'))onProgress('Atualização parcial; dados anteriores foram mantidos onde houve falha.');
}

export function localBackupDate(value=new Date()){
  const d=value instanceof Date?value:new Date(value);
  const year=d.getFullYear(),month=String(d.getMonth()+1).padStart(2,'0'),localDay=String(d.getDate()).padStart(2,'0');
  return `${year}-${month}-${localDay}`;
}

export async function buildStructuredBackup(onProgress=()=>{}){
  onProgress('Preparando backup…');
  let data;
  if(fixtureMode)data={...fixtureData(),sourceMetrics:fixtureSourceMetrics,workoutEvidence:fixtureWorkoutEvidence,regimens:fixtureRegimens,polarSessions:[],nutritionPlans:[],workoutPlans:state.data.workoutPlans||[]};
  else{
    const entries=Object.entries(backupLoaders),results=await Promise.allSettled(entries.map(([,loader])=>loader()));
    const failures=results.map((result,index)=>result.status==='rejected'?{domain:entries[index][0],message:result.reason?.message||String(result.reason)}:null).filter(Boolean);
    if(failures.length){
      const error=new Error(`backup_incomplete:${failures.map(f=>f.domain).join(',')}`);
      error.domains=failures.map(f=>f.domain);error.failures=failures;
      onProgress('Backup não criado');throw error;
    }
    data=Object.fromEntries(results.map((result,index)=>[entries[index][0],result.value]));
  }
  const counts=Object.fromEntries(Object.entries(data).map(([key,rows])=>[key,Array.isArray(rows)?rows.length:0]));
  const domains=Object.keys(backupLoaders),missingDomains=domains.filter(key=>!Object.hasOwn(data,key));
  if(missingDomains.length){const error=new Error(`backup_incomplete:${missingDomains.join(',')}`);error.domains=missingDomains;onProgress('Backup não criado');throw error;}
  const backup={
    format:'lts-health-structured-backup',
    schema_version:2,
    exported_at:new Date().toISOString(),
    scope:'structured_records_only',
    complete:true,
    structured_complete:true,
    includes_private_files:false,
    includes_credentials:false,
    components:{structured_records:'included',private_original_files:'not_included',credentials_and_tokens:'not_included'},
    domain_count:domains.length,
    domains,
    counts,
    notes:[
      'Backup estruturado completo dos domínios suportados e acessíveis à sessão atual no momento da exportação.',
      'O campo complete se refere somente ao escopo structured_records_only; não significa cópia dos arquivos privados originais.',
      'Métricas por origem são preservadas separadamente em sourceMetrics para manter proveniência e candidatos ainda não promovidos a métricas canônicas.',
      'Evidências complementares de treino são preservadas separadamente em workoutEvidence; elas não criam uma segunda sessão canônica.',
      'Registros de contexto de protocolos são preservados separadamente em regimens com apenas nome e proveniência segura; campos operacionais de uso e payload bruto ficam fora deste backup.',
      'O backup de sourceMetrics e workoutEvidence preserva somente campos estruturados de proveniência; payloads brutos de origem ficam de fora.',
      'Se qualquer domínio falhar durante a leitura, nenhum arquivo de backup é baixado.',
      'Arquivos originais armazenados na área privada não são incorporados neste JSON.',
      'Credenciais, tokens e segredos de autenticação não são exportados.',
      'Campos ausentes permanecem ausentes; nenhum valor é reconstruído por estimativa.'
    ],
    data
  };
  onProgress('Backup pronto');
  return backup;
}

export async function downloadStructuredBackup(onProgress=()=>{}){
  const backup=await buildStructuredBackup(onProgress),date=localBackupDate(),filename=`lts-health-backup-${date}.json`;
  const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=filename;link.style.display='none';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  return{filename,counts:backup.counts,complete:backup.complete,structuredComplete:backup.structured_complete,domainCount:backup.domain_count};
}
