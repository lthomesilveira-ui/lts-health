import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {workingSetReader,workSetComparison}=await import('./src/training-working-sets.js');
const {renderWeek}=await import('./src/week-view.js');
const {renderProductTraining}=await import('./src/training-reference-v2.js');

const status={workouts:'ready',exercises:'ready',sets:'ready'};
const workout=(id,date)=>({source_record_id:id,workout_date:date,location:'Academia A',is_canonical:true});
const exercise=id=>({source_record_id:'ex-'+id,workout_source_record_id:id,exercise:'Remada aberta',machine:'Remada série A',order_index:1});
const set=(id,n,weight,reps,phase='working')=>({source_record_id:id+'-'+n,workout_source_record_id:id,exercise_source_record_id:'ex-'+id,set_index:n,phase,weight,weight_unit:'kg',reps_numeric:reps});
const data={
  workouts:[workout('now','2026-05-21'),workout('prev','2026-02-04')],
  exercises:[exercise('now'),exercise('prev')],
  sets:[set('now',2,43.5,9),set('prev',3,40,10),set('now',1,50,5),set('prev',4,40,4,'rest_pause'),set('prev',5,20,6,'drop'),set('prev',2,55,6),set('prev',1,45,2,'warmup'),set('now',3,50,1,'other')]
};
const model=(input=data,flags=status)=>workingSetReader(input.workouts[0],input,flags)(input.exercises[0]);
const result=model();
assert.equal(result.kind,'matched');
assert.equal(result.current.weight,43.5);
assert.equal(result.previous.weight,40);
assert.equal(result.previous.reps,10);
assert.match(workSetComparison(result),/\+3,5 kg · −1 repetição/);
assert.match(workSetComparison(result),/04\/02\/2026/);
assert.equal(model(data,{...status,sets:'error'}).kind,'unavailable');
assert.equal(model(data,{...status,exercises:'loading'}).kind,'unavailable');

const other=(d,date='2026-05-01')=>{
  d.workouts.push(workout('other',date));
  d.exercises.push(exercise('other'));
  d.sets.push(set('other',1,31,6));
};
for(const change of [
  d=>{other(d);d.exercises[2].machine='Máquina B';},
  d=>{other(d);d.exercises[2].exercise='Remada fechada';},
  d=>{other(d);d.exercises[2].variation='Pegada neutra';},
  d=>{other(d);d.workouts[2].location='Academia B';},
  d=>{other(d);d.workouts[2].record_status='quarantined';},
  d=>{other(d);d.workouts[2].is_canonical=false;},
  d=>{other(d);d.sets.at(-1).phase=null;},
  d=>{other(d);d.sets.at(-1).technique='ajuste';},
  d=>other(d,'2026-06-01')
]){
  const copy=structuredClone(data);
  change(copy);
  assert.equal(model(copy).previous?.date,'2026-02-04');
}
for(const [change,reason] of [
  [d=>d.sets.filter(s=>s.workout_source_record_id==='now').forEach(s=>{s.phase=null;}),/marcada como trabalho/],
  [d=>d.exercises[0].machine='Não informada',/Máquina/],
  [d=>d.workouts[0].location='',/Local/],
  [d=>d.workouts[1].location='Academia B',/local/],
  [d=>d.exercises[1].exercise='Remada fechada',/variação/],
  [d=>d.exercises[1].machine='Máquina B',/Máquina/],
  [d=>d.sets[1].weight_unit='lb',/Unidades/],
  [d=>d.sets[0].weight=null,/Carga/],
  [d=>d.sets[1].side='left',/lado/],
  [d=>d.sets[0].reps_convention='per_leg',/contar/],
  [d=>d.sets[1].technique='unilateral',/Lado/],
  [d=>d.sets[1].reps_numeric=5.5,/parciais/],
  [d=>d.sets[0].reps_raw='6 completas + 2 parciais',/parciais/],
  [d=>d.sets[0].reps_raw='3',/revisão/],
  [d=>d.sets[1].set_index=2,/posição/],
  [d=>d.sets[0].set_index=null,/Ordem/],
  [d=>d.sets[1].workout_date='2026-01-02',/inconsistente/],
  [d=>d.sets[1].workout_source_record_id='now',/inconsistente/],
  [d=>d.sets.push({...d.sets[0]}),/inconsistente/],
  [d=>other(d,'2026-02-04'),/mesma data/],
  [d=>other(d,'2026-05-21'),/mesma data/]
]){
  const copy=structuredClone(data);
  change(copy);
  const actual=model(copy);
  assert.equal(actual.kind,'unavailable');
  assert.match(actual.reason,reason);
  assert.doesNotMatch(workSetComparison(actual),/data-work-set-(?:previous|change)/);
}
for(const change of [
  d=>d.exercises.forEach(e=>{e.machine='Máquina';}),
  d=>d.sets[1].weight_is_approximate=true
]){
  const copy=structuredClone(data);
  change(copy);
  const actual=model(copy);
  assert.equal(actual.kind,'descriptive');
  assert.match(workSetComparison(actual),/data-work-set-previous/);
  assert.doesNotMatch(workSetComparison(actual),/data-work-set-change/);
}
data.exercises.unshift({...exercise('now'),source_record_id:'first',order_index:0,exercise:'Elevação <teste>'});
const original=structuredClone(data);
state.session={user:{id:'synthetic'}};
state.ui={weekPane:{kind:'session',id:'now'},openWorkout:'now',productTrainingView:'exercises'};
state.week={owner:'synthetic',data,status};
state.data=data;
state.domainStatus=status;
for(const html of [renderWeek(),renderProductTraining()]){
  assert.match(html,/data-work-set-comparison="matched"/);
  assert.match(html,/data-work-set-reason>Sem série marcada como trabalho/);
  assert.match(html,/43,5 kg × 9/);
  assert.match(html,/40 kg × 10/);
  assert.match(html,/Elevação &lt;teste&gt;/);
}
assert.ok(renderWeek().indexOf('data-work-set-previous')<renderWeek().indexOf('class="wkExercise"'));
state.week.historyLoading=true;
assert.match(renderWeek(),/data-work-set-pending/);
assert.doesNotMatch(renderWeek(),/data-work-set-(?:comparison|change)/);
state.week.historyLoading=false;
state.week.historyFailed=true;
assert.match(renderWeek(),/data-work-set-partial/);
assert.doesNotMatch(renderWeek(),/data-work-set-change/);
state.ui.productTrainingView='summary';
assert.match(renderProductTraining(),/data-work-set-comparison="matched"/);
assert.deepEqual(data,original);
const {renderExerciseHistory}=await import('./src/training-history.js');
state.ui.productExerciseId='ex-now';
assert.match(renderExerciseHistory(),/class="ltsDepthLine"/);
state.data=structuredClone(data);
other(state.data);
state.data.sets.at(-1).weight=null;
const missing=renderExerciseHistory();
assert.match(missing,/data-chart-scope="productExercise"/);
assert.doesNotMatch(missing,/class="ltsDepthLine"/);
assert.deepEqual(data,original);
console.log('Last working sets passed on weekly sheet, full session and summary, with earlier dates, explicit working phase, true order, exact context, ambiguity, partial reps and preserved source values.');
