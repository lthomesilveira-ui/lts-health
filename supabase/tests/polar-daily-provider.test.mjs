import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readDaily, classifyDaily} from '../functions/_shared/polar-daily-provider.mjs';

const date = '2024-12-31', now = Date.parse('2025-01-01T02:15:00Z');
const row = {start_time:date+'T00:00:00',end_time:date+'T21:03:56.739',
  calories:2345,steps:3210,active_calories:456,active_duration:'PT2H45M'};
const data = (patch={}) => new Response(JSON.stringify({...row,...patch}));
const status = n => new Response(null,{status:n});
const run = async sequence => {
  const seen=[],delays=[];
  const r = await readDaily('synthetic',date,{now,sleep:async n=>delays.push(n),fetcher:async(url,init)=>{
    seen.push({url,init});
    const reply=sequence.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  }});
  assert.equal(r.attempts,seen.length);
  for (const {url,init} of seen) {
    assert.equal(url,'https://www.polaraccesslink.com/v3/users/activities/'+date);
    assert.equal(init.method,'GET');assert.equal(init.redirect,'error');
    assert.ok(init.signal instanceof AbortSignal);assert.equal(init.headers.Authorization,'Bearer synthetic');
  }
  assert.ok(!JSON.stringify(r).includes('synthetic'));
  return {...r,delays};
};
test('Summary returns only the total reported on this date and original fields',async()=>{
  const r=await run([data()]);
  assert.deepEqual(r,{date,state:'valid',http:200,attempts:1,kcal:2345,steps:3210,start:row.start_time,
    end:row.end_time,active:'PT2H45M',delays:[]});
  assert.equal(classifyDaily(date,{...row,active_duration:undefined},now).active,null);
  assert.equal(classifyDaily(date,{...row,active_duration:'synthetic raw text'},now).active,null);
});
test('Empty, partial and zero records never become daily expenditure',async()=>{
  const missing=await run([status(204)]);
  assert.equal(missing.state,'no_reading');assert.equal(missing.kcal,null);assert.equal(missing.attempts,1);
  for(const patch of [{steps:0},{calories:0},{calories:null},{calories:undefined},{steps:null},{end_time:null},
    {end_time:date+'T00:00:00'},{start_time:date+'T22:00:00'},{end_time:date+'T23:59:59'}]){
    const r=classifyDaily(date,{...row,...patch},now);
    assert.equal(r.state,'no_reading');assert.equal(r.kcal,null);assert.equal(r.steps,null);
  }
});
test('São Paulo midnight changes eligibility, never date attribution',()=>{
  const late={...row,end_time:date+'T23:59:59'};
  assert.equal(classifyDaily(date,late,Date.parse('2025-01-01T02:58:00Z')).state,'no_reading');
  assert.equal(classifyDaily(date,late,Date.parse('2025-01-01T03:00:00Z')).state,'valid');
  for(const patch of [{start_time:'2024-12-30T22:00:00'},{end_time:'2025-01-01T00:00:01'}])
    assert.equal(classifyDaily(date,{...row,...patch},now).state,'date_mismatch');
  const skipped=()=>{throw Error('not requested');};
  return Promise.all(['2024-02-30','2025-01-01',date+'?foo','../other'].map(async d=>{
    const result=await readDaily('synthetic',d,{fetcher:skipped,now});
    assert.equal(result.attempts,0);assert.equal(result.state,'date_mismatch');
  }));
});
test('Denial, redirect or malformed data cannot populate a total',async()=>{
  for(const [http,state] of [[401,'unauthorized'],[403,'forbidden'],[302,'unavailable'],[400,'unavailable']]){
    const r=await run([status(http)]);
    assert.equal(r.state,state);assert.equal(r.http,http);assert.equal(r.attempts,1);
  }
  for(const bad of [new Response('synthetic confidential'),data({calories:'2345'}),data({steps:-4}),
                    data({end_time:date+'T23:61:00'}),data({calories:true})]){
    const r=await run([bad]);assert.equal(r.state,'unavailable');assert.equal(r.kcal,null);
  }
});
test('Transient read retries are bounded and respect Retry-After',async()=>{
  const r=await run([new Error('synthetic'),status(503),data()]);
  assert.equal(r.attempts,3);assert.equal(r.state,'valid');assert.deepEqual(r.delays,[300,600]);
  const s=await run([status(502),status(503),status(504)]);
  assert.equal(s.state,'unavailable');assert.equal(s.http,504);assert.equal(s.attempts,3);
  const throttled=await run([new Response(null,{status:429,headers:{'retry-after':'60'}})]);
  assert.equal(throttled.attempts,1);assert.equal(throttled.state,'unavailable');
  const retry=await run([new Response(null,{status:429,headers:{'retry-after':'1'}}),data()]);
  assert.deepEqual(retry.delays,[1000]);assert.equal(retry.state,'valid');
});

test('ISO local timestamps can omit seconds on whole minutes',()=>{
  const r=classifyDaily(date,{...row,start_time:date+'T00:00',end_time:date+'T20:20'},now);
  assert.equal(r.state,'valid');
  assert.equal(r.start,date+'T00:00');
});
