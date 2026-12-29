import assert from 'node:assert/strict';
import test from 'node:test';
import {mealVision,photoCopy} from './meal-api.js';
import {quickIndex} from './meal-fast.js';

const create=invoke=>mealVision({functions:{invoke}},'qa',()=> 'qa');
const signal=()=>new AbortController().signal;
test('verificar disponibilidade nunca anexa a foto',async()=>{
 const calls=[];
 const service=create(async(name,{body})=>{
  calls.push([name,body]);return {data:{configured:false,provider:'groq-free',secretName:'LTS_MEAL_GROQ_FREE_'+'1'.repeat(32),invalidKey:false}};
 });
 assert.equal((await service.status(signal())).configured,false);
 assert.deepEqual(calls,[['health-meal-vision',{action:'status',provider:'groq-free'}]]);
});
test('avisos distintos sem detalhes técnicos nem segunda tentativa',async()=>{
 for(const [code,status,expected=code] of [
   ['provider_key',502],['provider_quota',429],['provider_model',502],['provider_timeout',504],
   ['rate_limited',429],['invalid_estimate',502],['invalid_image',400],['not_configured',409],
   ['raw_private_text',401,'session'],['raw_private_text',500,'unavailable']
 ]){
  let tries=0;
  const service=create(async(name,{body})=>{
    assert.equal(body.consent,true);assert.equal(body.provider,'groq-free');tries++;
    return {error:{context:Response.json({error:code,detail:'raw_private_text'},{status})}};
  });
  await assert.rejects(service.analyze('fixture',signal()),e=>e.code===expected&&!String(e).includes('raw_private'));
  assert.equal(tries,1);
 }
});
test('mudança de sessão descarta uma resposta em trânsito',async()=>{
 let owner='one';
 const service=mealVision({functions:{invoke:async()=>{owner='two';return {data:{items:[]}};}}},owner,()=>owner);
 await assert.rejects(service.analyze('fixture',signal()),{code:'session'});
});
test('a cópia reduz localmente e libera o canvas mesmo quando precisa comprimir mais',()=>{
 let count=0;
 const canvas={getContext:()=>({fillRect(){},drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,'+(++count===1?'z'.repeat(1340000):'fixture')};
 globalThis.document={createElement:()=>canvas};
 try{
  assert.match(photoCopy({naturalWidth:4032,naturalHeight:3024}),/fixture$/);
  assert.equal(count,2);assert.equal(canvas.width*canvas.height,0);
 }finally{delete globalThis.document;}
});
test('a busca local oferece os sete componentes sem lançar a refeição',()=>{
 const input=[], index=quickIndex(input,{},'2026-12-28');
 for(const [query,id] of [['arroz branco',3],['feijão carioca',561],['carne de panela',328],
   ['quiabo',147],['abóbora cabotiá',64],['repolho',149],['tomate',157]]){
  assert.ok(index.search(query).some(f=>f.tacoId===id),query);
 }
 assert.equal(index.search('carne de panela')[0].tacoId,328);
 assert.deepEqual(input,[]);
});
test('a tela rejeita autorizações de outro serviço ou respostas da versão anterior',async()=>{
 for(const fields of [{},{provider:'other'},{provider:'groq-free',secretName:'WRONG'},{provider:'groq-free',invalidKey:true}]){
  const sdk=create(async()=>({data:{configured:true,secretName:'LTS_MEAL_GROQ_FREE_'+'1'.repeat(32),invalidKey:false,...fields}}));
  await assert.rejects(sdk.status(signal()),{code:'invalid_response'});
 }
});

import {foodOptions,personalPortions,photoSizes} from './meal-photo-review.js';
import {liveMeals} from './meal-fast.js';
import {resizePortion} from './meal-portions.js';

test('photo sizes remain relative to each food and leave the estimate untouched',()=>{
 const small=Object.freeze({food:'Arroz branco',grams:45,confidence:'média'});
 assert.deepEqual(photoSizes(small),[35,45,60]);
 assert.equal(small.grams,45);
 for(const [food,grams,large] of [['Arroz branco',150,200],['Feijão carioca',120,180],['Carne de porco',100,150],['Salsicha',60,70]]){
  const [p,m,g]=photoSizes({food,grams,confidence:'baixa'});
  assert.ok(p<m);assert.deepEqual([m,g],[grams,large]);
 }
});
test('ambiguous labels offer separate food bases in both directions without inheriting the other item',()=>{
 const original={grams:110,kcal:198,protein:19,carbs:0,fat:12,fiber:0,unitCount:1};
 const options=food=>foodOptions({...original,food});
 for(const [name,kinds] of [['Carne de panela',['beef','pork']],['Embutido',['linguica','salsicha']],
  ['Carne suína ou bovina',['beef','pork']],['Linguiça ou salsicha',['linguica','salsicha']]]){
  const items=options(name);assert.deepEqual(items.map(x=>x.key),kinds);
  assert.ok(items.every(x=>x.source&&!x.base.unitCount));
 }
 assert.equal(resizePortion(options('Carne bovina desfiada de panela')[1].base,100).kcal,287);
 assert.equal(resizePortion(options('Linguiça de porco grelhada')[1].base,100).kcal,278);
 assert.equal(resizePortion(options('Carne suína')[0].base,150).kcal,322.5);
 assert.equal(resizePortion(options('Salsicha')[0].base,70).kcal,207.2);
 assert.deepEqual(options('Frango desfiado'),[]);
 assert.deepEqual(options('Arroz com linguiça'),[]);
 const originalChoice=options('Carne de porco')[1];
 assert.deepEqual(originalChoice.base,{...original,food:'Carne de porco'});
});
test('personal grams use active corrections from this meal slot, matching aliases but not other preparations',()=>{
 const meal=(id,food,grams,slot='lunch')=>({entry_id:id,entry_date:'2025-01-01',kind:'meal',meal_slot:slot,
  items:[{food,grams,kcal:300,protein:10,carbs:30,fat:5}]});
 const rows=[meal('a','Arroz branco',190),meal('b','Arroz branco cozido',210),
  meal('c','Arroz',90,'dinner'),meal('d','Arroz integral',130),meal('e','Carne de porco',70),
  {...meal('f','Arroz',50),draft:true},meal('g','Arroz',400),
  {entry_id:'u',entry_date:'2025-01-01',kind:'undo',reverses:'g'},
  meal('h','Feijão preto',115),meal('i','Linguiça',80),meal('j','Acém sem gordura cozido',130)];
 const prior=structuredClone(rows),usual=personalPortions(liveMeals(rows));
 assert.equal(usual('ARROZ BRANCO COZIDO','lunch'),200);
 assert.equal(usual('Arroz','dinner'),90);
 assert.equal(usual('Arroz integral','lunch'),130);
 assert.equal(usual('Carne bovina de panela','lunch'),130);
 assert.equal(usual('Carne suína','lunch'),70);
 assert.equal(usual('Salsicha','lunch'),undefined);
 assert.equal(usual('Feijão carioca','lunch'),undefined);
 assert.equal(usual('Linguiça','snack'),80);
 assert.equal(personalPortions([])('Arroz','lunch'),undefined);
 assert.deepEqual(rows,prior);
});
