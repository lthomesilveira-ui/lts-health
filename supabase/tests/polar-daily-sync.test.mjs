import {test} from 'node:test';
import assert from 'node:assert/strict';
import {syncDaily} from '../functions/_shared/polar-daily-sync.mjs';
import {classifyDaily} from '../functions/_shared/polar-daily-provider.mjs';

// All fixtures and clocks are local. Exercise the same append-only readings,
// unique key and tenant filters used by the production client.
const owner='synthetic-owner', scopes=['activity:read','sleep:read','training_sessions:read'];
const date='2024-12-31', next='2025-01-01';
const before='2025-01-01T02:30:00Z', after='2025-01-01T03:15:00Z';
function database() {
  const row={user_id:owner,revision:'revision-1',scopes,tokens_encrypted:'cipher-1',
    sync_lease_until:'1970-01-01T00:00:00Z',last_scheduled_sync_at:'2024-12-30T12:17:00Z'};
  const metrics=[],statuses=[],logs=[];
  const tables={health_polar_connections:[row],health_source_daily_metrics:metrics,health_polar_total_sync_status:statuses};
  const keys={health_source_daily_metrics:['user_id','source_record_id'],health_polar_total_sync_status:['user_id']};
  function from(table) {
    assert.ok(Object.hasOwn(tables,table),'Unexpected table '+table);
    const rows=tables[table], filters=[];
    let op='select',payload,options,limit=Infinity;
    function result(single=false) {
      const matches=rows.filter(r=>filters.every(fn=>fn(r))).slice(0,limit);
      const affected=[];
      if (op==='upsert'||op==='insert') {
        if(options?.onConflict) assert.deepEqual(options.onConflict.split(','),keys[table]);
        for(const record of [payload].flat()) {
          assert.equal(record.user_id,owner);
          const old=rows.find(x=>keys[table].every(k=>record[k]===x[k]));
          if(old&&op==='insert') return {data:null,error:{code:'23505'}};
          if(old&&options?.ignoreDuplicates) continue;
          if(old) Object.assign(old,structuredClone(record));
          else rows.push({...structuredClone(record),...(table==='health_source_daily_metrics'?{id:rows.length+1}:{})});
          affected.push(old||record);
        }
      } else {
        for(const match of matches) {
          if(op==='update') Object.assign(match,structuredClone(payload));
          affected.push(match);
        }
      }
      if(single&&affected.length>1) return {data:null,error:{code:'PGRST116'}};
      return {data:structuredClone(single?affected[0]??null:affected),error:null};
    }
    const q={
      select(){return q;},eq(k,v){filters.push(r=>r[k]===v);return q;},
      lte(k,v){filters.push(r=>r[k]<=v);return q;},gte(k,v){filters.push(r=>r[k]>=v);return q;},
      in(k,values){filters.push(r=>values.includes(r[k]));return q;},
      limit(count){limit=count;return q;},
      update(data){assert.notEqual(table,'health_source_daily_metrics');op='update';payload=data;return q;},
      insert(data){op='insert';payload=data;return q;},
      upsert(data,opts){assert.notEqual(table,'health_source_daily_metrics');op='upsert';payload=data;options=opts;return q;},
      maybeSingle(){return result(true);},single(){return result(true);},
      then(resolve,reject){return Promise.resolve(result()).then(resolve,reject);}
    };
    return q;
  }
  async function rpc(name,args) {
    assert.equal(name,'health_polar_daily_log');
    assert.doesNotMatch(JSON.stringify(args),/cipher-|access-|refresh-/);
    logs.push(structuredClone(args));return {data:null,error:null};
  }
  return {from,rpc,row,metrics,statuses,logs};
}
function fixture() {
  const db=database();
  const token=i=>({access_token:'access-'+i,refresh_token:'refresh-'+i,scopes,expires_at:Date.parse(after)+86400000});
  const saved=new Map([['cipher-1',token(1)]]);
  const samples=new Map(),calls=[],refreshes=[];
  let time=before;
  const options={
    now:()=>new Date(time),
    async open(value,id){assert.equal(id,owner);assert.ok(saved.has(value));return structuredClone(saved.get(value));},
    async seal(value,id){assert.equal(id,owner);const name='cipher-'+(saved.size+1);saved.set(name,structuredClone(value));return name;},
    async renew(value){refreshes.push(value);return token(refreshes.length+1);},
    async read(access,day){
      calls.push([access,day]);
      const sample=samples.get(day);
      return typeof sample==='function'?sample(access,day):classifyDaily(day,sample,Date.parse(time),sample?200:204);
    }
  };
  const run=(at=time)=>{time=at;return syncDaily(db,owner,options);};
  const sample=(day,kcal,end)=>({start_time:day+'T00:00:00',end_time:day+'T'+end,calories:kcal,
    active_calories:321,steps:1250,active_duration:'PT3H'});
  return {db,options,run,samples,sample,calls,refreshes,saved};
}

