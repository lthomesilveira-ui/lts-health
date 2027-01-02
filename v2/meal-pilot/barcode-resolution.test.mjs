import test from 'node:test';
import assert from 'node:assert/strict';
import {barcodeReference,barcodeSuggestions,queryBarcode} from './meal-barcode.js';
import {personalFoods} from './quick-food.js';

const code='7891025122067',other='7899999999999';
const label={food:'YoPro iogurte proteico morango 15g',unitOnly:true,unitLabel:'ml',
 unitCount:250,kcal:150,protein:15,carbs:17,fat:3};
const portion=i=>[i.unitCount,i.unitLabel,i.kcal,i.protein,i.carbs,i.fat];
test('Verified GTIN works offline, only identical unlinked portions count as personal',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('local code escaped'));
 for(const i of [[],[{...label,unitCount:200}], [{...label,fat:undefined}], [{...label,barcode:other}]]){
  const known=await queryBarcode(code,null,i);
  assert.deepEqual(portion(known),[250,'ml',150,15,17,3]);
  assert.equal(known.barcodeOrigin,'Catálogo LTS');
 }
 const item=await queryBarcode('0'+code,null,[label]);
 assert.equal(item.barcodeOrigin,'Meus alimentos');
 assert.equal(item.barcode,'0'+code);
 assert.equal(label.barcode,undefined);
 assert.deepEqual(portion(item),portion(label));
 assert.equal(barcodeReference(other,[label]),null);
 await assert.rejects(queryBarcode('7891025122068'),/invalid/);
});
test('Explicit personal links require every macro, and zero is valid',()=>{
 const record={...label,barcode:other,food:'Suco',fat:0};
 assert.equal(barcodeReference(other,[{...record,fat:null}]),null);
 assert.equal(barcodeReference(other,[record]).fat,0);
 assert.equal(barcodeReference(other,[record,{...record,kcal:93}]),null);
 assert.equal(barcodeReference(other,[{...record,unitLabel:'copos'}]),null);
});
test('Product names generate choices only, excluding conflicts and partial matches',()=>{
 const a={...label,food:'Bebida de cacau · Aurora'};
 const b={...a,barcode:code},c={...a,protein:null},d={...a,food:'Bebida com leite e café'};
 const choices=barcodeSuggestions(other,'Aurora · Bebida de cacau',[a,a,b,c,d]);
 assert.equal(choices.length,1);assert.equal(choices[0].food,a.food);
 assert.equal(choices[0].barcode,other);assert.equal(a.barcode,undefined);
 assert.deepEqual(barcodeSuggestions(other,'',[a]),[]);
 assert.deepEqual(barcodeSuggestions(other,'',[b]),[]);
});
test('Missing, incomplete, unavailable and different products are distinct',async t=>{
 let res;
 t.mock.method(globalThis,'fetch',async()=>res);
 const lookup=()=>queryBarcode(other);
 res=new Response('',{status:404});await assert.rejects(lookup(),/missing/);
 res=new Response('',{status:503});await assert.rejects(lookup(),/unavailable/);
 for(const [ean,food] of [[other,'Bebida'],[code,'']]){
  res=Response.json({status:1,product:{code:ean,product_name:'Bebida',nutriments:{proteins_100g:12}}});
  await assert.rejects(lookup(),e=>e.message==='incomplete'&&e.food===food);
 }
});
test('A linked definition survives reload, name collisions, malformed neighbors and user changes',t=>{
 const storage=new Map();
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;});
 let owner='person-a';
 const a=personalFoods(owner,()=>owner);
 storage.set('lts-health-foods-v1:'+owner,JSON.stringify([null,{barcode:1}]));
 a.save({...label,barcode:code});
 const copy=[...storage];
 assert.throws(()=>a.save({...label,barcode:'0'+code,food:'Outro'}),/código/);
 assert.throws(()=>a.save(label),/nome/);
 assert.deepEqual([...storage],copy);
 assert.equal(personalFoods(owner,()=>owner).read()[0].barcode,code);
 owner='person-b';assert.deepEqual(a.read(),[]);assert.throws(()=>a.save(label));
});
