import assert from 'node:assert/strict';
import test from 'node:test';
import {projectedFood,resizeFood,revisedMeal} from './meal-edit.js';
import {liveMeals} from './meal-fast.js';
import {mealDays} from '../src/native-meal-model.js';

const date='2026-12-30';
const eggs={food:'Ovos Mexidos',grams:null,unitOnly:true,unitCount:3,unitLabel:'unidade grande',
  kcal:273,protein:18,carbs:3,fat:21};
const rice={food:'Arroz branco cozido',grams:100,kcal:128,protein:2.5,carbs:28.1,fat:0.2,fiber:1.6};
const soda={food:'Refrigerante',unitOnly:true,unitLabel:'mL',unitCount:350,barcode:'1234567890128',
  grams:null,kcal:154,protein:0,carbs:37,fat:0};
const banana={food:'Banana prata',unitCount:1,unitLabel:'unidade média',grams:100,kcal:98,
  protein:1.3,carbs:26,fat:0.1,fiber:2};
const lunch={entry_date:date,entry_id:crypto.randomUUID(),kind:'meal',meal_slot:'lunch',
  items:[eggs,rice,soda],photo_used:true,shortcut_name:'Almoço'};
const snack={...lunch,entry_id:crypto.randomUUID(),meal_slot:'snack',items:[banana]};
const day=rows=>mealDays(rows).get(date);
const store=mealEntries=>({data:{mealEntries},status:{}});

test('scales the recorded portion, preserving missing mass and missing fiber',()=>{
  const four=resizeFood(eggs,4);
  assert.equal(four.grams,null);
  assert.equal(four.fiber,undefined);
  assert.deepEqual([four.kcal,four.protein,four.carbs,four.fat],[364,24,4,28]);
  assert.equal(resizeFood(eggs,50,true),null);
  for(const n of [NaN,0,-1,Infinity,10001])assert.equal(resizeFood(eggs,n),null);
  assert.equal(resizeFood(eggs,9999),null); // kcal limit
  assert.equal(eggs.unitCount,3);
});

test('distinguishes mass, volume, units with a known mass, and decimals',()=>{
  assert.equal(resizeFood(rice,150).fiber,2.4);
  assert.equal(resizeFood(rice,150).kcal,192);
  const drink=resizeFood(soda,175);
  assert.equal(drink.grams,null);
  assert.equal(drink.unitLabel,'mL');
  assert.equal(drink.barcode,soda.barcode);
  assert.equal(drink.kcal,77);
  assert.equal(drink.protein,0);
  assert.equal(resizeFood(banana,1.5).grams,150);
  assert.equal(resizeFood(banana,50,true).unitCount,0.5);
});

test('projects other entries in the same meal, recalculates the day and leaves the original intact',()=>{
  const other={...lunch,entry_id:crypto.randomUUID(),items:[rice]};
  const input=store([lunch,snack,other]);
  const preview=projectedFood(input,lunch,0,resizeFood(eggs,4));
  assert.equal(preview.item.kcal,364);
  assert.equal(preview.meal.kcal,774);
  assert.equal(preview.meal.protein,29);
  assert.equal(preview.day.kcal,872);
  assert.equal(preview.day.protein,30.3);
  assert.equal(preview.day.fiber,null);
  assert.equal(lunch.items[0].kcal,273);
});

test('the explicit imported source remains separate when a native item changes',()=>{
  const input=store([lunch,snack,{entry_id:crypto.randomUUID(),entry_date:date,kind:'use_imported'}]);
  input.data.meals=[{meal_date:date,meal_name:'Almoço',source:'MyFitnessPal',record_status:'imported',
    calories_kcal:750,protein_g:36,carbs_g:92,fat_g:26}];
  const preview=projectedFood(input,lunch,0,resizeFood(eggs,4));
  assert.equal(preview.excluded,true);
  assert.equal(preview.meal.kcal,646);
  assert.equal(preview.day.kcal,750);
  assert.equal(preview.day.protein,36);
});

