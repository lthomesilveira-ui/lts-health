import test from 'node:test';
import assert from 'node:assert/strict';
import {localDay,shift} from './src/week-model.js';
import {withMeals} from './src/native-meal-model.js';
import {trendCalendar,trendsModel} from './src/trends-model.js';

const today='2026-12-31';
const status=Object.fromEntries(['nutrition','sourceMetrics','meals','mealEntries','workouts','body'].map(k=>[k,'ready']));
const kg=(measured_at,weight_kg,device_name='Balança A')=>({measured_at,weight_kg,device_name,source:'Balança sintética'});
const session=(workout_date,id)=>({workout_date,is_canonical:true,source_record_id:id});
const fixture=()=>{
  const data={nutrition:[],sourceMetrics:[],body:[],meals:[],workouts:[],mealEntries:[]};
  for(let age=-1;age<=57;age++){
    const date=shift(today,-age),inRange=age>=1&&age<=56;
    data.nutrition.push({nutrition_date:date,source_record_id:'food'+age,source:'Diário',
      calories_kcal:inRange?2000+age:9900,protein_g:inRange?120-age:900});
    data.sourceMetrics.push({metric_date:date,metric_type:'sleep_duration_h',unit:'h',value:!inRange?23:age<=7?8:7,
      source_name:'Relógio',source_record_id:'night'+age,canonical_status:'canonical'});
    if(age!==0)data.body.push(kg(date,inRange?80+age:200));
    data.workouts.push(session(date,'w'+age));
  }
  return data;
};
const card=(data,key,changed={})=>trendsModel(data,{...status,...changed},7,today).cards.find(c=>c.key===key);