test('São Paulo rollover re-reads the partial day, suppresses a zero day and inserts one separate daily total',async()=>{
  const {db,samples,sample,run,calls}=fixture();
  samples.set(date,sample(date,1810,'21:00:00'));
  await run();
  assert.deepEqual(calls.map(([,d])=>d).sort(),['2024-12-30',date]);
  assert.equal(db.metrics.length,1);
  const partial=structuredClone(db.metrics[0]);
  assert.equal(partial.metric_date,date);
  assert.equal(partial.value,1810);
  assert.equal(partial.source_payload.partial_day,true);
  assert.equal(partial.source_payload.report_date_closed,false);

  samples.delete(date);
  samples.set(next,{...sample(next,0,'00:05:00'),steps:0});
  await run(after);
  assert.deepEqual(calls.slice(-2).map(([,d])=>d).sort(),[date,next]);
  assert.deepEqual(db.metrics,[partial],'midnight alone must never close a partial report');
  samples.set(date,sample(date,1810,'21:00:00'));
  await run('2025-01-01T03:30:00Z');
  assert.deepEqual(db.metrics,[partial],'receiving the same partial report again is not a closed day');
  samples.set(date,sample(date,2050,'23:59:59'));
  await run('2025-01-01T03:45:00Z');
  await run('2025-01-01T04:15:00Z');
  assert.equal(db.metrics.length,2);
  assert.deepEqual(db.metrics[0],partial);
  assert.equal(partial.metric_type,'polar_intraday_energy_kcal');
  const total=db.metrics[1];
  assert.equal(total.source_record_id,'polar_flow:activity_day:total_energy_kcal:'+date);
  assert.notEqual(total.source_record_id,partial.source_record_id);
  assert.equal(total.metric_type,'total_energy_kcal');
  assert.equal(total.value,2050);
  assert.equal(total.source_payload.report_date_closed,true);
  assert.equal(total.source_payload.partial_day,false);
  assert.equal(total.source_payload.components_summed,false);
  assert.equal(db.row.revision,'revision-1');
  assert.equal(db.row.last_scheduled_sync_at,'2024-12-30T12:17:00Z');
  assert.equal(db.statuses.length,1);
  assert.ok(db.logs.length>0);
});

test('A 401 rotates the credential once, retries the day and persists it for the next run',async()=>{
  const {db,options,run,sample,refreshes,calls}=fixture();
  options.read=async (access,day)=>{
    calls.push([access,day]);
    if(access==='access-1')return classifyDaily(day,null,Date.parse(after),401);
    return classifyDaily(day,sample(day,2230,'23:59:59'),Date.parse(after),day===date?200:204);
  };
  await run(after);
  assert.deepEqual(refreshes,['refresh-1']);
  assert.equal(db.row.tokens_encrypted,'cipher-2');
  assert.equal(db.row.revision,'revision-1');
  assert.equal(db.metrics.length,1);assert.equal(db.metrics[0].value,2230);
  assert.equal(db.logs[0].p_attempts,2);assert.equal(db.logs[0].p_renewed,true);
  assert.deepEqual(calls[1],['access-2',calls[0][1]]);
  calls.length=0;
  await run('2025-01-01T04:15:00Z');
  assert.equal(refreshes.length,1);
  assert.ok(calls.length>0 && calls.every(([access])=>access==='access-2'));
  assert.equal(db.metrics.length,1);
});

test('An expired credential is refreshed before the first read across local midnight',async()=>{
  const {saved,run,calls,refreshes}=fixture();
  saved.get('cipher-1').expires_at=Date.parse(before);
  await run(after);
  assert.deepEqual(refreshes,['refresh-1']);
  assert.deepEqual(calls.map(([access])=>access),['access-2','access-2']);
});

test('An active lease excludes a parallel collection',async()=>{
  const {db,run,calls}=fixture();
  db.row.sync_lease_until='2025-01-01T03:20:00Z';
  await run(after);
  assert.deepEqual(calls,[]);
  assert.equal(db.row.sync_lease_until,'2025-01-01T03:20:00Z');
});

test('A permanent denial raises an alert without requesting a second rotation or fabricating data',async()=>{
  for (const http of [401,403]) {
    const {db,options,run,refreshes}=fixture();
    options.read=async (_,day)=>classifyDaily(day,null,Date.parse(after),http);
    assert.equal(await run(after),'authorization_error');
    assert.equal(refreshes.length,http===401?1:0);
    assert.equal(db.statuses[0].status,'authorization_error');
    assert.equal(db.logs[0].p_http,http);
    assert.deepEqual(db.metrics,[]);
  }
});