test('swap, delete and restore are append-only and independent of row order',()=>{
  for(const [replacement,kcal] of [[banana,478],[null,380],[resizeFood(eggs,4),744]]){
    const {changes,restore}=revisedMeal(lunch,0,replacement);
    assert.equal(changes.length,2);
    assert.equal(changes[0].reverses,lunch.entry_id);
    assert.equal(restore[0].reverses,changes[1].entry_id);
    assert.equal(new Set([...changes,...restore].map(e=>e.entry_id)).size,4);
    for(const row of [...changes,...restore]){
      assert.deepEqual(Object.keys(row).sort(),Object.keys(changes[0]).sort());
      assert.equal(row.entry_date,date);
      assert.equal(row.created_at,undefined);
    }
    const current=[...changes,snack,lunch];
    assert.equal(day(current).totals.kcal,kcal);
    assert.equal(day([...changes,...current]).totals.kcal,kcal);
    assert.deepEqual(changes[1].items.slice(-2),[rice,soda]);
    const restored=day([...restore,...current].reverse());
    assert.equal(restored.meals.length,2);
    assert.deepEqual(restored.totals,day([snack,lunch]).totals);
    assert.deepEqual(restore[1].items,lunch.items);
    assert.equal(restore[1].meal_slot,lunch.meal_slot);
    assert.equal(restore[1].photo_used,true);
    assert.equal(restore[1].shortcut_name,lunch.shortcut_name);
  }
  assert.throws(()=>revisedMeal(lunch,99,rice));
});

test('deleting the last item never creates an empty meal and can be undone',()=>{
  const {changes,restore}=revisedMeal(snack,0,null);
  assert.deepEqual(changes.map(e=>e.kind),['undo']);
  assert.deepEqual(restore.map(e=>e.kind),['meal']);
  assert.equal(day([snack,...changes]),undefined);
  assert.equal(day([snack,...changes,...restore]).totals.kcal,98);
});

test('small servings preserve nutrients across edits',()=>{
  const tiny=resizeFood(rice,1);
  assert.equal(tiny.kcal,1.3);
  assert.equal(tiny.preciseKcal,1.28);
  const saved=revisedMeal(lunch,1,tiny).changes[1].items[1];
  assert.equal(resizeFood(saved,100).kcal,128);
  assert.equal(tiny.fat,0.002);
  assert.equal(tiny.protein,0.025);
  assert.deepEqual(resizeFood(tiny,100),resizeFood(rice,100));
});

test('edits and restores preserve the original time in the diary and meal suggestions',()=>{
  const created_at=date+'T12:01:00-03:00',later=date+'T22:44:00-03:00';
  const source={...lunch,created_at};
  const {changes,restore}=revisedMeal(source,0,null);
  const rows=[source];
  for(const batch of [changes,restore]){
    rows.push(...batch.map(e=>({...e,created_at:later})));
    const meal=day(rows).meals[0];
    assert.equal(meal.recorded,created_at);
    assert.equal(meal.created,later);
    assert.equal(liveMeals(rows)[0].created_at,created_at);
    assert.equal(liveMeals(rows)[0].items[0].mealRecordedAt,undefined);
  }
});

test('a date-only move reverses the source, shows the destination preview and restores both',()=>{
  const target='2026-12-29',earlier={...snack,entry_id:crypto.randomUUID(),entry_date:target};
  const source={...lunch,created_at:date+'T12:04:00-03:00'};
  const input=[source,snack,earlier];
  const when={entry_date:target,recordedAt:target+'T12:04:00-03:00'};
  const preview=projectedFood(store(input),source,0,eggs,when);
  const {changes,restore}=revisedMeal(source,0,eggs,when);
  assert.deepEqual(changes.map(e=>e.entry_date),[date,target]);
  assert.deepEqual(restore.map(e=>e.entry_date),[target,date]);
  const read=mealDays([...input,...changes,...changes]);
  assert.equal(read.get(date).totals.kcal,98);
  assert.equal(read.get(target).totals.kcal,653);
  assert.equal(read.get(target).totals.kcal,preview.day.kcal);
  assert.equal(read.get(target).meals.find(m=>m.slot==='lunch').recorded,when.recordedAt);
  const restored=mealDays([...input,...changes,...restore]);
  assert.deepEqual(restored.get(date).totals,mealDays(input).get(date).totals);
  assert.deepEqual(restored.get(target).totals,mealDays(input).get(target).totals);
});