test('SP midnight, leap day, adjacent windows, no rolling over to today',()=>{
  assert.equal(localDay(new Date('2027-01-01T02:59:59Z')),today);
  assert.equal(localDay(new Date('2027-01-01T03:00:00Z')),'2027-01-01');
  assert.equal(trendCalendar('28','2024-03-01').current.end,'2024-02-29');
  assert.equal(trendCalendar('30',today).days,7);
  for(const [n,bounds] of [[7,['2026-12-17','2026-12-23','2026-12-24','2026-12-30']],
    [28,['2026-11-05','2026-12-02','2026-12-03','2026-12-30']]]){
    const {current,previous}=trendCalendar(n,today);
    assert.deepEqual([previous.start,previous.end,current.start,current.end],bounds);
    assert.equal(new Set(previous.dates.concat(current.dates)).size,n*2);
  }
});
for(const n of [7,28])test(n+' days with complete coverage and unrounded deltas',()=>{
  const data=fixture(),copy=structuredClone(data);
  const {cards}=trendsModel(data,status,String(n),today);
  assert.deepEqual(cards.map(c=>c.key),['energy','protein','weight','training','sleep']);
  for(const {current,previous,delta} of cards){
    assert.equal(current.values.length,n);
    assert.equal(previous.values.length,n);
    assert.equal(current.records,n);
    assert.equal(previous.records,n);
    assert.equal(delta,current.value-previous.value);
  }
  assert.deepEqual(cards.map(c=>c.current.value),[2000+(n+1)/2,120-(n+1)/2,81,n,7+7/n]);
  assert.deepEqual(cards.map(c=>c.delta),[-n,n,-n,0,7/n]);
  assert.deepEqual(data,copy);
});
test('an ambiguous day stays a gap, with no imputation for meals or sleep',()=>{
  const data=fixture();
  data.nutrition.find(r=>r.nutrition_date==='2026-12-28').known_partial=true;
  data.nutrition=data.nutrition.filter(r=>r.nutrition_date!=='2026-12-26');
  data.sourceMetrics.push({...data.sourceMetrics[5],source_record_id:'duplicate',value:5});
  const {current,delta}=card(data,'energy');
  assert.deepEqual(current.values,[2007,2006,null,2004,null,2002,2001]);
  assert.equal(current.mode,'partial');
  assert.equal(current.records,5);
  assert.equal(current.value,10020);
  assert.equal(delta,null);
  assert.equal(card(data,'sleep').current.records,6);
  assert.equal(card(data,'sleep').current.value,8);
  assert.equal(card(data,'sleep').delta,1);
  const noPrior=fixture();
  noPrior.nutrition.pop();
  noPrior.nutrition=noPrior.nutrition.filter(r=>r.nutrition_date!=='2026-12-17');
  assert.equal(card(noPrior,'protein').current.mode,'mean');
  assert.equal(card(noPrior,'protein').delta,null);
  assert.equal(card({},'sleep').current.value,null);
  assert.equal(card({},'weight').current.value,null);
});
test('workouts are canonical unique sessions, not active days; failed reads never show zero or cached values',()=>{
  const data=fixture();
  data.workouts=[session('2026-12-30','a'),session('2026-12-30','a'),session('2026-12-30','b'),
    {...session('2026-12-29','c'),record_status:'quarantined'},{...session('2026-12-29','d'),is_canonical:false}];
  const item=card(data,'training');
  assert.equal(item.current.records,1);
  assert.equal(item.current.value,2);
  assert.equal(item.previous.value,0);
  assert.equal(item.delta,2);
  for(const [key,domain] of [['training','workouts'],['energy','mealEntries'],['protein','nutrition'],['weight','body'],['sleep','sourceMetrics']]){
    const result=card(data,key,{[domain]:'error'});
    assert.equal(result.available,false);
    assert.equal(result.current.value,null);
    assert.equal(result.delta,null);
  }
});
test('previous weight remains visible as history only, conflicting weights do not fill gaps',()=>{
  const data={body:[kg('2026-12-23',81),kg('2026-12-24',80),
    {measured_at:'2026-12-30',weight_kg:70},{measured_at:'2026-12-30',weight_kg:85}]};
  const result=card(data,'weight');
  assert.equal(result.current.lastDate,'2026-12-24');
  assert.equal(result.current.records,1);
  assert.equal(result.delta,-1);
  data.body.splice(1);
  const old=card(data,'weight');
  assert.equal(old.current.value,81);
  assert.equal(old.current.outside,true);
  assert.ok(old.current.values.every(v=>v===null));
  assert.equal(old.delta,null);
});
test('native diary projection is counted once, unconfirmed overlaps stay out of means',()=>{
  const data=fixture(),date='2026-12-30';
  data.mealEntries=[{entry_id:'entry',entry_date:date,created_at:date+'T11:00:00Z',kind:'meal',meal_slot:'lunch',
    items:[{food:'Teste',grams:100,kcal:400,protein:40,carbs:30,fat:10,fiber:3}]}];
  assert.equal(card(withMeals(data),'energy').current.values.at(-1),null);
  data.nutrition=data.nutrition.filter(r=>r.nutrition_date!==date);
  assert.equal(card(withMeals(data),'energy').current.values.at(-1),400);
  assert.equal(card(withMeals(data),'protein').current.values.at(-1),40);
});

