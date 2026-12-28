// Synthetic transport only. Never initialises the production Supabase client.
import assert from 'node:assert/strict';
const owner='test-owner';
let reads=0,abortRead=false,truncate=false,onRead=null,writes=[],existing=[];
const client={from(table){
  assert.equal(table,'health_medication_events');
  const where={};
  return {
    select(fields,options){assert.equal(options.count,'exact');return this;},
    eq(key,value){where[key]=value;return this;},
    async limit(){
      assert.equal(where.user_id,owner);
      assert.equal(where.event_date,today);
      reads++;
      onRead?.();
      if(abortRead)return {error:{code:'no_read'}};
      return {data:existing,count:existing.length+Number(truncate),error:null};
    },
    async insert(row){writes.push(row);existing.push(row);return {error:null};}
  };
}};
globalThis.location={search:''};
globalThis.window={supabase:{createClient:()=>client}};
const {state}=await import('./src/core.js');
const {localHealthDay}=await import('./src/health-context.js');
const {shift}=await import('./src/week-model.js');
const {protocolChecklist,intervalRecord}=await import('./src/protocol-dates.js');
const {currentChecklist,handleProtocolRegistration}=await import('./src/protocol-register.js');
const {renderTreatmentHub}=await import('./src/treatment-screen.js');
const {waterFreshness,sourceFreshness,renderDataHub}=await import('./src/data-screen.js');
const today=localHealthDay(),date=n=>shift(today,n);
const event=(n,medication='Modelo A',event_type='application',source_record_id=medication+n+event_type)=>({
  medication,event_type,source_record_id,event_date:date(n)
});
const plans=['Modelo A','Modelo B'].map((medication,i)=>({medication,source_record_id:'item'+i,
  document_date:date(-30),recorded_status:'user_reported_current_protocol'}));
const fixture=()=>({
  treatments:[event(-14),event(-7),event(-12,'Modelo B')],regimens:plans,
  protocolIntervals:plans.map(row=>intervalRecord({...row,frequency_raw:'semanal'})),
  treatmentStatuses:[],docs:[],nutritionPlans:[],sourceMetrics:[],waterEntries:[],nutrition:[],metrics:[],labs:[],
  workoutEvidence:[],polarSessions:[],uploads:[],previews:[],quality:[],meals:[]
});
const ready=data=>Object.fromEntries(Object.keys(data).map(k=>[k,'ready']));
function reset(){
  state.route='tratamentos';state.session={user:{id:owner}};state.data=fixture();
  state.errors={};state.domainStatus=ready(state.data);
  existing=[];writes=[];reads=0;abortRead=false;truncate=false;onRead=null;
}
const model=()=>currentChecklist(today);
const button=(key='modelo a',manual=false)=>({disabled:false,dataset:{registerProtocol:key,protocolDay:today,protocolManual:String(manual)}});
const tap=el=>handleProtocolRegistration(el,async()=>{},()=>{});
reset();
const data=structuredClone(state.data);
assert.equal(model().adherence.percent,50);
assert.equal(model().adherence.scheduled,false);
assert.equal(model().items[0].expected,'estimate');
assert.equal(model().items[1].expected,null);
assert.equal((renderTreatmentHub().match(/data-register-protocol/g)||[]).length,2);
assert.deepEqual(state.data,data);
assert.equal(writes.length,0);
const scheduled=[event(-7,'Modelo A','scheduled'),event(-7,' MÓDELO   A ','scheduled','duplicate'),event(-3,'Modelo B','scheduled')];
state.data.treatments.push(...scheduled,event(-7,' MÓDELO A ','application','copy'));
assert.deepEqual([model().adherence.total,model().adherence.covered,model().adherence.percent],[2,1,50]);
assert.equal(model().items.length,2);
const missing=protocolChecklist({treatments:[event(-1)],regimens:[]},{},today);
assert.equal(missing.adherence.percent,null);
state.data.treatments.push({...event(0,'Modelo A','scheduled','slot-a'),local_time:'09:00'},
  {...event(0,'Modelo A','scheduled','slot-b'),local_time:'13:00'});
