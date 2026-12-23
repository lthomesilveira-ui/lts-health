import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location={search:'?fixture=1'};
const {trainingInsights}=await import('./src/insight-training.js');
const {shift}=await import('./src/week-model.js');

const today='2026-05-04';
const at=offset=>shift(today,offset);
function fixture(){
  const data={sourceMetrics:[],workouts:[],exercises:[],sets:[]};
  const status=Object.fromEntries(Object.keys(data).map(key=>[key,'ready']));
  const point=(offset,type,value,extra={})=>{
    const date=at(offset);
    data.sourceMetrics.push({source_record_id:type+'-'+date,metric_date:date,metric_type:type,value,
      source_name:'Apple Saúde · Relógio sintético',source_family:'health_auto_export',
      unit:type==='sleep_duration_h'?'h':'kcal',canonical_status:'candidate',...extra});
  };
  const night=(offset,hours,extra={})=>point(offset,'sleep_duration_h',hours,extra);
  const active=(offset,value,extra={})=>point(offset,'active_energy_kcal',value,extra);
  const train=(offset,group,phases,exercise='Exercício sintético')=>{
    const workout_date=at(offset),workout_source_record_id='w'+data.workouts.length,
      exercise_source_record_id='e'+data.exercises.length;
    data.workouts.push({source_record_id:workout_source_record_id,workout_date,is_canonical:true});
    data.exercises.push({source_record_id:exercise_source_record_id,workout_source_record_id,workout_date,
      muscle_group:group,exercise});
    for(const phase of phases)data.sets.push({source_record_id:'s'+data.sets.length,exercise_source_record_id,
      workout_source_record_id,workout_date,...(typeof phase==='object'&&phase!==null?phase:{phase})});
  };
  const compute=()=>{
    const before=structuredClone({data,status});
    const items=trainingInsights(data,status,today);
    assert.deepEqual({data,status},before);
    assert.deepEqual(items.map(i=>i.id),['sleep','volume']);
    for(const i of items){
      assert.ok(i.title&&i.headline&&i.action&&i.sample&&Array.isArray(i.details)&&i.period);
      assert.ok(!/NaN|undefined|Infinity|<script>/i.test(JSON.stringify(i)));
      assert.ok(['Moderada','Baixa','Alta'].includes(i.confidence));
    }
    return items;
  };
  return {data,status,night,active,train,compute};
}

test('Weekday adjustment removes a misleading pooled reversal and respects the assigned waking date',()=>{
  const f=fixture();
  for(let w=1;w<=7;w++)for(const d of [0,1]){
    const offset=-7*w+d,short=d===0?w<6:w>=6;
    f.night(offset,short?6:7);
    f.active(offset,(d===0?1000:200)-(short?100:0));
  }
  // A large stand-alone Sunday cannot be paired with a different weekday.
  f.night(-1,6);f.active(-1,3000);
  for(const d of [0,1,-91]){f.night(d,6);f.active(d,9999);}
  const [s]=f.compute();
  assert.match(s.headline,/menor.*500 contra 600 kcal/);
  assert.match(s.sample,/14 dias.*7 noites/);
  assert.match(s.period,/16\/03 a 28\/04\/2026/);
  assert.ok(s.details.some(d=>d.includes('semana')));
  assert.equal(s.confidence,'Baixa');
  assert.match(s.details.join(' '),/Apple Saúde.*provável dia de acordar/);
});

test('Only matched weekday and source pairs count, with no zeros for missing or ambiguous observations',()=>{
  const f=fixture();
  for(let i=1;i<=56;i++){
    const short=i<=28;
    f.night(-i,short?5.5:7.5);
    f.active(-i,short?700:820,{source_name:short?'Relógio A':'Relógio B'});
  }
  assert.equal(f.compute()[0].empty,true);
  for(const row of f.data.sourceMetrics)if(row.metric_type==='active_energy_kcal')row.source_name='Relógio A';
  f.data.sourceMetrics.push({...f.data.sourceMetrics[0]});
  f.active(-2,2060,{source_record_id:'conflict'});
  f.data.sourceMetrics.find(r=>r.metric_date===at(-3)).known_partial=true;
  f.data.sourceMetrics.find(r=>r.metric_date===at(-4)).canonical_status='held';
  f.data.sourceMetrics.find(r=>r.metric_date===at(-5)).value=0;
  f.data.sourceMetrics.find(r=>r.metric_date===at(-6)).value=25;
  f.data.sourceMetrics.find(r=>r.metric_date===at(-7)).unit='min';
  f.data.sourceMetrics=f.data.sourceMetrics.filter(r=>!(r.metric_date===at(-8)&&r.metric_type==='active_energy_kcal'));
  const [s]=f.compute();
  assert.match(s.headline,/700 contra 820 kcal/);
  assert.match(s.sample,/49 dias/);assert.equal(s.confidence,'Moderada');
  f.status.sourceMetrics='error';
  assert.equal(f.compute()[0].empty,true);
});