for(const days of [7,28]){
  const find=(data,key)=>trendsModel(data,status,days,today).cards.find(c=>c.key===key);
  const night=(age,value,props={})=>({source_record_id:'night-'+age,metric_date:shift(today,-age),
    metric_type:'sleep_duration_h',unit:'h',value,canonical_status:'candidate',source_name:'Relógio',...props});
  const block=(start,n,value)=>Array.from({length:n},(_,i)=>night(start+i,value));
  const sleep=(curr,prev)=>find({sourceMetrics:[...curr,...prev]},'sleep');
  test(days+'d sleep mean uses observed nights in both windows, even if coverage differs',()=>{
    for(const [a,b] of [[days,days],[days-2,days],[days,days-1],[days-2,days-1]]){
      const current=block(1,a,7),previous=block(1+days,b,6);
      current[0].value=8.5;
      previous[0].value=6.5;
      const result=sleep(current,previous);
      assert.equal(result.current.mode,'nightly');
      assert.equal(result.current.records,a);
      assert.equal(result.previous.records,b);
      assert.equal(result.current.value,(7*a+1.5)/a);
      assert.equal(result.previous.value,(6*b+.5)/b);
      assert.equal(result.delta,(7*a+1.5)/a-(6*b+.5)/b);
      assert.equal(result.current.values.filter(x=>x===null).length,days-a);
    }
  });
  test(days+'d sleep excludes invalid nights and duplicate imports, zero nights never imply zero sleep',()=>{
    const current=[night(0,11),night(1,6),night(1,6),night(2,8),night(3,5,{known_partial:true}),
      night(4,0),night(5,26),night(6,9,{canonical_status:'held'}),night(7,7,{unit:'min'})];
    const result=sleep(current,[]);
    assert.equal(result.current.records,2);
    assert.equal(result.current.value,7);
    assert.equal(result.previous.value,null);
    assert.equal(result.delta,null);
    const missing=sleep([],block(days+1,days-2,7));
    assert.equal(missing.current.value,null);
    assert.equal(missing.previous.value,7);
    assert.equal(missing.delta,null);
    assert.equal(sleep([],[]).current.records,0);
  });
  test(days+'d weight records age without plotting earlier measurements or inventing a delta',()=>{
    const result=body=>find({body},'weight');
    const prior=kg(shift(today,-days-1),98.5),latest=kg(shift(today,-days),97.8);
    const inside=result([latest,prior]);
    assert.equal(inside.current.lastDate,latest.measured_at);
    assert.equal(inside.current.age,days);
    assert.equal(inside.current.value,97.8);
    assert.equal(inside.current.outside,false);
    assert.equal(inside.delta,97.8-98.5);
    for(const before of [{...prior,device_name:'Outro'},{...prior,source:'Outro'},{...prior,device_name:'unknown'}]){
      const reading=result([before,latest]);
      assert.equal(reading.current.value,97.8);
      assert.equal(reading.delta,null);
    }
    assert.equal(result([latest]).delta,null);
    const outside=result([prior]);
    assert.equal(outside.current.age,days+1);
    assert.equal(outside.current.outside,true);
    assert.equal(outside.current.value,98.5);
    assert.equal(outside.current.records,0);
    assert.equal(outside.delta,null);
    const older=result([kg('2026-09-01',98.2),kg('2027-01-01',99),kg('2026-12-09',0),kg('2026-11-31',52)]);
    assert.equal(older.current.value,98.2);
    assert.equal(older.current.age,121);
    assert.equal(older.current.outside,true);
    assert.equal(older.delta,null);
    assert.ok(older.current.values.every(v=>v===null));
    const known=result([kg('2026-12-11',97.8),kg('2026-11-29',98.5)]);
    assert.equal(known.current.value,97.8);
    assert.equal(known.current.age,20);
    assert.equal(known.current.outside,days===7);
    assert.equal(known.delta,days===7?null:97.8-98.5);
    assert.equal(result([]).current.value,null);
    const fresh=result([prior,latest,kg(today,98)]);
    assert.equal(fresh.current.age,0);
    assert.equal(fresh.current.outside,true);
    assert.equal(fresh.delta,null);
  });
  test(days+'d training includes both endpoints exactly once and matches Treinos > Sessões',async()=>{
    globalThis.location={search:'?fixture=1'};
    const {visibleRowsForDomain}=await import('./src/data-layer.js');
    const {state}=await import('./src/core.js');
    const {trainingHistoryModel}=await import('./src/training-history.js');
    const {current,previous}=trendCalendar(days,today);
    const rows=[
      session(shift(previous.start,-1),'old'),session(previous.start,'first'),session(previous.end,'last'),
      session(current.start,'left'),session(current.end,'right'),session(current.end,'right'),session(current.end,'other'),
      session(today,'still-open'),session(shift(today,1),'future'),{...session(current.start,'mirror'),is_canonical:false},
      {...session(current.start,'conflict'),location:'A'},{...session(current.start,'conflict'),location:'B'},
      ...['deleted','cancelled','canceled','quarantined'].map(record_status=>({...session(previous.end,record_status),record_status}))
    ];
    const training=find({workouts:rows},'training');
    assert.deepEqual([training.current.value,training.current.records,training.previous.value,training.delta],[3,2,2,1]);
    assert.equal(training.current.values[0],1);
    assert.equal(training.current.values.at(-1),2);
    assert.equal(training.previous.values[0],1);
    assert.equal(training.previous.values.at(-1),1);
    const original=state.data;
    try{
      state.data={workouts:visibleRowsForDomain('workouts',rows),exercises:[],sets:[]};
      const {all}=trainingHistoryModel();
      for(const [bounds,item] of [[previous,training.previous],[current,training.current]]){
        const subset=all.filter(r=>r.workout_date>=bounds.start&&r.workout_date<=bounds.end);
        assert.equal(subset.length,item.value);
        assert.equal(new Set(subset.map(w=>w.workout_date)).size,item.records);
      }
    }finally{state.data=original;}
  });
}

