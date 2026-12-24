import assert from 'node:assert/strict';
import {estimate,fiberEstimate,mealDraft,reconcileMealDay} from './meal-model.js';
const rice=estimate('taco-3',150);assert.deepEqual(rice,{kcal:192,protein:3.8,carbs:42.2,fat:0.3});
const bean=estimate('taco-561',100);
const data=mealDraft([{food:'Arroz',grams:150,...rice,referenceId:'taco-3',uncertainty:{portion:true,oil:true}},{food:'Feijão',grams:100,...bean,referenceId:'taco-561',uncertainty:{sauce:true}}],{photoUsed:true});
assert.equal(data.totals.kcal,268);assert.equal(data.items[0].uncertainty.oil,true);
assert.throws(()=>mealDraft([{food:'Alimento',grams:100,kcal:50,protein:'',carbs:1,fat:1}]));
const row={id:'synthetic-1',date:'2026-01-01',totals:data.totals};
assert.equal(reconcileMealDay([row,row],row.date,null).totals.kcal,268);
assert.equal(reconcileMealDay([row],row.date,{kcal:1000}).status,'reconcile');
assert.equal(reconcileMealDay([row],row.date,{kcal:1000},'native').totals.kcal,268);
assert.equal(reconcileMealDay([row],row.date,{kcal:1000},'imported').totals.kcal,1000);
assert.equal(reconcileMealDay([],'2026-01-01',null).status,'missing');
assert.equal(fiberEstimate('taco-1',100),2.7);
assert.equal(fiberEstimate('taco-3',150),2.4);
assert.equal(fiberEstimate('taco-561',50),4.3);
assert.equal(fiberEstimate('taco-408',120),0);
assert.equal(fiberEstimate('taco-410',125),0);
assert.equal(fiberEstimate('other',100),null);
assert.equal(fiberEstimate('taco-3',0),null);
const portion={...data.items[0],unitCount:1.5,fiber:2.4};
const breakfast=mealDraft([portion,{...data.items[1],fiber:'8.5'}]);
assert.equal(breakfast.totals.fiber,10.9);
assert.equal(breakfast.items[0].unitCount,1.5);
assert.equal(mealDraft([{...portion,fiber:0}]).totals.fiber,0);
assert.equal('fiber' in data.totals,false);
for(const missing of [null,undefined,'','  ']){
 const mixed=mealDraft([portion,{...data.items[1],fiber:missing,unitCount:missing}]);
 assert.equal('fiber' in mixed.items[1],false);
 assert.equal('unitCount' in mixed.items[1],false);
 assert.equal('fiber' in mixed.totals,false);
 assert.equal(mixed.totals.kcal,268);
}
for(const bad of [-1,Infinity,NaN,true,false,[],10001]){
 assert.throws(()=>mealDraft([{...portion,fiber:bad}]),/fibra/);
 assert.throws(()=>mealDraft([{...portion,unitCount:bad}]),/unidades/);
}
assert.throws(()=>mealDraft([{...portion,unitCount:0}]),/unidades/);
assert.throws(()=>mealDraft([{...portion,grams:null}]),/porção/);
const known={...row,id:'known',totals:breakfast.totals};
assert.equal(reconcileMealDay([known,known],row.date,null).totals.fiber,10.9);
assert.equal('fiber' in reconcileMealDay([row,known],row.date,null).totals,false);
assert.equal(reconcileMealDay([known],row.date,{fiber:2},'imported').totals.fiber,2);
console.log('Meal pilot: reference scaling, editable values, uncertainty, missing data, duplicate identity and no automatic addition passed.');
