import test from 'node:test';
import assert from 'node:assert/strict';
import {localDay,shift} from './src/week-model.js';
import {withMeals} from './src/native-meal-model.js';
import {trendCalendar,trendsModel} from './src/trends-model.js';

const today='2026-12-31';
const status=Object.fromEntries(['nutrition','sourceMetrics','meals','mealEntries','workouts','body'].map(k=>[k,'ready']));
const session=(workout_date,id)=>({workout_date,is_canonical:true,source_record_id:id});
const fixture=()=>{
  const data={nutrition:[],sourceMetrics:[],body:[],meals:[],workouts:[],mealEntries:[]};
  for(let age=-1;age<=57;age++){
    const date=shift(today,-age),inRange=age>=1&&age<=56;
    data.nutrition.push({nutrition_date:date,source_record_id:'food'+age,source:'Diário',
      calories_kcal:inRange?2000+age:9900,protein_g:inRange?120-age:900});
    data.sourceMetrics.push({metric_date:date,metric_type:'sleep_duration_h',unit:'h',value:!inRange?23:age<=7?8:7,
      source_name:'Relógio',source_record_id:'night'+age,canonical_status:'canonical'});
    data.body.push({measured_at:date,weight_kg:inRange?80+age:200});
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
for(const n of [7,28])test(n+' days for each series, identical denominator before and after, unrounded deltas',()=>{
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
test('a missing or conflicting day is a gap, never a zero or a new divisor',()=>{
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
  assert.equal(card(data,'sleep').delta,null);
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
test('no extrapolation of sparse or conflicting weights across the two windows',()=>{
  const data={body:[{measured_at:'2026-12-23',weight_kg:81},{measured_at:'2026-12-24',weight_kg:80},
    {measured_at:'2026-12-30',weight_kg:70},{measured_at:'2026-12-30',weight_kg:85}]};
  const result=card(data,'weight');
  assert.equal(result.current.lastDate,'2026-12-24');
  assert.equal(result.current.records,1);
  assert.equal(result.delta,-1);
  data.body.splice(1);
  assert.equal(card(data,'weight').current.value,null);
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
