import assert from 'node:assert/strict';
import test from 'node:test';
import {localDay,shift,training} from './src/week-model.js';

// Synthetic reader only. Health tables are represented by independent arrays,
// including a watch recording and a copy with different calories in the diary.
const today=localDay(),date=shift(today,-1),bounds={start:date,end:date};
const native={source_record_id:'native-a',workout_date:date,workout_type:'Força',location:'Ginásio de teste',
  source:'LTS Health structured manual entry',record_status:'validated',is_canonical:true};
const evidence={workout_source_record_id:native.source_record_id,workout_date:date,field_names:[]};
const tables={
  health_workouts:[native,{...native,source_record_id:'candidate',is_canonical:false},
    {...native,source_record_id:'held',record_status:'quarantined'}],
  health_polar_sessions:Array.from({length:6},(_,i)=>({source_record_id:'watch-'+i,workout_date:date,
    recorded_start:date+'T'+(10+i)+':00:00',source_name:'Polar Flow',session_name:i?'Circuito':'Força',
    duration_minutes:i?10:51.8,recorded_calories:i?70:399})),
  health_activity_records:[
    {source_record_id:'copy',source:'MyFitnessPal export',activity_date:date,activity_name:'Strength training',
      duration_minutes:52,calories_kcal:340,is_adjustment:false},
    {source_record_id:'adjust',source:'MyFitnessPal export',activity_date:date,activity_name:'Polar calorie adjustment',
      calories_kcal:205,is_adjustment:true}
  ],
  health_workout_source_evidence:[]
};
globalThis.location={search:''};
globalThis.window={supabase:{createClient:()=>({from(table){
  const filters=[];
  const q={
    select(){return q;},gte(){return q;},lte(){return q;},order(){return q;},range(){return q;},abortSignal(){return q;},
    eq(key,value){filters.push(row=>row[key]===value);return q;},
    in(key,values){filters.push(row=>values.includes(row[key]));return q;},
    then(resolve){resolve({data:(tables[table]||[]).filter(row=>filters.every(fn=>fn(row)))});}
  };
  return q;
}})}};
const {dashboardTodayWorkouts}=await import('./src/health-dashboard-context.js');
const {healthDashboardModel}=await import('./src/health-dashboard-model.js');
const {weeklyStory}=await import('./src/calendar-report-story.js');
const {calendarReport}=await import('./src/calendar-report-model.js');
const {trainingSummary,polarTrainingSummary}=await import('./src/reports-model.js');
const {integratedReview}=await import('./src/integrated-review.js');
const {trainingWeekText}=await import('./src/training-plan-view.js');
const {loadInitialData,ensureRouteData}=await import('./src/data-layer.js');
const {loadWeek,clearWeek}=await import('./src/week-data.js');
const {state}=await import('./src/core.js');
const {trainingHistoryModel}=await import('./src/training-history.js');
const {trainingAdvice}=await import('./src/coach-view.js');
const {closedPeriods}=await import('./src/progress-insights.js');
const {renderTimelineHub}=await import('./src/timeline-screen.js');

async function check(n){
  const before=structuredClone(tables);
  clearWeek();
  state.session={user:{id:'synthetic'}};
  state.domainStatus={};state.data={};
  await Promise.all([loadInitialData(),loadWeek(null,'7',{refresh:true})]);
  for(const route of ['hoje','treinos','evolucao','analise','timeline','dados'])await ensureRouteData(route);
  const {data,domainStatus:status}=state;
  assert.deepEqual(state.errors,{});
  assert.equal(data.workoutEvidence.length,tables.health_workout_source_evidence.length);
  assert.equal(data.activity.length,tables.health_activity_records.length);
  assert.equal(polarTrainingSummary(data,status,bounds).rows.length,6);
  assert.equal(training(state.week,bounds).sessions.length,n,'Hoje');
  assert.equal(dashboardTodayWorkouts(data,status,date).length,n,'Sessões do dia');
  assert.equal(healthDashboardModel(data,status,{dashboardPeriod:'7'},today).snapshot.training.sessions,n,'Visão');
  assert.equal(trainingHistoryModel().all.length,n,'Histórico');
  assert.equal(trainingAdvice(data,status,today).balance.weekSessions,n,'Treinos');
  assert.ok(trainingWeekText(data,status,today).includes(n===1?'1 sessão em 1 dia':'2 sessões em 1 dia'));
  const periods=Array.from(closedPeriods(data,status,today).matchAll(/<dt>Treinos<\/dt><dd>(\d+)<\/dd>/g),m=>Number(m[1]));
  assert.ok(periods.length>=2&&periods.every(value=>value===n),'Progresso');
  assert.equal(trainingSummary(data,status,bounds).sessions,n,'Relatório de período');
  assert.equal(calendarReport(data,status,{},today).training.sessions,n,'Relatório semanal');
  assert.equal(integratedReview(data,status,bounds,{},today).training.rows.length,n,'Visão cruzada');
  const count=n===1?'1 treino':'2 treinos';
  assert.equal(weeklyStory(data,status,today).lines[0].value,count,'Resumo compartilhável');
  const timeline=renderTimelineHub();
  assert.ok(timeline.includes('<b>'+n+'</b><span>Treinos</span>'),'Timeline');
  assert.ok(timeline.includes('<span data-day-summary>'+count+(data.activity.length?' · Atividade':'')+'</span>'),'Resumo diário');
  // Never backfill missing duration/energy from a device or diary based on date.
  assert.ok(data.workouts.every(row=>row.calories_kcal==null));
  assert.equal(trainingSummary(data,status,bounds).recordedMinutes,null);
  assert.deepEqual(tables,before);
}

test('Sessões nativas, registros Polar e cópias do MyFitnessPal mantêm contagens independentes',async()=>{
  const activities=tables.health_activity_records;
  tables.health_activity_records=[];
  await check(1);
  tables.health_activity_records=activities;
  await check(1);
  tables.health_workout_source_evidence.push(
    {...evidence,source_record_id:'ref-a',source_family:'polar_flow',source_name:'Polar Flow',evidence_kind:'telemetry',evidence_status:'confirmed'},
    {...evidence,source_record_id:'ref-b',source_family:'myfitnesspal',source_name:'MyFitnessPal',evidence_kind:'session_reference',evidence_status:'candidate'});
  await check(1);
  // Session identity is not just a calendar day. Keep the evening workout.
  tables.health_workouts.push({...native,source_record_id:'native-b',workout_type:'Força à noite'});
  await check(2);
});
