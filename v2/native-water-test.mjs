import assert from 'node:assert/strict';
import {resolveWaterDay,manualWaterDay,waterVolume,waterScope} from './src/native-water-model.js';
import {readings} from './src/week-model.js';
const date='2026-12-16',yesterday='2026-12-15';
const event=(id,vol,kind='drink',day=date)=>({entry_id:id,entry_date:day,kind,volume_ml:vol,created_at:'2026-12-16T12:00:00Z'});
let rows=[event('a',250),event('b',500),event('a',250)];
assert.equal(manualWaterDay(rows,date).total,750);
assert.equal(resolveWaterDay(rows,date).point.value,750);
const imported={date,value:1200,source:'MyFitnessPal'};
assert.equal(resolveWaterDay(rows,date,imported).point.ambiguous,true);
assert.equal(resolveWaterDay([...rows,event('z',0,'use_manual')],date,imported).point.value,750);
assert.equal(resolveWaterDay([...rows,event('z',0,'use_imported')],date,imported).point.value,1200);
assert.equal(resolveWaterDay([event('a',350),event('b',0)],date).point.value,350);
assert.equal(resolveWaterDay([event('a',0)],date).point,undefined);
assert.throws(()=>waterVolume('0'));assert.throws(()=>waterVolume(0.5));assert.throws(()=>waterVolume('abc'));
assert.equal(waterScope('?_test=x'),'live');assert.equal(waterScope('?water-test=123e4567-e89b-42d3-a456-426614174000'),'qa-123e4567-e89b-42d3-a456-426614174000');
const store={data:{waterEntries:[event('old',1000,'drink',yesterday),...rows]},status:{water:'ready',waterEntries:'ready',nutrition:'ready'}};
let model=readings(store,'7',date).metrics.water;
assert.equal(model.today.value,750);assert.equal(model.count,1);assert.equal(model.value,1000);
console.log('Native water: duplicate ID, correction, undo, no automatic sum, explicit reconciliation, coverage and scope passed.');

const {repeatsLastDrink}=await import('./src/native-water-model.js');
const now=Date.parse('2026-01-05T03:00:10.000Z');
const tap=(ago,volume_ml=700,kind='drink')=>({kind,volume_ml,created_at:new Date(now-ago).toISOString()});
assert.equal(repeatsLastDrink([tap(11000)],700,now),true); // includes midnight
assert.equal(repeatsLastDrink([tap(59999)],700,now),true);
assert.equal(repeatsLastDrink([tap(60000)],700,now),false);
assert.equal(repeatsLastDrink([tap(61000)],700,now),false);
assert.equal(repeatsLastDrink([tap(7000),tap(2000,250)],700,now),false);
assert.equal(repeatsLastDrink([tap(2000,250),tap(7000)],250,now),true);
assert.equal(repeatsLastDrink([tap(2000,0),tap(4000,700,'use_imported')],700,now),false);
assert.equal(repeatsLastDrink([],700,now),false);
console.log('Repeated water: most recent active native event only, volume changes and 60s boundary passed.');

const {waterDate}=await import('./src/native-water-model.js');
assert.equal(waterDate('2024-02-29',date),'2024-02-29');
for(const wrong of ['2024-02-30','2026-12-17','2026-2-3','',null,undefined,'2026-12-16T00:00:00Z']){
 assert.throws(()=>waterDate(wrong,date),/invalid_date/);
}
console.log('Civil dates: leap day, impossible dates, future days and timestamps checked.');
