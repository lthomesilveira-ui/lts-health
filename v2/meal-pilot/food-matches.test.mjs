import assert from 'node:assert/strict';
import test from 'node:test';
import {quickIndex} from './meal-fast.js';
import {isMl} from './food-portions.js';

const today='2027-01-01';
const g=(food,grams=100)=>({food,grams,kcal:123,protein:3,carbs:20,fat:2});
const ml=(food,unitCount=100)=>({...g(food,null),unitOnly:true,unitCount,unitLabel:'ml'});
const meal=(date,item)=>({kind:'meal',meal_slot:'lunch',entry_id:date,entry_date:date,items:[item]});

test('Word order, plural, accents, synonyms, typos and descriptors resolve to relevant drinks',()=>{
 const {search}=quickIndex([],{foods:[{...g('Cereal com vitamina C'),count:900}]},today);
 for(const [first,queries] of [
  ['Vitamina mista de frutas',['vitamina mista','vitamina','vitamina de frutas','batidas de frutas','misto smoothie','vitmaina mista']],
  ['Vitamina de mamão',['smoothie de mamao','mamão batida']],
  ['Suco de laranja',['suco','suco natural de laranja','laranja sumo','juice laranja']],
  ['Suco de uva integral',['sumo de UVA','uva integral sucos']],
  ['Cerveja pilsen',['cerveja','cervejas','beer','cerveja pilsner']],
  ['Vinho tinto',['vinho','tinto vinho','vinho tinto seco','red wine']],
  ['Vinho branco',['vinhos brancos','white wine']]
 ]){
  for(const query of queries){
   const items=search(query);
   assert.equal(items[0]?.food,first,query);
   assert.ok(items.every(isMl),query);
   assert.equal(items[0].group,'Catálogo',query);
  }
 }
 assert.equal(search('vitamina').some(i=>i.food.includes('Cereal')),false);
 assert.equal(search('cereal vitamina')[0].food,'Cereal com vitamina C');
 assert.ok(search('vinho tinto seco').every(i=>i.food.includes('tinto')));
 assert.equal(search('Zunolume').length,0);
 assert.equal(search('arroz branco caseiro')[0].food,search('arroz branco')[0].food);
});

test('One measured drink per product, latest serving wins, styles and sources remain distinct',()=>{
 const history=[
  meal('2026-12-29',ml('Cerveja Aurora 600 ml garrafa',600)),
  meal('2026-12-30',ml('Aurora cerveja lata 350ml',350)),
  meal('2026-12-31',ml('Cerveja Aurora Zero',350))
 ];
 const payload={foods:[
  {...g('Cerveja Aurora',470),count:99},
  {...ml('Cerveja Boreal',330),last:'2026-12-27'},
  {...g('Cerveja Canário'),barcode:'1234567890123'},
  {...ml('Cerveja Boreal garrafa 600ml',600),last:'2026-12-28'},
  {...ml('Vinho de teste',1),unitLabel:'Taça 150 ml'}
 ]};
 const before=structuredClone({history,payload});
 const {search,frequent,recent}=quickIndex(history,payload,today);
 const beers=search('cerveja');
 assert.deepEqual(beers.map(i=>i.group),['Catálogo','Histórico/recentes','Histórico/recentes','Histórico/recentes']);
 assert.ok(beers.every(isMl));
 assert.ok(beers.every(i=>!/garrafa|lata|\d+\s*ml/i.test(i.food)));
 assert.equal(beers.filter(i=>i.food.includes('Aurora')).length,2);
 assert.equal(beers.find(i=>i.food.startsWith('Aurora')).unitCount,350);
 assert.equal(beers.find(i=>i.food.startsWith('Aurora')).source,'LTS');
 assert.equal(beers.find(i=>i.food.includes('Boreal')).source,'MFP');
 assert.equal(beers.find(i=>i.food.includes('Boreal')).unitCount,600);
 assert.equal(search('vinho teste')[0].unitCount,150);
 for(const list of [frequent,recent])assert.equal(list.filter(i=>i.food.includes('Boreal')).length,1);
 assert.equal(search('1234567890123')[0].grams,100);
 assert.equal(search('canario')[0].grams,100);
 assert.deepEqual({history,payload},before);
});

test('Custom definition wins exact matches, preserving the user portion and other preparations',()=>{
 const food=ml('SUCO de Laranja',225);
 const payload={foods:[ml('Suco de laranja',150),g('Pão lunar 50g'),g('Pão lunar 100 g')],customFoods:[food,{food:'Inválido'}]};
 const {search}=quickIndex([],payload,today);
 const hits=search('suco de laranja');
 assert.equal(hits[0].food,food.food);
 assert.equal(hits[0].group,'Meus alimentos');
 assert.equal(hits[0].unitCount,225);
 assert.equal(hits.filter(i=>i.key==='suco de laranja').length,1);
 assert.ok(hits.some(i=>i.food==='Suco de laranja e banana'));
 assert.equal(search('pao lunar').length,1);
 assert.equal(search('invalido').length,0);
 assert.equal(search('suco',2).length,2);
});
