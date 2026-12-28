import test from 'node:test';
import assert from 'node:assert/strict';
import {brFoods} from './br-foods.js';
import {catalog,mealDraft} from './meal-model.js';
import {foodKey,resizePortion} from './meal-portions.js';

const byId=id=>brFoods.find(item=>item.tacoId===id);

test('Uma ocorrência por alimento com energia e macros disponíveis',()=>{
  assert.equal(brFoods.length,544);
  assert.equal(new Set(brFoods.map(item=>item.tacoId)).size,544);
  assert.equal(new Set(brFoods.map(item=>foodKey(item.food))).size,544);
  for(const item of brFoods){
    assert.equal(item.source,'TACO');
    assert.ok(item.tacoId>=1&&item.tacoId<=597);
    assert.ok(item.grams>0&&item.kcal>0&&item.kcal<item.grams*10);
    assert.ok(item.protein+item.fat+item.carbs<=item.grams*1.01);
    if('fiber' in item)assert.ok(Number.isFinite(item.fiber)&&item.fiber>=0);
    assert.ok(item.aliases.every(name=>foodKey(name)));
    assert.doesNotThrow(()=>mealDraft([item]));
    assert.ok(resizePortion(item,100));
  }
  // Lipídeos em traços, carboidrato negativo e campo sem análise.
  for(const id of [91,288,458])assert.equal(byId(id),undefined);
  assert.equal(Object.hasOwn(byId(488),'fiber'),false);
  assert.equal(byId(410).fiber,0);
});

test('Os alimentos do menu de fotos mantêm os mesmos nomes e nutrientes na busca',()=>{
  for(const {id,name,...macros} of catalog){
    const item=byId(Number(id.split('-')[1]));
    assert.equal(item.food,name);
    assert.equal(item.grams,100);
    for(const [key,value] of Object.entries(macros))assert.equal(item[key],value);
  }
  assert.equal(brFoods[0].food,'Arroz branco cozido');
  assert.equal(brFoods[0].kcal,128);
  assert.equal(brFoods[0].protein,2.5);
  assert.ok(byId(53).aliases.includes('pão de sal'));
  assert.ok(byId(463).aliases.includes('mussarela'));
});

test('Medidas POF são aproximadas e conservam os valores publicados por 100 g',()=>{
  const measured=brFoods.filter(item=>item.unitCount);
  assert.equal(measured.length,74);
  for(const item of measured){
    assert.equal(item.unitCount,1);
    assert.ok(item.unitLabel);
    const twice=resizePortion(item,item.grams*2);
    assert.equal(twice.unitCount,2);
    assert.ok(Math.abs(twice.kcal-2*item.kcal)<=0.051);
  }
  // NEPA/UNICAMP, 2011. Tabela 1, pão francês, banana-prata e ovo cozido.
  for(const [id,g,kcal,protein,carbs,fat] of [
    [53,50,300,8,58.6,3.1],[182,75,98,1.3,26,0.1],[488,45,146,13.3,0.6,9.5]
  ]){
    const item=byId(id);
    assert.equal(item.grams,g);
    const converted=resizePortion(item,100);
    assert.deepEqual([converted.kcal,converted.protein,converted.carbs,converted.fat],[kcal,protein,carbs,fat]);
  }
  const breakfast=mealDraft([byId(53),resizePortion(byId(488),90)]);
  assert.equal(breakfast.totals.kcal,281.4);
  assert.equal(breakfast.totals.protein,16);
  assert.equal(Object.hasOwn(breakfast.totals,'fiber'),false);
});