test('a single reported protein total survives moves without allocating macros to foods',async()=>{
  const {mealBlocks}=await import('../src/meal-blocks-model.js');
  const {dailyPoints}=await import('../src/week-model.js');
  const {quickIndex}=await import('./meal-fast.js');
  const meal={...lunch,meal_slot:'dinner',created_at:'2027-01-01T14:00:00Z',items:[
    {...rice,mealProtein:26,mealRecordedAt:null},{...soda}
  ].map(i=>({...i,mealMacrosOnly:true,protein:null,carbs:null,fat:null}))};
  const data=store([snack,meal]);
  assert.equal(day(data.data.mealEntries).totals.protein,27.3);
  const recorded=day(data.data.mealEntries).meals.find(m=>m.slot==='dinner');
  assert.equal(recorded.recorded,null);
  assert.equal(recorded.totals.kcal,282);
  assert.equal(recorded.totals.protein,26);
  assert.equal(recorded.totals.carbs,null);
  assert.equal(recorded.totals.fat,null);
  assert.equal(recorded.items[1].unitCount,350);
  assert.equal(recorded.items[1].grams,null);
  assert.ok(recorded.items.every(i=>i.protein===null));
  assert.equal(mealBlocks(data,date).totals.protein,27.3);
  assert.equal(dailyPoints('protein',data,date).get(date).value,27.3);
  assert.equal(dailyPoints('energy',data,date).get(date).value,380);
  const when={entry_date:'2026-12-20',recordedAt:null};
  const {changes}=revisedMeal(meal,1,meal.items[1],when);
  const moved=mealDays([meal,...changes]).get(when.entry_date).meals[0];
  assert.deepEqual(moved.totals,recorded.totals);
  assert.equal(moved.recorded,null);
  const removed=revisedMeal(meal,0,null,{mealProtein:4});
  assert.equal(day([meal,...removed.changes]).totals.protein,4);
  assert.equal(day([meal,...removed.changes,...removed.restore]).totals.protein,26);
  const resized=resizeFood(meal.items[0],150);
  assert.equal(projectedFood(data,meal,0,resized,{mealProtein:28}).meal.protein,28);
  assert.equal(quickIndex([meal],{},date).combos.length,0,'cannot suggest incomplete per-food macros');
});

test('date and optional time use São Paulo calendar, including the UTC rollover',async()=>{
  const {mealWhen,mealDay,mealTime}=await import('./meal-model.js');
  assert.equal(mealDay('2027-01-01T02:59:59Z'),'2026-12-31');
  assert.equal(mealDay('2027-01-01T03:00:00Z'),'2027-01-01');
  assert.equal(mealTime('2027-01-01T02:54:00Z'),'23:54');
  assert.equal(mealWhen(date,'',date).recordedAt,null);
  assert.equal(mealWhen(date,'23:54',date).recordedAt,date+'T23:54:00-03:00');
  assert.equal(mealWhen('2018-12-31','22:31',date).recordedAt,'2018-12-31T22:31:00-02:00');
  assert.throws(()=>mealWhen('2027-01-01','',date));
  assert.throws(()=>mealWhen('2026-02-31','',date));
  assert.throws(()=>mealWhen(date,'25:67',date));
});

test('a destination outside the loaded days never gets a made-up preview total',()=>{
  const fixture={...store([lunch]),diaryBounds:{start:'2026-12-01',end:date}};
  const target=projectedFood(fixture,lunch,0,eggs,{entry_date:'2025-01-02'});
  assert.equal(target.outside,true);
  assert.equal(target.day,undefined);
});

