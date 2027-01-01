// Single-owner synthetic transport. A lost response may follow a successful
// update: retries must verify the stored primary key before replay.
import assert from 'node:assert/strict';
import {localDay,shift} from './src/week-model.js';
import {manualWaterDay} from './src/native-water-model.js';

const today=localDay(),a=shift(today,-1),b=shift(today,-2),owner='synthetic';
const rows=new Map(),requests=[],receipts=[];
let loseResponse=true;
function from(table){
 assert.equal(table,'health_water_diary');
 const filters={};
 let patch;
 return {
  select(){return this;},single(){return this;},
  eq(k,v){filters[k]=v;return this;},
  update(next){patch=next;return this;},
  upsert(row,opts){
   assert.equal(row.user_id,owner);
   assert.equal(row.scope,'live');
   assert.deepEqual(opts,{onConflict:'user_id,scope,entry_id',ignoreDuplicates:true});
   return {abortSignal:async()=>{
    requests.push('post');
    if(!rows.has(row.entry_id))rows.set(row.entry_id,{...row,created_at:'2024-01-01T15:00:00Z'});
    return {error:loseResponse?{message:'timeout'}:null};
   }};
  },
  async abortSignal(){
   assert.equal(filters.user_id,owner);assert.equal(filters.scope,'live');
   const row=rows.get(filters.entry_id);
   if(!patch)return {data:row?[{...row}]:[]};
   assert.equal(filters.kind,'drink');
   assert.equal(typeof filters.volume_ml,'number');
   requests.push('patch');
   if(!row||Object.entries(filters).some(([key,v])=>v!==row[key]))return {error:{code:'PGRST116'}};
   Object.assign(row,patch);
   return {error:loseResponse?{message:'timeout'}:null};
  }
 };
}
globalThis.location={search:''};
globalThis.window={supabase:{createClient:()=>({from})}};
const {state}=await import('./src/core.js');
const {waterAction,waterUi,waterDay}=await import('./src/native-water.js');
state.session={user:{id:owner}};state.route='hoje';state.ui.diaryDay=a;
state.week={owner,data:{waterEntries:[]}};
const refresh=op=>{receipts.push(op);state.week.data.waterEntries=structuredClone([...rows.values()]);};
const send=(kind,raw)=>waterAction(kind,raw,()=>{},refresh);
const amounts=()=>[a,b,today].map(date=>manualWaterDay(state.week.data.waterEntries,date).total);
assert.equal(waterDay(),a);
await send('add',{value:500,date:''});
await send('add',{value:500,date:shift(today,1)});
assert.equal(requests.length,0);
await send('add',250);
const id=waterUi().pending.entry_id;
assert.equal(rows.get(id).entry_date,a);
state.ui.diaryDay=b;
await send('retry');assert.equal(waterUi().pending,null);
assert.deepEqual(amounts(),[250,0,0]);assert.deepEqual(requests,['post']);
await send('correct',{id,date:b,value:'350'});
assert.equal(waterUi().pending.original_date,a);
await send('retry');assert.equal(waterUi().pending,null);
assert.deepEqual(amounts(),[0,350,0]);assert.deepEqual(requests,['post','patch']);
assert.equal(receipts.at(-1).original_volume,250);
assert.equal(rows.size,1);
loseResponse=false;
await send('add',{value:125,date:a});assert.deepEqual(amounts(),[125,350,0]);
rows.get(id).volume_ml=460;
await send('correct',{id,value:375,date:a});
assert.equal(rows.get(id).volume_ml,460);assert.equal(rows.get(id).entry_date,b);
assert.match(waterUi().notice,/mudou/);assert.equal(waterUi().pending,null);
state.route='nutricao';
assert.equal(waterDay(),today);
console.log('Water dates: explicit and selected day, retry across date changes, atomic move, single receipt per id and concurrent correction verified.');
