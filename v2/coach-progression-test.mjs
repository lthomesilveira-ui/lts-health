import assert from 'node:assert/strict';
import {test} from 'node:test';
import {syntheticTrainingPlan} from '../preview/compact-evidence/tests/training-plan-fixture.mjs';
import {trainingSessionSummary} from './src/training-session-summary.js';
globalThis.location={search:'?fixture=1'};
const {coachProgress}=await import('./src/coach-progression.js');

const dates={today:'2026-02-02',start:'2026-01-05',end:'2026-02-01'};
function sample(points=[[5,34,7],[14,36,8],[30,36,8]]){
  const data={workouts:[],exercises:[],sets:[],trainingPlans:[]};
  for(const [day,weight,reps_numeric,exercise='Remada',muscle_group='Costas'] of points){
    const workout_date=new Date(Date.UTC(2026,0,day)).toISOString().slice(0,10);
    const id='w'+day,ex='e'+data.exercises.length;
    if(!data.workouts.some(w=>w.source_record_id===id))data.workouts.push({source_record_id:id,is_canonical:true,location:'Academia',workout_date});
    data.exercises.push({source_record_id:ex,workout_source_record_id:id,exercise,muscle_group,machine:'B1'});
    data.sets.push({source_record_id:'s'+ex,exercise_source_record_id:ex,workout_source_record_id:id,
      phase:'working',technique:'straight_set',weight_unit:'kg',set_index:1,rir:2,weight,reps_numeric});
  }
  return data;
}
function run(data,options={}){
  const status={workouts:'ready',exercises:'ready',sets:'ready',trainingPlans:'ready',...options.status};
  const sessions=data.workouts.map(w=>({w,summary:trainingSessionSummary(w,data,status)}));
  const before=structuredClone({data,sessions});
  const out=coachProgress({...dates,data,sessions,preferredGroup:options.preferredGroup,status});
  assert.deepEqual({data,sessions},before);
  return out;
}

test('first eligible date vs last in four closed weeks; omit today, future, extensions and high warmups',()=>{
  const data=sample([[4,10,7],[5,34,7],[14,36,8],[30,36,8],[32,36,8],[33,55,8],[34,60,8]]);
  for(const phase of ['warmup','rest_pause','drop'])data.sets.push({...data.sets[4],source_record_id:phase,weight:100,set_index:4,phase});
  const out=run(data);
  assert.equal(out.up,1);
  assert.equal(out.top[0].label,'+2 kg · +1 rep');
  assert.equal(out.top[0].previous.date,dates.start);
  assert.equal(out.top[0].current.date,dates.end);
  assert.equal(out.rows[0].current.text,'36 kg × 8');
});

test('deduplicate exercise names; rank safe gains only; account for mixed and references separately',()=>{
  const data=sample([[7,50,8,'A'],[8,40,8,'B'],[9,40,8,'C'],[10,20,8,'D'],[11,20,8,'E'],[12,20,8,'F'],[13,20,8,'G'],
    [21,55,8,'A'],[22,40,9,'B'],[23,40,10,'C'],[24,20,8,'D'],[25,22,6,'E'],[26,20,7,'F'],[27,21,8,'G'],[28,50,8,'H']]);
  const o=run(data);
  assert.deepEqual([o.up,o.same,o.down,o.mixed,o.references,o.compared,o.total],[4,1,1,1,1,7,8]);
  assert.deepEqual(o.top.map(r=>r.name),['C','B','A']);
  assert.equal(o.rows.find(r=>r.name==='H').label,'Referência');
  const alias=sample([[8,30,8,'Voador'],[25,40,8,'Voador peitoral']]);
  assert.equal(run(alias).total,1);
  assert.equal(run(alias).compared,0,'a directory alias cannot authorize a comparison');
});

