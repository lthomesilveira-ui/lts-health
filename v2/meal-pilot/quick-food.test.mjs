import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefinition,personalFoods} from './quick-food.js';
import {asDrink,portionOptions} from './food-portions.js';

const data={food:'Zunolume',amount:'100',unit:'ml',kcal:'80',protein:'4',carbs:'10',fat:'2'};
test('Quick creation accepts comma decimals and zero, rejects missing macros and invalid units',()=>{
 const g=createDefinition({...data,unit:'g',amount:'50,5',fat:'0'});
 assert.equal(g.grams,50.5);assert.equal(g.fat,0);
 assert.deepEqual(portionOptions(g).map(a=>a.value),[50,100,150,200,250,300]);
 for(const invalid of [{food:' '},{amount:'0'},{amount:'10001'},{unit:'kg'},{protein:''},{fat:'-1'},{kcal:'n/a'}]){
  assert.throws(()=>createDefinition({...data,...invalid}));
 }
});
test('Personal food saved once per normalized name, isolated by active account',t=>{
 const db=new Map();
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  setItem:(k,v)=>db.set(k,v),getItem:k=>db.get(k)
 }});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;});
 let current='synthetic-a';
 const a=personalFoods(current,()=>current),b=personalFoods('synthetic-b',()=>current);
 const item=createDefinition(data);
 a.save(item);a.save({...item,food:'ZUNOLUMÉ',kcal:81});
 assert.equal(a.read().length,1);assert.equal(a.read()[0].kcal,81);
 current='synthetic-b';
 assert.deepEqual(a.read(),[]);assert.deepEqual(b.read(),[]);
 assert.throws(()=>a.save(item));
 b.save(item);
 assert.equal(b.read()[0].kcal,80);assert.equal(db.size,2);
});
test('Portion labels and volume conversion require an explicit historical volume',()=>{
 const beer={food:'Cerveja artesanal',unitLabel:'lata 350 ml',unitCount:2};
 const drink=asDrink(beer);
 assert.equal(drink.unitCount,700);
 assert.equal(asDrink({...beer,unitLabel:'lata',grams:700}),null);
 assert.ok(portionOptions(drink).some(p=>p.label==='Lata — 350 ml'));
 const wine=asDrink({food:'Vinho branco',unitLabel:'litro',unitCount:0.75});
 assert.equal(wine.unitCount,750);
 assert.ok(portionOptions(wine).some(p=>p.label==='Taça — 150 ml'));
 assert.deepEqual(portionOptions(wine).map(p=>p.value),[100,150,200,250,300,350,500]);
});