assert.equal(model().items[0].eligible,false);
await tap(button());assert.equal(reads,0);
state.data.docs=[{document_type:'care_followup',document_date:date(-1),care_context:{schema_version:1,
  contacts:[{name:'PRIVATE_NAME',message:'PRIVATE_MESSAGE'}],physician_message:'PRIVATE_NOTE'}}];
assert.doesNotMatch(renderTreatmentHub(),/PRIVATE_|careMessages/);
reset();
const before=structuredClone(state.data);
await Promise.all([tap(button()),tap(button())]);
assert.equal(reads,1);assert.equal(writes.length,1);
const row=writes[0];
assert.deepEqual(Object.keys(row).sort(),['confidence','event_date','event_type','medication','source','source_record_id','user_id']);
assert.equal(row.user_id,owner);assert.equal(row.event_date,today);
assert.equal(row.medication,'Modelo A');assert.equal(row.event_type,'application');
assert.match(row.source_record_id,/^lts-application:\d{4}-\d\d-\d\d:[a-f0-9]{64}$/);
await tap(button());assert.equal(writes.length,1);
assert.deepEqual(state.data,before);
existing=[event(0,' MODELO   Á ')];
await tap(button());assert.equal(writes.length,1);
state.data.treatments.push(...existing);
assert.equal(model().items[0].done,true);
assert.doesNotMatch(renderTreatmentHub(),/data-register-protocol="modelo a"/);
reset();
state.data.treatments.push(event(-5,'Modelo B'));
await tap(button('modelo b'));assert.equal(writes.length,0);
await tap(button('modelo b',true));assert.equal(writes.length,1);
reset();
for(const key of ['treatments','regimens','treatmentStatuses','protocolIntervals']){
  state.domainStatus[key]='loading';await tap(button());
  state.domainStatus[key]='error';await tap(button());
  state.domainStatus[key]='ready';
}
assert.equal(reads,0);
await tap({dataset:{registerProtocol:'modelo a',protocolDay:date(-1)}});assert.equal(reads,0);
abortRead=true;await tap(button());abortRead=false;
truncate=true;await tap(button());truncate=false;
onRead=()=>{state.session={user:{id:'someone-else'}};};await tap(button());
assert.equal(writes.length,0);
reset();
const water=()=>waterFreshness(state.data,state.domainStatus,today);
assert.equal(water().kind,'missing');
state.data.waterEntries=[{entry_id:'w',entry_date:today,kind:'drink',volume_ml:250}];
assert.equal(water().kind,'recent');
state.data.nutrition=[{nutrition_date:today,source:'Diário',water_ml:500}];
assert.equal(water().kind,'conflict');
state.domainStatus.waterEntries='error';
assert.equal(water().kind,'unknown');
const fresh=(age,key='apple_health')=>sourceFreshness({key,status:'ready',confirmedDate:date(-age)},today).light;
assert.deepEqual([fresh(0),fresh(2),fresh(7),fresh(8),fresh(-1)],['recent','waiting','waiting','late','unknown']);
assert.equal(fresh(7,'polar_flow'),'recent');
assert.equal(fresh(90,'fleury'),'neutral');
reset();
state.data.nutrition=[{source:'MyFitnessPal',nutrition_date:date(-20)}];
const html=renderDataHub();
const [overview,archive]=html.split('data-disclosure="source-history"');
assert.match(overview,/data-source-verdict="3">3 fontes precisam de atenção/);
assert.ok(overview.indexOf('data-source-verdict')<overview.indexOf('data-source-key'));
assert.doesNotMatch(overview,/data-water-priority/);
assert.match(archive,/data-water-priority="missing"/);
assert.match(html,/data-freshness="late" data-source-key="myfitnesspal"/);
assert.match(html,/data-source-upload="myfitnesspal"/);
console.log('Checklist, weekly cadence, agenda deduplication, owner-only synthetic insert, no repeated tap, failure guards, freshness and water coverage passed.');