test('incompatible, incomplete and assisted loads are references only',()=>{
  for(const alter of [
    d=>d.exercises[2].machine='B2',d=>d.exercises[2].variant='Outra pegada',
    d=>d.workouts[2].location='Outra',d=>d.sets[2].weight_unit='lb',
    d=>d.sets[2].reps_numeric=8.5,d=>d.sets[2].phase=null,d=>d.sets[2].rir=null,
    d=>d.sets[2].weight_is_approximate=true,d=>d.sets[2].side='left',
    d=>d.exercises.forEach(e=>e.machine='Gravitron'),d=>d.sets.forEach(s=>s.weight_unit='plate_index'),
    d=>d.exercises.forEach(e=>e.machine='Máquina'),d=>d.sets.forEach(s=>s.technique=null)
  ]){
    const d=sample();alter(d);const o=run(d);
    assert.equal(o.compared,0,String(alter));assert.equal(o.references,1);
    assert.ok(o.rows[0].current?.text);
    assert.ok(o.rows[0].reason);
    assert.equal(o.next.rows[0].target,null);
  }
  const prior=run(sample([[3,20,5],[27,45,6]]));
  assert.equal(prior.compared,0);
  assert.match(prior.rows[0].reason,/anterior às 4 semanas/);
  assert.equal(prior.rows[0].previous.text,'20 kg × 5');
});

test('suggest a load step only with a reliable historical increment and a reached rep target',()=>{
  const data=sample();
  const o=run(data);
  assert.equal(o.next.group,'Costas');
  assert.equal(o.next.rows[0].action,'increase');
  assert.equal(o.next.rows[0].target,'38 kg × 8');
  assert.match(o.next.rows[0].range,/7–8 reps · histórico/);
  data.sets[2].reps_numeric=7;
  assert.equal(run(data).next.rows[0].target,'36 kg × 7');
  data.sets[2].reps_numeric=8;
  data.trainingPlans=[syntheticTrainingPlan()];
  data.exercises.forEach(e=>e.exercise='Movimento Alpha');
  const prescribed=run(data).next.rows[0];
  assert.equal(prescribed.action,'maintain');
  assert.match(prescribed.range,/8–12 reps · plano recebido/);
  assert.equal(run(sample([[7,20,8],[30,20,8]])).next.rows[0].action,'maintain','no known step');
  assert.equal(run(sample([[7,12,8],[30,20,8]])).next.rows[0].action,'maintain','excessive step');
  assert.equal(run(sample([[7,20,6],[30,20,8]])).next.rows[0].target,'Menor incremento');
  assert.equal(run(sample(),{preferredGroup:null}).next.rows[0].target,null);
  const failure=sample();
  failure.sets.forEach(s=>{s.rir=0;s.failure=true;});
  assert.equal(run(failure).next.rows[0].action,'maintain');
});

test('next group is explicit; no false progress from missing or stale history',()=>{
  const d=sample([[7,28,8],[9,20,8,'Supino','Peito'],[19,30,8],[32,20,9,'Supino','Peito']]);
  assert.equal(run(d,{preferredGroup:'Peito'}).next.rows[0].name,'Supino');
  assert.equal(run(d).next.group,'Costas');
  assert.equal(run(d,{status:{sets:'error'}}).compared,0);
  assert.equal(run(d,{status:{workouts:'error'}}).total,0);
  const old=run(sample([[2,10,9],[3,10,10]]));
  assert.equal(old.total,0);
  assert.equal(old.fallback[0].current.text,'10 kg × 10');
  assert.equal(old.next.rows[0].target,null);
  assert.equal(run(sample([])).next.rows.length,0);
});

test('first compatible pair survives an earlier incompatible visit; repeated same-day exercise is not a verdict',()=>{
  const data=sample([[5,20,10],[6,30,10],[11,35,10],[29,40,10]]);
  data.exercises[0].machine='Outra';
  data.exercises[2].machine='Outra';
  assert.equal(run(data).top[0].previous.weight,30);
  const ambiguous=sample([[5,20,10],[29,30,10],[29,40,10]]);
  assert.equal(run(ambiguous).compared,0);
  const reverse=sample([[5,20,10,'Voador inverso'],[29,30,10,'Voador inverso']]);
  assert.equal(run(reverse).up,1);
  reverse.sets.forEach(s=>s.load_convention='inverse');
  assert.equal(run(reverse).compared,0);
});
