import assert from 'node:assert/strict';
import {readings,shift} from './src/week-model.js';
import {mealDays,withMeals} from './src/native-meal-model.js';

const date='2026-12-13',today=shift(date,1);
const entry={entry_id:'1',entry_date:date,kind:'meal',photo_used:true,created_at:date+'T11:00Z',
 items:[{food:'Synthetic',grams:100,kcal:151,protein:12,carbs:5,fat:0}]};
const daily={nutrition_date:date,source:'MyFitnessPal',source_record_id:'other',calories_kcal:351,protein_g:40,water_ml:800};
const status={energy:'ready',nutrition:'ready',protein:'ready',mealEntries:'ready'};
const data={nutrition:[daily],mealEntries:[entry,{...entry}],meals:[]};
const read=()=>readings({data,status},'7',today).metrics;
assert.equal(read().energy.points.at(-1).value,151);
assert.equal(read().energy.count,0);
assert.equal(mealDays(data.mealEntries).get(date).meals.length,1);
assert.equal(withMeals(data).meals.length,1);
assert.equal(withMeals(data).nutrition[1].water_ml,800);
assert.equal(data.meals.length,0);
data.mealEntries.push({entry_id:'2',kind:'use_imported',entry_date:date,created_at:date+'T12:00Z'});
assert.equal(read().energy.value,351);assert.equal(read().protein.value,40);
assert.equal(withMeals(data).nutrition.length,1);
data.mealEntries.push({entry_id:'3',kind:'use_native',entry_date:date,created_at:date+'T13:00Z'});
assert.equal(read().energy.value,151);assert.equal(read().protein.value,12);
data.mealEntries.push({...entry,entry_id:'4'});
assert.equal(read().energy.value,302);assert.equal(read().energy.count,1);
assert.equal(read().energy.points[1].value,undefined);
assert.equal(read().protein.value,24);
assert.equal(withMeals(data).meals.length,2);
assert.equal(mealDays([{...entry,items:[]}]).get(date).invalid,true);
console.log('Native meal journal: exact identities, two meals, one daily total, missing days, overlap, source choice, preserved imports passed.');