const calendarTests=[
 ['7','7 dias','2026-12-25','2026-12-18',7,7],
 ['28','28 dias','2026-12-04','2026-11-06',28,28],
 ['1m','1 mês','2026-12-01','2026-11-01',31,30],
 ['3m','3 meses','2026-10-01','2026-07-01',92,92],
 ['6m','6 meses','2026-07-01','2026-01-01',184,181],
 ['1y','1 ano','2026-01-01','2025-01-01',365,365]
];
for(const [key,label,start,prior,days,previousDays] of calendarTests){
 test('All five cards use the '+label+' calendar including distinct preceding lengths',()=>{
   const day='2027-01-01';
   const data={nutrition:[],sourceMetrics:[],body:[],meals:[],workouts:[],mealEntries:[]};
   for(let ago=0;ago<=days+previousDays+1;ago++){
     const date=shift(day,-ago);
     const value=!ago||ago>days+previousDays?9:ago<=days?2:1;
     data.nutrition.push({source:'Diário',source_record_id:'food'+ago,nutrition_date:date,
       calories_kcal:value*1000,protein_g:value*90});
     data.sourceMetrics.push({source_name:'Relógio',source_record_id:'sleep'+ago,canonical_status:'candidate',
       metric_type:'sleep_duration_h',unit:'h',metric_date:date,value:value+5});
     if(ago)data.body.push(kg(date,70+value));
     data.workouts.push(session(date,'work'+ago));
   }
   const model=trendsModel(data,status,key,day);
   const {current,previous}=model;
   assert.equal(model.label,label);
   assert.equal(current.start,start);assert.equal(previous.start,prior);
   assert.equal(current.end,'2026-12-31');assert.equal(previous.end,shift(start,-1));
   assert.equal(current.days,days);assert.equal(previous.days,previousDays);
   assert.equal(new Set([...current.dates,...previous.dates]).size,days+previousDays);
   assert.deepEqual(model.cards.map(c=>c.current.value),[2000,180,72,days,7]);
   assert.deepEqual(model.cards.map(c=>c.previous.value),[1000,90,71,previousDays,6]);
   assert.deepEqual(model.cards.map(c=>c.delta),[1000,90,1,days-previousDays,1]);
   for(const c of model.cards){
     assert.equal(c.current.values.length,days);
     assert.equal(c.previous.values.length,previousDays);
   }
   data.nutrition.splice(1,1);
   data.sourceMetrics.splice(2,1);
   const missing=trendsModel(data,status,key,day).cards;
   assert.equal(missing[0].current.mode,'partial');
   assert.equal(missing[0].current.value,(days-1)*2000);
   assert.equal(missing[0].delta,null);
   assert.equal(missing[4].current.records,days-1);
   assert.equal(missing[4].current.value,7);
   assert.equal(missing[4].delta,1);
 });
}
test('Month boundaries clamp dates independently without drifting to shorter months',()=>{
 for(const [day,period,prior,start,end] of [
  ['2027-03-31','1m','2027-01-31','2027-02-28','2027-03-30'],
  ['2024-03-31','1m','2024-01-31','2024-02-29','2024-03-30'],
  ['2024-02-29','1y','2022-02-28','2023-02-28','2024-02-28'],
  ['2025-01-01','1y','2023-01-01','2024-01-01','2024-12-31'],
  ['2027-05-31','3m','2026-11-30','2027-02-28','2027-05-30'],
  ['2026-09-17','6m','2025-09-17','2026-03-17','2026-09-16']
 ]){
   const {current,previous}=trendCalendar(period,day);
   assert.deepEqual([previous.start,previous.end,current.start,current.end],[prior,shift(start,-1),start,end]);
 }
 assert.equal(trendCalendar('1y','2025-01-01').days,366);
 assert.equal(trendCalendar('1m','2027-03-01').days,28);
 assert.equal(trendCalendar('1m','2027-03-01').period,'1m');
 assert.equal(trendCalendar('28','2027-03-01').period,'28');
});