test('A closed owner record is not overwritten by a discrepancy and preserves its evidence when corroborated',async()=>{
  const {db,run,samples,sample}=fixture();
  const ownerEvidence={local_date:date,report_date_closed:true,partial_day:false,components_summed:false};
  const old={user_id:owner,id:1,metric_date:date,metric_type:'total_energy_kcal',unit:'kcal',value:2210,
    source_family:'polar_flow',canonical_status:'candidate',confidence:'user_confirmed',updated_at:before,
    source_record_id:'polar_flow:activity_day:total_energy_kcal:'+date,source_payload:ownerEvidence};
  db.metrics.push(structuredClone(old));
  samples.set(date,sample(date,2170,'23:59:59'));
  assert.equal(await run(after),'date_mismatch');
  assert.deepEqual(db.metrics,[old]);
  samples.set(date,sample(date,2210,'23:59:59'));
  assert.equal(await run('2025-01-01T03:30:00Z'),'partial');
  assert.equal(db.metrics.length,1);
  assert.deepEqual(db.metrics,[old]);
  assert.equal(db.metrics[0].confidence,'user_confirmed');
  assert.equal(db.logs.at(-2).p_result,'corroborated');
  const verified=structuredClone(db.metrics[0]);
  await run('2025-01-01T03:45:00Z');
  assert.deepEqual(db.metrics,[verified]);
});

test('A changed authorization revision cannot be overwritten by stale token rotation',async()=>{
  const {db,options,run,calls,saved}=fixture();
  saved.get('cipher-1').expires_at=Date.parse(before);
  const renew=options.renew;
  options.renew=async refresh=>{
    Object.assign(db.row,{tokens_encrypted:'another-credential',revision:'revision-2',sync_lease_until:'2025-01-01T03:40:00Z'});
    return renew(refresh);
  };
  assert.equal(await run(after),'busy');
  assert.equal(db.row.tokens_encrypted,'another-credential');
  assert.equal(db.row.sync_lease_until,'2025-01-01T03:40:00Z');
  assert.deepEqual(db.metrics,[]);
  assert.deepEqual(calls,[]);
});

test('A new dated activity permits a prior evening cutoff to close, without inventing midnight data',async()=>{
  const {db,options,sample,samples,run}=fixture();
  options.recover=2;
  samples.set(date,sample(date,2460,'23:42:30'));
  samples.set('2024-12-30',sample('2024-12-30',2111,'21:30:00'));
  await run(after);
  assert.equal(db.metrics.length,1);
  assert.equal(db.metrics[0].metric_date,'2024-12-30');
  samples.set(next,sample(next,211,'00:12:00'));
  await run('2025-01-01T04:00:00Z');
  await run('2025-01-01T04:30:00Z');
  assert.equal(db.metrics.length,3);
  assert.equal(db.metrics.find(m=>m.metric_date===date).source_payload.report_date_closed,true);
  assert.equal(db.metrics.find(m=>m.metric_date===next).source_payload.partial_day,true);
});

test('Later coverage appends, identical retries do nothing and a conflicting retry is reported',async()=>{
 const {db,samples,sample,run}=fixture();
 samples.set(date,sample(date,1800,'20:00:00'));
 await run();
 const oldest=structuredClone(db.metrics[0]);
 samples.set(date,sample(date,1800,'20:00'));
 await run();
 assert.deepEqual(db.metrics,[oldest]);
 samples.set(date,sample(date,1930,'21:15:05'));
 await run();
 assert.equal(db.metrics.length,2);
 assert.deepEqual(db.metrics[0],oldest);
 const original=structuredClone(db.metrics);
 samples.set(date,sample(date,2000,'21:15:05.000'));
 assert.equal(await run(),'date_mismatch');
 assert.deepEqual(db.metrics,original);
 samples.set(date,sample(date,1600,'19:45:00'));
 assert.equal(await run(),'date_mismatch');
 assert.deepEqual(db.metrics,original);
 samples.set(date,sample(date,2050,'23:59:59'));
 await run(after);
 const all=structuredClone(db.metrics);
 assert.equal(all.length,3);
 assert.deepEqual(all.slice(0,2),original);
 assert.equal(all[2].metric_type,'total_energy_kcal');
 samples.set(date,sample(date,2100,'23:59:59'));
 assert.equal(await run(after),'date_mismatch');
 assert.deepEqual(db.metrics,all);
});

test('A legacy partial using the old daily key is never replaced or duplicated',async()=>{
 const {db,samples,sample,run}=fixture();
 const old={user_id:owner,id:1,metric_date:date,metric_type:'total_energy_kcal',unit:'kcal',value:1700,
   source_family:'polar_flow',canonical_status:'candidate',confidence:'authenticated_provider_daily_report',
   source_record_id:'polar_flow:activity_day:total_energy_kcal:'+date,
   source_payload:{local_date:date,report_date_closed:false,partial_day:true,components_summed:false}};
 db.metrics.push(structuredClone(old));
 samples.set(date,sample(date,2050,'23:59:59'));
 assert.equal(await run(after),'date_mismatch');
 assert.deepEqual(db.metrics,[old]);
});