test('Do not infer a pattern from weekdays present on just one side or from a single outlier',()=>{
  const f=fixture();
  for(let w=1;w<=10;w++)for(const offset of [-7*w,-7*w+1]){
    f.night(offset,offset%7===0?5:8);f.active(offset,offset%7===0?370:900);
  }
  assert.equal(f.compute()[0].empty,true);
  f.night(-77,8);f.active(-77,1900);
  f.night(-76,5);f.active(-76,40);
  assert.equal(f.compute()[0].empty,true);
});

test('Sessions on one date are combined, no zero for rest days, incomplete sessions excluded',()=>{
  const f=fixture();
  for(let i=1;i<=28;i++){
    f.night(-i,i<=14?6:8);
    if(i%7===0)continue;
    f.train(-i,'Costas',['working','warmup','drop','rest_pause']);
    if(i>14)f.train(-i,'Costas',['working','working']);
  }
  f.train(-1,'Peito',[]);
  f.data.sets.push({...f.data.sets[0]});
  const [setsOnly]=f.compute();
  assert.match(setsOnly.headline,/2 contra 4 séries/);
  assert.match(setsOnly.sample,/23 dias/);
  for(let i=1;i<=28;i++)f.active(-i,440);
  const [both]=f.compute();
  assert.match(both.headline,/440 kcal/);
  assert.ok(both.details.some(d=>d.includes('2 séries em 11 dias')&&d.includes('4 séries em 12 dias')));
  f.status.sets='loading';
  assert.equal(f.compute()[1].empty,true);
  assert.ok(!f.compute()[0].details.some(d=>d.includes('2 séries em 11 dias')));
});

test('Working versus unstated phases by group, unique dates, aliases, extensions, warmups and date bounds',()=>{
  const f=fixture();
  f.train(-7,'Pernas',['working','unknown',null,'drop','rest_pause','warmup','other',
    {phase:'working',notes:'Aquecimento leve'},{phase:'working',technique:'drop'}],'Elevação pélvica');
  f.train(-4,'Peitoral',['working','working','working']);
  f.train(-4,'Peito',['working','unknown']);
  f.train(-2,null,['working','unknown']);
  f.train(-8,'Costas',['working']);
  f.train(0,'Costas',['working']);
  f.data.workouts.push({...f.data.workouts[0]});
  f.data.sets.push({...f.data.sets[0]});
  const v=f.compute()[1];
  assert.match(v.sample,/3 dias.*10 séries/);
  assert.match(v.headline,/Glúteos/);
  const detail=v.details.join('\n');
  assert.match(detail,/6 séries marcadas como trabalho e 4 sem tipo/);
  assert.match(detail,/Peito · 4 séries de trabalho e 1 sem tipo/);
  assert.match(detail,/Glúteos · 1 série de trabalho e 2 sem tipo/);
  assert.match(detail,/Sem grupo · 1 série de trabalho e 1 sem tipo/);
  assert.doesNotMatch(detail,/Costas|Pernas|Peitoral/);
  assert.match(v.period,/27\/04 a 03\/05\/2026/);
});

test('Do not invent a zero on an empty, conflicting, quarantined or unavailable week',()=>{
  const f=fixture();
  assert.equal(f.compute()[1].empty,true);
  f.train(-2,'Costas',['working']);
  f.data.sets.push({...f.data.sets[0],workout_date:at(-1)});
  assert.equal(f.compute()[1].empty,true);
  f.data.sets.pop();
  f.data.workouts[0].record_status='quarantined';
  assert.equal(f.compute()[1].empty,true);
  delete f.data.workouts[0].record_status;
  for(const key of ['exercises','sets','workouts']){
    f.status[key]='error';assert.equal(f.compute()[1].empty,true);f.status[key]='ready';
  }
  f.data.sets[0].phase=null;
  const v=f.compute()[1];
  assert.doesNotMatch(v.headline,/0 série/);
  assert.equal(v.confidence,'Baixa');
});

test('A small average gap remains descriptive, not evidence of lower performance',()=>{
  const f=fixture();
  for(let i=1;i<=42;i++){
    f.night(-i,i<=21?6:8);
    f.active(-i,i<=21?599:600);
  }
  const [s]=f.compute();
  assert.match(s.headline,/mudou pouco.*599 contra 600/);
  assert.ok(s.details.some(d=>d.includes('abaixo de 5%')));
  assert.ok(s.score<50);
});
