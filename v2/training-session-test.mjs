import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {renderProductTraining}=await import('./src/training-reference-v2.js');
const {homeCockpitModel,renderHomeCockpit}=await import('./src/home-cockpit.js');
const {renderExerciseHistory}=await import('./src/training-history.js');
const {renderWeek}=await import('./src/week-view.js');
const {trainingSetCounts,hasReportedMeasurementIssue,setStepLabel,formatReps}=await import('./src/training-session.js');

assert.equal(formatReps(null),null);
assert.equal(formatReps(0),'0');
assert.equal(formatReps('7,5'),'7,5');
assert.equal(formatReps('5.5 + 1.50 parcial'),'5,5 + 1,50 parcial');
assert.equal(formatReps('4 + 1.5 (16.12.2026)'),'4 + 1,5 (16.12.2026)');

// Synthetic records only: an extension changes structure, never the source data.
const workout={source_record_id:'synthetic-session',workout_date:'2025-04-29',workout_type:'Synthetic session',location:'Synthetic gym',record_status:'validated',is_canonical:true,source:'Synthetic source',heart_rate_avg:77};
const exercise={source_record_id:'synthetic-exercise',workout_source_record_id:workout.source_record_id,exercise:'Synthetic exercise',machine:'Synthetic machine',muscle_group:'Costas',notes:'Execution note <b>from source</b>'};
const steps=[
 {phase:'warmup',reps_numeric:11},
 {phase:null,reps_numeric:7},
 {phase:'rest_pause',reps_numeric:2.5},
 {phase:'working',reps_numeric:5},
 {phase:'drop',reps_numeric:4,reps_raw:'4 + 1.5 parcial'},
 {phase:'drop',reps_numeric:9}
].map((row,i)=>({...row,source_record_id:`synthetic-step-${i}`,workout_source_record_id:workout.source_record_id,exercise_source_record_id:exercise.source_record_id,set_index:i+1,weight:17,weight_unit:'kg',notes:i===2?'A preserved pause note':null}));
const evidence={workout_source_record_id:workout.source_record_id,evidence_kind:'telemetry',evidence_status:'confirmed',field_names:['measurement_issue_reported']};
const data={workouts:[workout],exercises:[exercise],sets:steps,workoutEvidence:[evidence]},original=structuredClone(data);
const status=Object.fromEntries(['workouts','exercises','sets','body','segmental','nutrition','sourceMetrics','labs','treatments','polarSessions','goals','meals'].map(key=>[key,'ready']));
state.data=data;state.domainStatus=status;state.ui={openWorkout:workout.source_record_id,productTrainingView:'summary',trainingPeriod:'all'};
let html=renderProductTraining();
assert.match(html,/<strong> 3<\/strong>[\s\S]*?<small>Séries<\/small>/);
assert.match(html,/3 prolongamentos por redução de carga ou pausa curta/);
assert.match(html,/Você relatou imprecisão na medição do Polar/);
assert.doesNotMatch(html,/mau posicionamento do sensor/);
state.ui.productTrainingView='exercises';html=renderProductTraining();
assert.match(html,/3 séries \+ 3 prolongamentos/);
assert.match(html,/Continuação após pausa/);assert.match(html,/Redução de carga/);assert.match(html,/>1ª</);assert.doesNotMatch(html,/>S[0-9]+</);assert.match(html,/<i>2,5<em>Continuação após pausa<\/em><\/i>/);assert.match(html,/4 \+ 1,5 parcial/);assert.match(html,/>Repetições<\/span>/);
assert.match(html,/Observações registradas/);assert.match(html,/&lt;b&gt;from source&lt;\/b&gt;/);
assert.deepEqual(steps.map((_,i)=>setStepLabel(steps,i)),['S1','S2','Rest-pause','S3','Drop','Drop']);
const home=homeCockpitModel(data,status,'30',{},'2025-04-30');
assert.equal(home.evo.latestSession.setCount,3);assert.equal(home.evo.latestSession.extensionCount,3);
assert.equal(home.evo.trainingGroups.find(row=>row.label==='Costas').value,3);
assert.match(renderHomeCockpit(home),/3 séries \+ 3 prolongamentos/);
state.ui.productExerciseId=exercise.source_record_id;
state.ui.weekPane={kind:'session',id:workout.source_record_id};
state.week={data,status,readAt:{}};
const quick=renderWeek(),history=renderExerciseHistory();
for(const view of [quick,history]){
  assert.match(view,/× 2,5/);
  assert.match(view,/× 4 \+ 1,5 parcial/);
  assert.doesNotMatch(view,/× 2\.5|× 4 \+ 1\.5/);
}
assert.match(history,/<title>[^<]*× 4 \+ 1,5 parcial<\/title>/);
assert.deepEqual(data,original,'rendering preserves fractional repetitions, phases and source notes');
assert.equal(hasReportedMeasurementIssue(workout,[{...evidence,evidence_status:'candidate'}]),false);
assert.equal(hasReportedMeasurementIssue(workout,[{...evidence,workout_source_record_id:'other-session'}]),false);
assert.equal(hasReportedMeasurementIssue(workout,[]),false);
for(const flags of [{measurement_issue_reported:true},{polar_measurement_issue_reported:true},{polar_reliability:'user_disputed'},{polar_reliability:'user_reported_inaccurate'}]){
  assert.equal(hasReportedMeasurementIssue({...workout,...flags},[]),true);
}
for(const flags of [{measurement_issue_reported:'false'},{polar_measurement_issue_reported:false},{polar_reliability:'unknown'},{notes:'sensor'}]){
  assert.equal(hasReportedMeasurementIssue({...workout,...flags},[]),false);
}
assert.deepEqual(trainingSetCounts([{phase:null},{phase:'other'}]),{primary:2,extensions:0,total:2});
state.ui.productTrainingView='summary';state.domainStatus.sets='error';
assert.doesNotMatch(renderProductTraining(),/3 prolongamentos/,'failed detail loading never presents a fabricated count');
console.log('Training session: primary/extension parity, fractional repetitions, source notes, scoped sensor caveat and loading failure checks passed.');
