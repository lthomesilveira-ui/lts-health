import test from 'node:test';
import assert from 'node:assert/strict';
import {createMealVisionHandler} from './handler.mjs';

const origin = 'https://lthomesilveira-ui.github.io';
const user = {id:'AABBCCDD-1234-4567-890a-BBCCDDEEFF00', role:'authenticated', is_anonymous:false};
const provider='groq-free';
const ownerKey='gsk_'+'q'.repeat(52);
const secretName = 'LTS_MEAL_GROQ_FREE_aabbccdd12344567890abbccddeeff00';
const item = {food:'Pão francês', grams:50, unitCount:1, kcal:140, protein:5, carbs:27, fat:1, fiber:1, confidence:'média'};
const prefix = 'data:image/jpeg;base64,';
// Generated 16px solid-color JPEG fixture. No user photo or external endpoint.
const image = prefix + '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKjAB//Z';
const analyze = {action:'analyze', provider, consent:true, image};
const statusBody={action:'status',provider};
const result = items => ({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({items})}}]});
const setup = (overrides={}) => {
  const calls = [], reads = [], events = [];
  const env = {SUPABASE_URL:'https://sandbox.invalid', SUPABASE_ANON_KEY:'public-fixture', [secretName]:ownerKey, ...overrides.env};
  const handler = createMealVisionHandler({
    report(code){events.push(code);},
    getEnv(name) { reads.push(name);return env[name]; },
    async request(url,opts) {
      calls.push({url:String(url),...opts});
      if (String(url) === 'https://sandbox.invalid/auth/v1/user')
        return Response.json(overrides.user ?? user,{status:overrides.status ?? 200});
      if(overrides.timeout)throw new DOMException('private details','TimeoutError');
      if (overrides.reject) throw Error('do not leak private details');
      return Response.json(overrides.output ?? result([item]), {status:overrides.modelStatus ?? 200,headers:overrides.headers});
    }
  });
  async function send(payload=analyze, headers={}, method='POST') {
    return handler(new Request('https://sandbox.invalid/functions/v1/health-meal-vision', {
      method, headers:{origin,authorization:'Bearer sandbox-user-token','content-type':'application/json',...headers},
      body:method==='POST'?JSON.stringify(payload):undefined
    }));
  }
  return {send, calls, reads, events};
};

