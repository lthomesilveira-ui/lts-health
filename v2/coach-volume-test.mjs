import assert from 'node:assert/strict';
import test from 'node:test';
import {coachVolume} from './src/coach-volume.js';
import {trainingSessionSummary} from './src/training-session-summary.js';
import {shift} from './src/week-model.js';

const today='2026-01-19',start=shift(today,-28),end=shift(today,-1);
const fixture=()=>{
  const data={workouts:[],exercises:[],sets:[],sourceMetrics:[]};
  const status={workouts:'ready',exercises:'ready',sets:'ready',sourceMetrics:'ready'};
  for(let i=0;i<4;i++){
    const workout_date=shift(start,i*7+6),workout_source_record_id='w'+i,exercise_source_record_id='e'+i;
    data.workouts.push({workout_date,source_record_id:workout_source_record_id,is_canonical:true});
    data.exercises.push({source_record_id:exercise_source_record_id,workout_source_record_id,exercise:'Remada'});
    data.sets.push({workout_source_record_id,exercise_source_record_id,source_record_id:'s'+i,phase:'working',weight:[40,40,45,55][i],weight_unit:'kg',reps_numeric:10});
    for(let day=0;day<7;day++){
      const metric_date=shift(start,i*7+day);
      data.sourceMetrics.push({metric_type:'sleep_duration_h',metric_date,source_record_id:metric_date,
        source_name:'Relógio A',source_family:'one',canonical_status:'canonical',unit:'h',value:i<2?8:7.5});
    }
  }
  return {data,status,today,start,end};
};
function calculate(args=fixture()){
  const sessions=[...args.data.workouts].reverse().map(w=>({w,summary:trainingSessionSummary(w,args.data,args.status)}));
  const snapshot=JSON.stringify({...args,sessions});
  const result=coachVolume({...args,sessions});
  assert.equal(JSON.stringify({...args,sessions}),snapshot);
  return result;
}

test('Four closed weeks, aligned nights, trend compares average weeks and flags a concurrent decline',()=>{
  const input=fixture();
  input.data.sets.push({...input.data.sets[0]});
  input.data.sourceMetrics.push({...input.data.sourceMetrics[0]});
  const result=calculate(input);
  assert.deepEqual(result.weeks.map(w=>w.kg),[400,400,450,550]);
  assert.equal(result.weeks[0].start,start);
  assert.equal(result.weeks[3].end,end);
  assert.deepEqual(result.weeks.map(w=>w.nights),[7,7,7,7]);
  assert.deepEqual([result.span,result.percent,result.trend,result.sleepMinutes,result.sleepTrend],[4,25,'up',-30,'down']);
  assert.match(result.alert,/Mais volume e menos sono/);
});

test('Weekly fallback is labeled and does not jump a missing or open week',()=>{
  const input=fixture();
  input.data.workouts.shift();
  let result=calculate(input);
  assert.equal(result.weeks[0].kg,null);
  assert.equal(result.span,2);
  assert.equal(result.percent,22.2);
  assert.equal(result.alert,null);
  assert.equal(result.comparison,'Última semana × anterior');
  input.data.workouts.at(-1).workout_date=today;
  result=calculate(input);
  assert.equal(result.weeks.at(-1).kg,null);
  assert.equal(result.trend,null);
  assert.equal(result.alert,null);
});

test('Warmups and extensions never count, excluded work makes the week partial and prevents a verdict',()=>{
  const input=fixture(),base=input.data.sets.at(-1);
  for(const phase of ['warmup','rest_pause','drop','other'])input.data.sets.push({...base,phase,source_record_id:phase});
  input.data.sets.push({...base,weight:'12,5',reps_numeric:4,source_record_id:'decimal'});
  let result=calculate(input);
  assert.equal(result.weeks.at(-1).kg,600);
  assert.equal(result.weeks.at(-1).partial,false);
  const invalid=[
    {weight_unit:'lb'},{weight_unit:'plate_index'},{weight_unit:null},{weight:0},{weight_is_approximate:true},
    {notes:'Carga aproximada.'},{load_convention:'per_side'},{reps_numeric:4.5},{reps_raw:'10+2'},
    {technique:'assistida'},{phase:null},{reps_numeric:null},{weight:NaN}
  ];
  invalid.forEach((patch,i)=>input.data.sets.push({...base,...patch,source_record_id:'bad'+i}));
  result=calculate(input);
  assert.equal(result.weeks.at(-1).kg,600);
  assert.equal(result.weeks.at(-1).excluded,invalid.length);
  assert.equal(result.weeks.at(-1).partial,true);
  assert.equal(result.trend,null);
  assert.equal(result.alert,null);
});

