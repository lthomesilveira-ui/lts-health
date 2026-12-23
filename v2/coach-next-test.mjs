import {test} from 'node:test';
import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {coachSessions}=await import('./src/coach-view.js');
const {coachBalance,getDisplayGroup}=await import('./src/coach-balance.js');
const {coachProgress}=await import('./src/coach-progression.js');
const {nextWorkout}=await import('./src/coach-next.js');

const period={today:'2026-04-26',start:'2026-03-29',end:'2026-04-25'};
function log(points){
  const data={workouts:[],sets:[],exercises:[],trainingPlans:[],workoutPlans:[]};
  for(const [day,exercise,muscle_group,weight,reps_numeric,extras={}] of points){
    const workout_date='2026-04-'+String(day).padStart(2,'0'),w='w'+day,e='e'+data.exercises.length;
    if(!data.workouts.find(r=>r.source_record_id===w))data.workouts.push({source_record_id:w,workout_date,is_canonical:true,location:'Local X'});
    data.exercises.push({source_record_id:e,exercise,muscle_group,machine:'Estação X',workout_source_record_id:w});
    data.sets.push({source_record_id:'s'+e,exercise_source_record_id:e,workout_source_record_id:w,weight,reps_numeric,
      phase:'working',weight_unit:'kg',technique:'straight_set',set_index:1,rir:2,...extras});
  }
  return data;
}
function plan(data,alert=null){
  const before=structuredClone(data),status=Object.fromEntries(Object.keys(data).map(k=>[k,'ready']));
  const input={...period,sessions:coachSessions(data.workouts,data,status),data,status};
  const b=coachBalance(input);
  const p=coachProgress({...input,preferredGroup:b.preferredGroup,groupFor:getDisplayGroup});
  const next=nextWorkout(input,b,p.next,alert);
  assert.deepEqual(data,before);
  return next;
}
test('Use recent recorded movements to cover related groups, never count the same spelling twice',()=>{
  const data=log([
    [5,'Panturrilha na máquina','Pernas',50,10],[13,'Panturrilha máquina','Pernas',50,11],
    [12,'Elevação pélvica na máquina','Glúteos',60,9],[19,'Elevação pélvica na máquina','Pernas',65,7,{phase:null}],
    [19,'Cadeira extensora','Pernas',30,9],[20,'Remada','Costas',30,9]
  ]);
  const n=plan(data);
  assert.equal(n.title,'Inferiores');
  assert.equal(n.focus.name,'Panturrilhas');
  assert.equal(n.focus.days,13);
  assert.deepEqual(n.rows.map(r=>r.target),['50 kg × 11','65 kg × 7','30 kg × 9']);
  assert.equal(n.rows[1].typed,false);
});
test('Only increase with a known step, a safe pair and no recovery alert',()=>{
  const d=log([[5,'Remada','Costas',24,7],[15,'Remada','Costas',26,8],[18,'Puxada','Costas',35,7],[18,'Pulldown','Costas',18,8]]);
  assert.equal(plan(d).rows.find(r=>r.name==='Remada').target,'28 kg × 8');
  assert.equal(plan(d,'Sono menor').rows.find(r=>r.name==='Remada').target,'26 kg × 8');
  d.exercises.forEach(e=>e.machine=null);
  assert.equal(plan(d).rows.find(r=>r.name==='Remada').target,'26 kg × 8');
});
test('Avoid imprecise targets, ambiguous conventions, very recent groups and invented filler',()=>{
  const d=log([[10,'Puxada','Costas',20,7,{near_failure:true}],[10,'Remada','Costas',24,7.5],
    [10,'Remada baixa','Costas',20,10,{weight_is_approximate:true}],[9,'Pulldown','Costas',22,8,{load_convention:'per_arm'}],
    [25,'Rosca','Bíceps',10,10],[10,'Barra assistida','Costas',15,4]]);
  assert.deepEqual(plan(d).rows.map(r=>r.target),['20 kg × 6']);
  assert.equal(plan(log([])),null);
});
test('Warmups, extensions, duplicate movements and non-kg loads cannot set a target',()=>{
  const d=log([[12,'Remada','Costas',28,6,{phase:'warmup'}],[12,'Puxada','Costas',24,7,{weight_unit:'lb'}],
    [12,'Pulldown','Costas',20,10,{phase:'drop'}],[12,'A','Costas',18,8],[12,'A','Costas',17,8]]);
  assert.equal(plan(d),null);
});
