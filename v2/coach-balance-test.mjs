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
  assert.equal(r.partial,true);assert.equal(r.unassignedSets,3);
  assert.equal(g.Peito.sets,10);assert.equal(g.Peito.zone,'within');
  assert.equal(g.Costas.zone,'above');assert.equal(g.Tríceps.zone,'below');assert.equal(g.Tríceps.sets,5);
  assert.equal(g.Bíceps.zone,'within');
  assert.ok(!g['Grupo composto']);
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
test('Display mapping uses clear prefixes only, keeps valid specific labels and ignores secondary fields',()=>{
  for(const [exercise,expected] of [
    ['Abdominal sentado máquina Life Fitness','Abdômen'],['Bíceps Scott bilateral','Bíceps'],
    ['Deltoide voador ao contrário máquina Boost','Ombros'],['Extensão de tríceps','Tríceps'],
    ['Pulldown corda na polia','Costas'],['Puxada alta pegada neutra','Costas'],
    ['SHOULDER PRESS','Ombros'],['  supino  inclinado máquina Boost','Peito'],
    ['Cadeira extensora','Pernas'],['Mesa flexora','Pernas']
  ]){
    assert.equal(getDisplayGroup({exercise}),expected);
    assert.equal(getDisplayGroup({exercise,primary_group:'Outro'}),expected);
    assert.equal(getDisplayGroup({exercise,primary_group:'Tríceps'}),'Tríceps');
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
  assert.equal(g.Peito.recentDays,1);assert.ok(!g.Pernas);assert.equal(g.Bíceps.recentDays,0);
  assert.equal(g.Costas.recentDays,2);assert.equal(g.Costas.sets,null);assert.equal(g.Costas.possible,1);
  assert.equal(g.Ombros.recentDays,2);assert.equal(r.preferredGroup,'Costas');
  const one=read(fixture([['2026-02-05','Peito',[null]],['2026-03-03','Ombros',work(3)]]));
  assert.equal(one.preferredGroup,'Peito');
});

const december={today:'2026-12-23',start:'2026-11-25',end:'2026-12-22'};
test('Current groups collapse old labels and separate specific glute and calf work from legs once',()=>{
  const f=fixture([
    ['2026-12-09','Gluteo',work(2)],
    ['2026-12-16','Pernas',work(2),{exercise:'Elevação pélvica na máquina'}],
    ['2026-12-16','Perna',work(2),{exercise:'Glúteo unilateral'}],
    ['2026-12-16','Pernas',work(2),{exercise:'Adutora'}],
    ['2026-12-16','Pernas',work(2),{exercise:'Abdutora'}],
    ['2026-12-21','Pernas',work(2),{exercise:'Leg press horizontal'}],
    ['2026-12-21','Quadríceps',work(2),{exercise:'Cadeira extensora'}],
    ['2026-12-21','Posterior de coxa',work(2),{exercise:'Mesa flexora'}],
    ['2026-12-10','Pernas',work(2),{exercise:'Panturrilha máquina'}],
    ['2026-12-13','Pernas',work(2),{exercise:'Panturrilha na máquina'}],
    ['2026-12-01','Costas e Bíceps',work(2)],['2026-12-15','Mobilidade',work(2)],
    ['2026-11-20','Superior',work(2)],['2026-11-24','Glúteo',work(1)],
    ['2026-11-23','Bíceps',work(1)],['2026-11-25','Peito',work(2)]
  ]);
  const before=structuredClone(f);
  const r=read(f,december),g=Object.fromEntries(r.groups.map(row=>[row.name,row]));
  assert.deepEqual(f,before);
  assert.deepEqual(Object.keys(g).sort(),['Glúteos','Panturrilhas','Peito','Pernas']);
  assert.equal(g.Glúteos.days,7);assert.equal(g.Glúteos.sets,4);assert.equal(g.Glúteos.inferred,4);
  assert.equal(g.Pernas.days,2);assert.equal(g.Pernas.sets,10);assert.equal(g.Pernas.inferred,0);
  assert.equal(g.Panturrilhas.days,10);assert.equal(g.Panturrilhas.sets,null);assert.equal(g.Panturrilhas.weekRecorded,false);
  assert.equal(g.Peito.days,28);assert.equal(g.Peito.inWindow,true);
  assert.equal(r.groups.reduce((s,g)=>s+(g.sets??0),0),14);
  assert.equal(r.inferredSets,4);
});
test('Distinguish a missing group from zero identified working sets, uncertain phases and today',()=>{
  const f=fixture([
    ['2026-12-03','Ombros',work(3)],['2026-12-15','Peito',work(2)],
    ['2026-12-17','Peito',['warmup','other']],['2026-12-18','Glúteo',[null]],
    ['2026-12-23','Bíceps',work(3)],['2026-12-23','Ombros',work(4)]
  ]);
  const g=Object.fromEntries(read(f,december).groups.map(row=>[row.name,row]));
  assert.equal(g.Ombros.days,0);assert.equal(g.Ombros.sets,null);assert.equal(g.Ombros.zone,'missing');
  assert.equal(g.Peito.sets,0);assert.equal(g.Peito.weekRecorded,true);
  assert.equal(g.Glúteos.sets,null);assert.equal(g.Glúteos.possible,1);
  assert.equal(g.Bíceps.days,0);assert.equal(g.Bíceps.inWindow,false);assert.equal(g.Bíceps.sets,null);
});
test('Current weekly frequency gives a prorated month-to-date reference, not a dated plan or adherence',()=>{
  const f=fixture([1,3,5,6,8,9,11,12,15,16,21].map(d=>['2026-12-'+String(d).padStart(2,'0'),'Peito',work(1)]));
  const p=f.data.trainingPlans[0];
  p.document_date=p.training_plan.documented_on=p.training_plan.received_on=december.today;
  const b=read(f,december);
  assert.equal(b.monthSessions,11);assert.equal(b.monthExpected,10);assert.equal(b.monthlyPlan,null);
  assert.equal(b.weeklyPlan,3);assert.equal(b.weekSessions,2);assert.equal(b.weeklyGap,1);
  assert.equal(b.streak,4);
  f.status.trainingPlans='error';
  const unavailable=read(f,december);
  assert.equal(unavailable.monthExpected,null);assert.equal(unavailable.weeklyGap,null);
  assert.equal(unavailable.streak,4);
  assert.equal(read(fixture([]),december).weeklyGap,null);
});

test('Summary combines typed and untyped primary records once without changing strict set counts or zones',()=>{
  const f=fixture([
    ['2026-12-16','Peito',['working',null,'unknown','warmup','other','drop','rest_pause',null,null,null]],
    ['2026-12-17','Peito',work(7)],
    ['2026-12-18','Bíceps',work(10)],
    ['2026-12-19','Tríceps',work(11)],
    ['2026-12-20',null,[null,null],{exercise:'Shoulder press'}],
    ['2026-12-12','Panturrilhas',work(3)],
    ['2026-12-22','Abdômen',['warmup','other']]
  ]);
  f.data.sets[7].notes='Ajuste de carga';
  f.data.sets[8].technique='Rest pause';
  f.data.sets[9].notes='Aquecimento com halteres';
  f.data.sets.push({...f.data.sets[1]});
  const before=structuredClone(f);
  const g=Object.fromEntries(read(f,december).groups.map(row=>[row.name,row]));
  assert.deepEqual(f,before);
  assert.deepEqual([g.Peito.sets,g.Peito.possible,g.Peito.zone],[8,2,'partial']);
  assert.deepEqual([g.Peito.displaySets,g.Peito.light],[10,'ok']);
  assert.deepEqual([g.Bíceps.displaySets,g.Bíceps.light],[10,'ok']);
  assert.deepEqual([g.Tríceps.displaySets,g.Tríceps.light],[11,'high']);
  assert.deepEqual([g.Ombros.sets,g.Ombros.displaySets,g.Ombros.light],[null,2,'low']);
  assert.deepEqual([g.Panturrilhas.sets,g.Panturrilhas.displaySets,g.Panturrilhas.light],[null,0,'none']);
  assert.deepEqual([g.Abdômen.sets,g.Abdômen.displaySets,g.Abdômen.light],[0,0,'none']);
});
test('Unavailable week, today-only group, missing links and failed reads do not manufacture recorded zeros',()=>{
  const past=['2026-12-13','Peito',work(1)],recent=['2026-12-21','Costas',work(1)];
  const unknown=row=>assert.deepEqual([row.displaySets,row.light],[null,'unknown']);
  unknown(read(fixture([past]),december).groups[0]);
  unknown(read(fixture([recent,['2026-12-23','Tríceps',work(1)]]),december).groups.find(g=>g.name==='Tríceps'));
  const missing=fixture([past,recent,['2026-12-19','Ombros',[]]]);
  read(missing,december).groups.forEach(unknown);
  const failed=fixture([past,recent]);failed.status.sets='error';
  read(failed,december).groups.forEach(unknown);
  const noBand=read(fixture([recent]),{...december,bands:{}}).groups[0];
  assert.deepEqual([noBand.displaySets,noBand.light],[1,'unknown']);
});