test('Mixed sources, partial nights, mismatched gaps or a failed read never trigger a sleep alert',()=>{
  for(const edit of [
    ({data})=>data.sourceMetrics.at(-1).source_name='Relógio B',
    ({data})=>data.sourceMetrics.at(-1).known_partial=true,
    ({data})=>data.sourceMetrics.at(-1).value=0,
    ({data})=>data.sourceMetrics.splice(-3),
    ({data})=>data.sourceMetrics.push({...data.sourceMetrics.at(-1),value:6,source_record_id:'conflict'}),
    ({status})=>status.sourceMetrics='error'
  ]){
    const input=fixture();edit(input);
    const result=calculate(input);
    assert.equal(result.trend,'up');
    assert.equal(result.sleepTrend,null);
    assert.ok(result.sleepReason);
    assert.equal(result.alert,null);
  }
  const input=fixture();
  input.data.sourceMetrics=input.data.sourceMetrics.filter((_,i)=>i%7<5);
  assert.equal(calculate(input).sleepTrend,'down');
});

test('Thresholds, failed training reads and body-weight assistance are conservative',()=>{
  const input=fixture();
  input.data.sets.forEach((row,i)=>row.weight=i<2?50:51);
  assert.equal(calculate(input).trend,'flat');
  input.data.sets.at(-1).weight=35;
  assert.equal(calculate(input).trend,'down');
  assert.equal(calculate(input).alert,null);
  input.data.exercises.at(-1).exercise='Barra assistida';
  assert.equal(calculate(input).weeks.at(-1).kg,null);
  input.status.sets='error';
  const result=calculate(input);
  assert.ok(result.weeks.every(w=>w.kg===null));
  assert.equal(result.trend,null);
  assert.equal(result.alert,null);
});

test('Unclassified and no-total-inference rows contribute only to descriptive totals, never a recovery verdict',()=>{
  const input=fixture();
  input.data.sets.forEach((row,i)=>{
    row.phase=i===0?'working':null;
    row.load_convention='user_reported_kg_no_total_inference';
  });
  const base=input.data.sets.at(-1);
  for(const phase of ['warmup','rest_pause','drop','ajuste'])input.data.sets.push({...base,source_record_id:phase,phase});
  input.data.sets.push({...base,source_record_id:'warm',notes:'Aquecimento'});
  const result=calculate(input);
  assert.equal(result.reference,true);
  assert.deepEqual(result.weeks.map(w=>w.kg),[null,null,null,null]);
  assert.deepEqual(result.weeks.map(w=>w.recordedKg),[400,400,450,550]);
  assert.deepEqual(result.weeks.map(w=>[w.recordedSets,w.primary]),[[1,1],[1,1],[1,1],[1,1]]);
  assert.deepEqual([result.referenceSpan,result.referencePercent,result.referenceTrend],[4,25,'up']);
  assert.deepEqual([result.trend,result.percent,result.sleepMinutes,result.alert],[null,null,-30,null]);
});

test('Reference uses a consistent definition across weeks, requires 70% set coverage, and never invents a total from sides',()=>{
  const input=fixture(),base=input.data.sets.at(-1);
  base.phase=null;
  for(let n=0;n<6;n++)input.data.sets.push({...base,source_record_id:'extra'+n});
  const reported='user_reported_kg_no_total_inference';
  input.data.sets.push({...base,source_record_id:'side',load_convention:reported,both_sides:true});
  input.data.sets.push({...base,source_record_id:'reps',reps_convention:'per_leg'});
  input.data.sets.push({...base,source_record_id:'estimated',weight_is_approximate:true});
  let result=calculate(input),week=result.weeks.at(-1);
  assert.deepEqual([week.recordedSets,week.primary,week.recordedKg,week.recordedPartial,week.lowCoverage],[7,10,3850,true,false]);
  assert.equal(result.referenceSpan,4);
  assert.equal(result.alert,null);
  input.data.sets.push({...base,source_record_id:'missing',weight:null});
  result=calculate(input);week=result.weeks.at(-1);
  assert.deepEqual([week.recordedSets,week.primary,week.recordedKg,week.lowCoverage],[7,11,3850,true]);
  assert.equal(result.reference,true);
  assert.equal(result.referenceTrend,null);
  assert.equal(result.referencePercent,null);
  assert.ok(result.reason);
  assert.equal(result.alert,null);
});

