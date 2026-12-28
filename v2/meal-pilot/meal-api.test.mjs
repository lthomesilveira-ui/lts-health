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
