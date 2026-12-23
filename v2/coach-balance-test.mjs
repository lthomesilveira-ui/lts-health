import test from 'node:test';
import assert from 'node:assert/strict';
import {coachBalance,groupFor,getDisplayGroup} from './src/coach-balance.js';
import {trainingSessionSummary} from './src/training-session-summary.js';
import {syntheticTrainingPlan} from '../preview/compact-evidence/tests/training-plan-fixture.mjs';

const period={today:'2026-03-04',start:'2026-02-04',end:'2026-03-03'};
const plan=(id,plan_date,status='planned')=>({source_record_id:id,plan_date,status});
function fixture(rows,plans=[]){
  const data={workouts:[],exercises:[],sets:[],workoutPlans:plans,trainingPlans:[syntheticTrainingPlan()]};
  const status=Object.fromEntries(Object.keys(data).map(key=>[key,'ready']));
  for(const [date,group,phases,extra] of rows){
    const id='w'+data.workouts.length;
    data.workouts.push({source_record_id:id,workout_date:date,is_canonical:true});
    data.exercises.push({source_record_id:id+'ex',workout_source_record_id:id,muscle_group:group,...extra});
    for(const [i,phase] of phases.entries())data.sets.push({source_record_id:id+'s'+i,workout_source_record_id:id,exercise_source_record_id:id+'ex',phase,set_index:i});
  }
  return {data,status};
}
function read({data,status},options={}){
  const sessions=data.workouts.map(w=>({w,summary:trainingSessionSummary(w,data,status)}));
  return coachBalance({sessions,data,status,...period,...options});
}
const work=n=>Array(n).fill('working');
test('Muscle assignment remains literal and singular, with explicit primary taking precedence',()=>{
  assert.equal(groupFor({muscle_group:' Perna '}),'Pernas');
  assert.equal(groupFor({muscle_group:'BICEPS',primary_group:' Costas ',secondary_groups:['Ombros']}),'Costas');
  assert.equal(groupFor({muscle_group:'Bíceps / Ombros'}),'Bíceps / Ombros');
  assert.equal(groupFor({muscle_group:'Não informado',exercise:'Rosca',secondary_groups:['Bíceps']}),null);
  assert.equal(groupFor({muscle_group:'Gluteos'}),'Glúteos');
});
test('7 closed days, primary work only, band endpoints, no new assignments or duplicates',()=>{
  const f=fixture([
    ['2026-03-04','Pernas',work(20)],
    ['2026-02-24','Pernas',work(10)],
    ['2026-02-25','Peito',['warmup',...work(10),'drop','rest_pause','other'],{secondary_groups:['Tríceps']}],
    ['2026-02-26','Costas',work(17)],
    ['2026-03-03','Tríceps',work(4)],
    ['2026-03-03','triceps',work(1)],
    ['2026-03-03','bíceps',work(10)],
    ['2026-03-03','Grupo composto',work(3)],
    ['2026-03-05','Futuro',work(10)]
  ]);
  f.data.workouts.push({...f.data.workouts[2]});f.data.sets.push({...f.data.sets[32]});
  const before=structuredClone(f);
  const r=read(f),g=Object.fromEntries(r.groups.map(row=>[row.name,row]));
  assert.deepEqual(f,before);
  assert.equal(r.weekStart,'2026-02-25');
  assert.equal(r.weekSessions,6);
  assert.equal(r.monthSessions,5);
  assert.equal(r.monthlyPlan,null);
  assert.equal(r.weeklyPlan,3);
  assert.equal(r.partial,false);
  assert.equal(g.Peito.sets,10);assert.equal(g.Peito.zone,'within');
  assert.equal(g.Costas.zone,'above');assert.equal(g.Tríceps.zone,'below');assert.equal(g.Tríceps.sets,5);
  assert.equal(g.Bíceps.zone,'within');
  assert.equal(g['Grupo composto'].zone,'unrated');
  assert.equal(g.Pernas.sets,null);assert.equal(g.Pernas.days,0);
  assert.equal(r.preferredGroup,'Peito');
  assert.ok(!g.Futuro);
});
test('Streak counts consecutive 7-day blocks and monthly plans come solely from dated records',()=>{
  const f=fixture([['2026-03-02','Costas',work(6)],['2026-02-23','Pernas',work(1)],['2026-02-08','Peito',work(3)]],
    [plan('a','2026-03-01'),plan('a','2026-03-01'),plan('b','2026-03-31'),plan('c','2026-04-01'),plan('d','2026-03-14','cancelled'),plan('e',null)]);
  const r=read(f);
  assert.equal(r.monthStart,'2026-03-01');assert.equal(r.monthEnd,'2026-03-31');
  assert.equal(r.monthSessions,1);assert.equal(r.monthlyPlan,2);
  assert.equal(r.streak,2);assert.equal(r.streakStart,'2026-02-18');
  assert.equal(r.preferredGroup,'Peito');
  const legs=r.groups.find(g=>g.name==='Pernas');
  assert.equal(legs.sets,null);assert.equal(legs.zone,'missing');assert.equal(legs.days,9);
  f.data.workoutPlans.push(plan('a','2026-03-08'));
  assert.equal(read(f).monthlyPlan,null);assert.equal(read(f).planState,'invalid');
  f.data.trainingPlans.push({...f.data.trainingPlans[0]});
  assert.equal(read(f).weeklyPlan,null);
});
test('No artificial zero for empty windows, failed reads, or unknown phases',()=>{
  const empty=read(fixture([]));assert.equal(empty.streak,null);assert.equal(empty.weekSessions,null);
  assert.equal(empty.monthSessions,null);assert.equal(empty.preferredGroup,null);assert.deepEqual(empty.groups,[]);
  const f=fixture([['2026-03-03','Costas',['working','unknown']],['2026-03-03','Pernas',['warmup','unknown']],['2026-03-02',null,['working']]]);
  const r=read(f);assert.equal(r.partial,true);assert.equal(r.unknownSets,2);assert.equal(r.unassignedSets,1);
  assert.equal(r.groups[0].sets,1);assert.equal(r.groups[0].zone,'partial');assert.equal(r.groups[1].sets,null);
  f.status.sets='error';const noSets=read(f);assert.equal(noSets.weekSessions,3);assert.equal(noSets.unknownSets,null);
  assert.ok(noSets.groups.every(row=>row.sets===null));
  f.status.workouts='error';assert.equal(read(f).weekSessions,null);assert.deepEqual(read(f).groups,[]);
});
test('Leap month includes the final date and a later weekly plan is not retroactive',()=>{
  const f=fixture([['2024-02-29','Peito',work(2)]],[plan('a','2024-02-29')]);
  const r=read(f,{today:'2024-02-29',start:'2024-02-01',end:'2024-02-28'});
  assert.equal(r.monthEnd,'2024-02-29');assert.equal(r.monthSessions,1);assert.equal(r.weekSessions,null);
  assert.equal(r.monthlyPlan,1);assert.equal(r.weeklyPlan,null);assert.equal(r.streak,null);
});
test('Display mapping uses clear prefixes only, never replacing a stored label or consulting secondary fields',()=>{
  for(const [exercise,expected] of [
    ['Abdominal sentado máquina Life Fitness','Abdômen'],['Bíceps Scott bilateral','Bíceps'],
    ['Deltoide voador ao contrário máquina Boost','Ombros'],['Extensão de tríceps','Tríceps'],
    ['Pulldown corda na polia','Costas'],['Puxada alta pegada neutra','Costas'],
    ['SHOULDER PRESS','Ombros'],['  supino  inclinado máquina Boost','Peito'],
    ['Cadeira extensora','Quadríceps'],['Mesa flexora','Posteriores da coxa']
  ]){
    assert.equal(getDisplayGroup({exercise}),expected);
    assert.equal(getDisplayGroup({exercise,primary_group:'Outro'}),'Outro');
    assert.equal(groupFor({exercise}),null);
  }
  for(const exercise of [null,'Voador','Rosca','Remada alta','Puxada','Tríceps','Supino inclinado + rosca',
    'Leg press panturrilha','Supino reto pegada fechada','Outro · shoulder press','Puxada alta ou supino']){
    assert.equal(getDisplayGroup({exercise,secondary_groups:['Ombros'],machine:'Shoulder press'}),null);
  }
});
test('Weekly projection separates possible phases from working sets and counts inferred assignments once',()=>{
  const f=fixture([
    ['2026-03-03','Peito',['working']],
    ['2026-03-03',null,[null,'unknown','warmup','drop','rest_pause','other'],{exercise:'Supino inclinado'}],
    ['2026-03-02',null,['working'],{exercise:'Shoulder press'}],
    ['2026-03-01','Bíceps',[null,null],{exercise:'Bíceps Scott'}],
    ['2026-03-01',null,['working'],{exercise:'Rosca'}],
    ['2026-02-23',null,['working'],{exercise:'Abdominal sentado'}]
  ]);
  f.data.sets.push({...f.data.sets[1]});
  const before=structuredClone(f);
  const r=read(f),g=Object.fromEntries(r.groups.map(row=>[row.name,row]));
  assert.deepEqual(f,before);
  assert.equal(g.Peito.sets,1);assert.equal(g.Peito.possible,2);assert.equal(g.Peito.inferred,2);
  assert.equal(g.Peito.zone,'partial');assert.equal(g.Peito.lastInferred,false);
  assert.equal(g.Ombros.sets,1);assert.equal(g.Ombros.possible,0);assert.equal(g.Ombros.inferred,1);
  assert.equal(g.Ombros.zone,'partial');assert.equal(g.Ombros.lastInferred,true);
  assert.equal(g.Bíceps.sets,null);assert.equal(g.Bíceps.possible,2);assert.equal(g.Bíceps.zone,'partial');
  assert.equal(g.Abdômen.sets,null);assert.equal(g.Abdômen.possible,0);assert.equal(g.Abdômen.lastInferred,true);
  assert.equal(r.inferredSets,3);assert.equal(r.unknownSets,4);assert.equal(r.unassignedSets,1);assert.equal(r.partial,true);
});
test('Recent regular groups outrank older one-offs, counting days not sessions, unknown phases eligible as references',()=>{
  const f=fixture([
    ['2026-02-03','Pernas',work(3)],
    ['2026-02-05','Peito',work(2)],
    ['2026-02-05','Peito',work(4)],
    ['2026-02-21','Bíceps',['warmup','drop','other']],
    ['2026-02-04',null,[null],{exercise:'Puxada alta'}],
    ['2026-02-26',null,['unknown'],{exercise:'Puxada alta'}],
    ['2026-02-20','Ombros',work(1)],
    ['2026-03-02','Ombros',work(1)]
  ]);
  const r=read(f),g=Object.fromEntries(r.groups.map(row=>[row.name,row]));
  assert.equal(g.Peito.recentDays,1);assert.equal(g.Pernas.recentDays,0);assert.equal(g.Bíceps.recentDays,0);
  assert.equal(g.Costas.recentDays,2);assert.equal(g.Costas.sets,null);assert.equal(g.Costas.possible,1);
  assert.equal(g.Ombros.recentDays,2);assert.equal(r.preferredGroup,'Costas');
  const one=read(fixture([['2026-02-05','Peito',[null]],['2026-03-03','Ombros',work(3)]]));
  assert.equal(one.preferredGroup,'Peito');
});