test('exact origin and preflight only, no cookie auth',async()=>{
  const {send,calls}=setup();
  assert.equal((await send(analyze,{origin:'https://other.invalid'})).status,403);
  assert.equal((await send(analyze,{},'GET')).status,405);
  assert.equal((await send(analyze,{authorization:''})).status,401);
  const res=await send(null,{},'OPTIONS');
  assert.equal(res.status,204);
  assert.equal(res.headers.get('access-control-allow-origin'),origin);
  assert.equal(calls.length,0);
});
test('failed, malformed or anonymous accounts cannot reach any private key',async()=>{
  for(const overrides of [{status:401},{user:{...user,is_anonymous:true}},{user:{...user,id:'invalid'}},{user:{...user,role:'anon'}}]){
    const {send,calls,reads}=setup(overrides);
    assert.equal((await send()).status,401);
    assert.equal(calls.length,1);
    assert(!reads.includes(secretName));
  }
});
test('status validates the bearer and exposes the verified owner key name only',async()=>{
  for(const key of [undefined,ownerKey]){
    const {send,calls}=setup({env:{[secretName]:key,OPENAI_API_KEY:'never-use'}});
    const status=await send(statusBody);
    assert.deepEqual(await status.json(),{configured:!!key,secretName,provider,invalidKey:false});
    assert.equal(status.headers.get('cache-control'),'no-store');
    assert.equal(calls.length,1);
    assert.equal(calls[0].headers.authorization,'Bearer sandbox-user-token');
    assert.equal(calls[0].headers.apikey,'public-fixture');
    assert.equal(calls[0].body,undefined);
    if(!key)assert.equal((await send()).status,409);
    assert(calls.every(c=>c.method==='GET'));
  }
});
test('owner isolation, explicit consent and no user-supplied key or model',async()=>{
  const other=setup({user:{...user,id:'b83aef17-5299-4497-a3d4-7ad7d78e6e67'}});
  assert.equal((await other.send()).status,409);
  const {send,calls}=setup();
  for(const fields of [{consent:false},{consent:'true'},{consent:undefined},{key:'override'},{model:'override'},{user_id:user.id}]){
    assert((await send({...analyze,...fields})).status>=400);
  }
  assert(calls.every(c=>c.method==='GET'));
});
test('rejects malformed, oversized and disguised images before the model call',async()=>{
  const {send,calls}=setup();
  for(const value of ['https://example.invalid',null,prefix+'broken',prefix+btoa('\xff\xd8\xff\xd9'),image.slice(0,-12),prefix+'a'.repeat(1_335_000)]){
    assert((await send({...analyze,image:value})).status>=400);
  }
  assert(calls.every(c=>c.method==='GET'));
});
test('one image, stripped metadata, fixed model and schema, no history or identifiers',async()=>{
  const {send,calls}=setup();
  const raw=atob(image.slice(prefix.length));
  const withMetadata=prefix+btoa(raw.slice(0,2)+'\xff\xe1\0\x08SECRET\xff\xe2\0\x05ICC'+raw.slice(2));
  assert.deepEqual(await (await send({...analyze,image:withMetadata})).json(),{items:[item]});
  assert.equal(calls.length,2);
  const c=calls[1],body=JSON.parse(c.body);
  assert.equal(c.url,'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(c.redirect,'error');
  assert.equal(c.headers.Authorization,'Bearer '+ownerKey);
  assert.equal(body.model,'qwen/qwen3.8-27b');
  assert.equal(body.max_completion_tokens,1800);
  assert.equal(body.reasoning_effort,'none');
  assert.equal(body.stream,false);
  assert.deepEqual(body.response_format,{type:'json_object'});
  assert.deepEqual(Object.keys(body).sort(),['max_completion_tokens','messages','model','reasoning_effort','response_format','stream','temperature']);
  assert.equal(body.messages.length,1);
  const [prompt,data]=body.messages[0].content;
  assert.match(prompt.text,/JSON/);
  for(const field of Object.keys(item))assert(prompt.text.includes(field));
  assert.equal(data.type,'image_url');
  assert(data.image_url.url.startsWith(prefix));
  assert(!atob(data.image_url.url.slice(prefix.length)).includes('SECRET'));
  for(const forbidden of [user.id,secretName,'sandbox-user-token',ownerKey])assert(!c.body.includes(forbidden));
});
test('Brazilian plate guidance is conditional and uncertain foods reach review without forced substitutions',async()=>{
  const draft = [
    {...item, food:'Carne de panela', grams:140, unitCount:null, kcal:285, protein:32, carbs:2, fat:16, fiber:0, confidence:'baixa'},
    {...item, food:'Embutido', grams:75, unitCount:1, kcal:183, protein:10, carbs:2, fat:15, fiber:0, confidence:'baixa'},
    {...item, food:'Arroz', grams:65, unitCount:null, kcal:83, protein:2, carbs:18, fat:0.2, fiber:1, confidence:'média'}
  ];
  const {send,calls}=setup({output:result(draft)});
  assert.deepEqual(await (await send()).json(),{items:draft});
  assert.equal(calls.length,2);
  const prompt=JSON.parse(calls[1].body).messages[0].content[0].text;
  assert.match(prompt,/prato.*talher.*escala.*altura/i);
  assert.match(prompt,/prato brasileiro.*cheio.*arroz.*feijão.*carne.*linguiça/i);
  assert.match(prompt,/porções menores.*sem multiplicador.*centro da faixa/i);
  assert.match(prompt,/faltar escala.*confiança média ou baixa/i);
  assert.match(prompt,/bovina.*desfiada.*porco.*"carne de panela" e confiança baixa/i);
  assert.match(prompt,/linguiça.*moagem.*salsicha.*"embutido" e confiança baixa/i);
});
test('no visible food yields an empty draft, never a fabricated item',async()=>{
  assert.deepEqual(await (await setup({output:result([])}).send()).json(),{items:[]});
});
test('rejects invalid nutrient ranges, missing data, extra keys, partial answers and excess rows',async()=>{
  const invalid = [{protein:null},{fiber:undefined},{carbs:-1},{kcal:1e8},{fat:80},{grams:0},{unitCount:0},
    {food:' '},{confidence:'unknown'},{extra:true}].map(x=>result([{...item,...x}]));
  for(const output of [...invalid,result(Array(13).fill(item)),{choices:[{...result([item]).choices[0],finish_reason:'length'}]}]){
    assert.equal((await setup({output}).send()).status,502);
  }
});
test('no automatic provider retries, errors are redacted',async()=>{
  for(const overrides of [{reject:true},{modelStatus:429},{modelStatus:500}]){
    const {send,calls}=setup(overrides);
    const res=await send();
    assert.equal(res.status,overrides.modelStatus===429?429:502);
    assert.doesNotMatch(await res.text(),/private details|fixture|data:image|Pão/);
    assert.equal(calls.length,2);
  }
});

test('distinguishes configuration, quota, permission and transport without exposing provider messages',async()=>{
  for(const [config,expected] of [
    [{modelStatus:401},'provider_key'],[{modelStatus:403},'provider_model'],[{modelStatus:404},'provider_model'],
    [{modelStatus:429,output:{error:{code:'insufficient_quota',message:'private details'}}},'provider_quota'],
    [{modelStatus:429},'rate_limited'],[{modelStatus:429,headers:{'x-ratelimit-remaining-requests':'0'}},'provider_quota'],
    [{modelStatus:429,headers:{'x-ratelimit-remaining-requests':'88'}},'rate_limited'],[{modelStatus:402},'provider_quota'],[{modelStatus:400,output:{error:{code:'model_decommissioned'}}},'provider_model'],[{timeout:true},'provider_timeout'],[{modelStatus:504},'provider_timeout'],
    [{modelStatus:400,output:{error:{code:'invalid_image'}}},'invalid_image'],
    [{reject:true},'provider_error'],[{output:result([{...item,fiber:-1}])},'invalid_estimate']
  ]){
    const {send,calls,events}=setup(config);
    const res=await send();
    assert.deepEqual(await res.json(),{error:expected});
    assert.deepEqual(events,[expected]);
    assert.equal(calls.length,2);
  }
  for(const configured of [true,false]){
    const {send,calls,events}=setup({env:{[secretName]:configured?ownerKey:undefined}});
    await send(statusBody);
    assert.deepEqual(events,[configured?'groq_key_present':'groq_no_key']);
    assert.equal(calls.length,1);
  }
});
test('stale consent, mismatched provider, multiple providers and credentials are refused before inference',async()=>{
  const {send,calls}=setup();
  for (const body of [{action:'status'},{...statusBody,provider:'custom'},{...analyze,provider:undefined},
    {...analyze,provider:'other'},{...analyze,key:ownerKey},{...analyze,models:['fallback']},{...analyze,endpoint:'other'}]){
    assert.ok((await send(body)).status>=400);
  }
  assert.ok(calls.every(c=>c.method==='GET'));
});
test('no alternative credential, including a leftover key from the old app',async()=>{
 for(const bad of ['sk-test','   ',undefined,'bad-header\nvalue']){
  const {send,calls,reads}=setup({env:{[secretName]:bad,GROQ_API_KEY:ownerKey,
   [secretName.replace('GROQ_FREE','OPENAI')]:'obsolete'}});
  assert.deepEqual(await (await send(statusBody)).json(),{provider,configured:false,secretName,invalidKey:!!bad?.trim()});
  assert.equal((await send()).status,409);
  assert.ok(calls.every(c=>c.method==='GET'));
  assert.ok(reads.every(k=>k.startsWith('SUPABASE_')||k===secretName));
 }
});
test('incomplete, refused, tool-only, and malformed results never populate the editor',async()=>{
 for(const message of [{refusal:'no'},{tool_calls:[{}]},{content:'not JSON'},{content:'{}'}]){
  const output=result([item]);Object.assign(output.choices[0].message,message);
  assert.deepEqual(await (await setup({output}).send()).json(),{error:'invalid_estimate'});
 }
});
