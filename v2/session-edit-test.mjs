import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {renderProductTraining}=await import('./src/training-reference-v2.js');
const {sessionPlace,dropAction}=await import('./src/session-edit.js');
const {renderWeek}=await import('./src/week-view.js');
const {trainingSetCounts}=await import('./src/training-session.js');

const id='manual-structured:00000000-0000-4000-8000-000000000001';
const date='2024-03-15';
const gym='Academia de teste';
const workout={source_record_id:id,workout_date:date,workout_type:'Treino de força',record_status:'validated',is_canonical:true,location:gym};
const exercise={exercise:'Voador',muscle_group:'Peito',machine:'Máquina A',source_record_id:id+':ex:01',workout_date:date,workout_source_record_id:id,order_index:1};
const sets=[
 {weight:25,reps_numeric:10,phase:'warmup'},
 {weight:35,reps_numeric:6,phase:'working',failure:true},
 {weight:20,reps_numeric:2.5,phase:'drop'}
].map((s,i)=>({...s,reps_raw:String(s.reps_numeric),weight_unit:'kg',workout_date:date,source_record_id:id+':set:01:0'+(i+1),exercise_source_record_id:exercise.source_record_id,workout_source_record_id:id,set_index:i+1}));
export const demo={
 workouts:[workout,{...workout,source_record_id:'archive',workout_type:'Treino anterior',location:'Sala B',workout_date:'2024-03-12'}],
 exercises:[exercise],sets
};
const before=structuredClone(demo);
export const status={workouts:'ready',exercises:'ready',sets:'ready'};
state.data=demo;
state.domainStatus=status;
state.session={user:{id:'synthetic'}};
state.ui={openWorkout:id,productTrainingView:'history',weekPane:{kind:'session',id}};
state.week={owner:'synthetic',data:structuredClone(demo),status,readAt:{}};
assert.match(renderProductTraining(),/Academia de teste/);
state.ui.productTrainingView='session';
assert.match(renderProductTraining(),/Editar local · Academia de teste/);
state.ui.productTrainingView='exercises';
for(const output of [renderProductTraining(),renderWeek()]){
  assert.match(output,/Academia de teste/);
  assert.match(output,/Drop 20 kg × 2,5/);
  assert.equal((output.match(/data-edit-drop=/g)||[]).length,1);
  assert.doesNotMatch(output,/Drop 20 kg × 2\.5/);
}
assert.deepEqual(trainingSetCounts(sets),{primary:2,extensions:1,total:3});
assert.match(sessionPlace({...workout,location:null}),/Adicionar local/);
assert.doesNotMatch(sessionPlace({...workout,location:'<img onerror="alert()">' }),/<img/);
for(const invalid of [{record_status:'quarantined'},{is_canonical:false},{source_record_id:'different-source'}]){
  assert.doesNotMatch(sessionPlace({...workout,...invalid}),/data-edit-session/);
}
for(const row of [sets[1],{...sets[2],workout_date:'2024-03-11'},{...sets[2],workout_source_record_id:'different-source'}]){
  assert.equal(dropAction(workout,row,'1 kg','2'),'');
}
assert.deepEqual(demo,before);
console.log('Synthetic session, list, quick detail, eligibility and fractional drop rendering passed.');