test('Unknown session coverage prevents a descriptive percent even if all remaining sets are readable',()=>{
  const input=fixture();
  input.data.exercises.push({...input.data.exercises.at(-1),source_record_id:'unlinked'});
  let result=calculate(input);
  assert.equal(result.weeks.at(-1).lowCoverage,true);
  assert.equal(result.referencePercent,null);
  assert.equal(result.weeks.at(-1).recordedKg,550);
  assert.equal(result.alert,null);
  input.status.exercises='error';
  result=calculate(input);
  assert.equal(result.reference,false);
  assert.equal(result.weeks.at(-1).recordedKg,null);
});

test('Normalize pooled reference kg by eligible sets, not reported rows or an unweighted weekly mean',()=>{
  const input=fixture();
  const eligible=[53,83,55,42],primary=[60,95,60,46];
  input.data.sets=input.data.sets.flatMap((row,i)=>Array.from({length:primary[i]},(_,j)=>({
    ...row,source_record_id:'entry-'+i+'-'+j,phase:null,weight:[35,45,50,55][i],
    load_convention:'user_reported_kg_no_total_inference',reps_numeric:j<eligible[i]?10:null
  })));
  input.data.sourceMetrics.forEach(m=>m.value=8);
  const result=calculate(input);
  const {before,after,trend,percent}=result.normalized;
  assert.equal(result.referenceSpan,4);
  assert.equal(result.referenceTrend,'down');
  assert.equal(result.trend,null);
  assert.deepEqual(before,{sets:136,sessions:2,kg:55900,perSet:55900/136});
  assert.deepEqual(after,{sets:97,sessions:2,kg:50600,perSet:50600/97});
  assert.equal(trend,'up');
  assert.equal(percent,26.9);
  assert.match(result.interpretation,/sono estável e menos séries \(136 → 97\).*volume registrado caiu, mas a média por série subiu/);
  assert.equal(result.alert,null);
});

test('Only sessions contributing eligible sets are counted across the chosen pair of weeks',()=>{
  const input=fixture(),{data}=input;
  data.workouts.shift();
  data.sets.push({...data.sets[2],source_record_id:'two-sets-in-one'});
  const extra={...data.workouts.at(-1),source_record_id:'split'};
  data.workouts.push(extra);
  const ex={...data.exercises.at(-1),workout_source_record_id:'split',source_record_id:'split-ex'};
  data.exercises.push(ex);
  data.sets.push({...data.sets[3],workout_source_record_id:'split',exercise_source_record_id:'split-ex',source_record_id:'split-set'});
  let result=calculate(input);
  assert.equal(result.span,2);
  assert.deepEqual(result.normalized.before,{sets:2,sessions:1,kg:900,perSet:450});
  assert.deepEqual(result.normalized.after,{sets:2,sessions:2,kg:1100,perSet:550});
  assert.match(result.interpretation,/mais sessões \(1 → 2\)/);
  data.sets.at(-1).weight_unit='lb';
  result=calculate(input);
  assert.equal(result.weeks.at(-1).recordedSessions,1);
  assert.equal(result.normalized,null);
  assert.equal(result.interpretation,null);
});

test('A failed sleep comparison neither discards normalization nor adds a sleep claim',()=>{
  const input=fixture();
  input.status.sourceMetrics='error';
  const result=calculate(input);
  assert.equal(result.normalized.percent,25);
  assert.equal(result.alert,null);
  assert.doesNotMatch(result.interpretation,/sono|fadiga/i);
});