import {slotMove} from './meal-edit.js';
import {itemSlot,mealSlots} from './meal-model.js';
import {mealBlocks} from '../src/meal-blocks-model.js';
import {withMeals} from '../src/native-meal-model.js';

test('all meal destinations use the same record, time, photo, portion and nutritional payload',()=>{
  for(const from of Object.keys(mealSlots))for(const to of Object.keys(mealSlots)){
    const entry={...snack,meal_slot:from,items:[{...banana,mealRecordedAt:date+'T15:12:00-03:00'}]};
    if(from===to){assert.throws(()=>slotMove(entry,0,to));continue;}
    const {changes,restore}=slotMove(entry,0,to);
    assert.equal(changes.length,1);
    assert.deepEqual(Object.keys(changes[0].after).sort(),['item_slots','meal_slot']);
    const next={...entry,...changes[0].after};
    assert.equal(next.meal_slot,to);
    assert.equal(next.items,entry.items);
    assert.deepEqual({...next,...restore[0].after},{...entry,item_slots:null});
    assert.deepEqual(restore[0].before,changes[0].after);
  }
  assert.throws(()=>slotMove(lunch,0,'someone-else'));
  assert.throws(()=>slotMove(lunch,-1,'snack'));
  assert.throws(()=>slotMove({...lunch,kind:'undo'},0,'snack'));
});

test('photo batch keeps the original positions, including duplicate names, across editing and deleting siblings',()=>{
  const source={...lunch,items:[rice,rice,soda]};
  const next={...source,...slotMove(source,1,'snack').changes[0].after};
  const model=mealBlocks(store([next,snack]),date);
  const at=key=>model.blocks.find(b=>b.slot===key);
  assert.deepEqual(at('lunch').rows[0].indices,[0,2]);
  assert.deepEqual(at('snack').rows.find(r=>r.id===source.entry_id).indices,[1]);
  assert.equal(at('snack').totals.kcal,226);
  assert.equal(at('lunch').totals.kcal,282);
  assert.equal(model.totals.kcal,508);
  assert.deepEqual(day([next,snack]).totals,day([source,snack]).totals);
  assert.deepEqual(liveMeals([next]).map(m=>[m.meal_slot,m.items.length]),[['lunch',2],['snack',1]]);
  const projected=projectedFood(store([next,snack]),next,1,resizeFood(rice,150),{slot:'dinner'});
  assert.equal(projected.meal.kcal,192);
  assert.equal(projected.day.kcal,572);
  const {changes,restore}=revisedMeal(next,0,null);
  assert.equal(itemSlot(changes[1],0),'snack');
  assert.equal(itemSlot(changes[1],1),'lunch');
  assert.deepEqual(restore.at(-1).item_slots,{'1':'snack'});
  assert.deepEqual(revisedMeal(next,1,resizeFood(rice,50)).changes[1].item_slots,{'1':'snack'});
  const exported=withMeals({mealEntries:[next,snack]});
  assert.equal(exported.nutrition[0].calories_kcal,508);
  assert.equal(new Set(exported.meals.map(m=>m.source_record_id)).size,3);
});

test('splitting a record with one reported protein total never assigns it twice or invents per-item macros',()=>{
  const source={...lunch,items:[rice,soda].map((i,k)=>({...i,mealMacrosOnly:true,...(!k?{mealProtein:12}:{}),protein:null,carbs:null,fat:null}))};
  const next={...source,...slotMove(source,0,'snack').changes[0].after};
  const model=mealBlocks(store([next,snack]),date);
  assert.equal(model.totals.protein,13.3);
  assert.equal(model.totals.kcal,380);
  assert.equal(model.blocks.find(b=>b.slot==='lunch').totals.protein,null);
  assert.equal(model.blocks.find(b=>b.slot==='snack').totals.protein,null);
  assert.equal(day([next]).meals.length,1);
  assert.equal(day([next]).totals.protein,12);
});
