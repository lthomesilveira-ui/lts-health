// Synthetic UI state only. The mock rejects all reads except Google status.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const attempts=[];
let status,stall;
globalThis.location={search:''};
globalThis.window={supabase:{createClient:()=>({functions:{invoke(name,{body,signal}){
  attempts.push({name,action:body.action,signal});
  if(name!=='health-google-connection'||body.action!=='status')throw Error('Unexpected operation');
  if(stall)return new Promise(()=>{});
  return Promise.resolve({data:status});
}}})}};
const {state}=await import('./src/core.js');
const {renderDataHub}=await import('./src/data-screen.js');
const {checkGoogleHealthConnection,actOnGoogleHealth,resetGoogleHealthConnection}=await import('./src/google-health-connection.js');
const instant=Date.parse('2027-01-02T01:40:00Z'); // Jan 1, 22:40 São Paulo.
function setup(t){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:instant});
  resetGoogleHealthConnection();
  attempts.length=0;
  status={configured:true,connected:true};
  stall=false;
  state.session={user:{id:'synthetic'}};
  state.data={
    nutrition:[{source:'MyFitnessPal',nutrition_date:'2026-12-27',calories_kcal:2100}],
    sourceMetrics:[['steps','count','2026-12-25'],['dietary_water_ml','mL','2026-10-13']].map(([type,unit,date])=>({
      source_record_id:'health_auto_export:'+type,source_family:'health_auto_export',canonical_status:'canonical',
      confidence:'authenticated_auto_export',metric_type:type,metric_date:date,value:500,unit})),
    waterEntries:[{kind:'drink',volume_ml:250,entry_id:'water',entry_date:'2027-01-01'}],
    workoutEvidence:[{source_family:'polar_flow',workout_date:'2026-12-31',evidence_status:'confirmed'}],
    labs:[],meals:[],polarSessions:[],metrics:[],uploads:[],quality:[],previews:[]
  };
  state.domainStatus=Object.fromEntries(Object.keys(state.data).map(k=>[k,'ready']));
}
test('Daily source age and source-specific water remain separate from today’s diary',t=>{
  setup(t);
  const before=structuredClone(state.data);
  const html=renderDataHub();
  assert.match(html,/data-source-as-of>Hoje · <time datetime="2027-01-01">01\/01\/2027/);
  assert.match(html,/data-source-verdict="2">2 fontes precisam de atenção/);
  assert.match(html,/Apple Saúde<\/b><small data-source-age>Desatualizado · há 7 dias/);
  assert.match(html,/MyFitnessPal<\/b><small data-source-age>Desatualizado · há 5 dias/);
  assert.match(html,/data-source-water-through="2026-10-13">Água só até 13\/10\/2026/);
  assert.equal((html.match(/data-source-water-through/g)||[]).length,1);
  assert.match(html,/data-water-priority="recent"/);
  assert.deepEqual(state.data,before);
  state.domainStatus.sourceMetrics='error';
  assert.doesNotMatch(renderDataHub(),/data-source-water-through|há 7 dias/);
  assert.deepEqual(attempts,[]);
});
test('Expired authorization offers one renewal and no implicit hydration reads',async t=>{
  setup(t);
  status={...status,last_error:'authorization_expired',last_read_at:'2026-12-08T12:00:00Z',
    last_scheduled_attempt_at:'2027-01-01T23:36:00Z'};
  await checkGoogleHealthConnection({initialRead:true});
  const html=renderDataHub();
  assert.ok(html.indexOf('data-google-expired')<html.indexOf('data-source-verdict'));
  assert.match(html,/Autorização expirada/);
  assert.match(html,/Última conferência de água em 08\/12\/2026/);
  assert.match(html,/01\/01\/2027, 20:36 não confirmou uma nova leitura/);
  assert.match(html,/data-google-health-action="authorize">Autorizar novamente/);
  assert.equal((html.match(/data-google-health-action=/g)||[]).length,1);
  assert.doesNotMatch(html,/Consulta automática iniciada|Aguarde um instante|Conta autorizada/);
  await actOnGoogleHealth('read');
  await actOnGoogleHealth('inspect-hydration');
  assert.deepEqual(attempts.map(a=>a.action),['status']);
  status={configured:true,connected:true};
  await checkGoogleHealthConnection();
  assert.doesNotMatch(renderDataHub(),/data-google-expired|Autorizar novamente/);
  assert.match(renderDataHub(),/data-google-health-action="read"/);
});
test('Stalled Google status times out, clears busy state and allows a status retry',async t=>{
  setup(t);
  stall=true;
  const check=checkGoogleHealthConnection();
  await Promise.resolve();
  assert.match(renderDataHub(),/data-google-health [^>]*aria-busy="true"/);
  t.mock.timers.tick(15000);
  await check;
  assert.ok(attempts[0].signal.aborted);
  const html=renderDataHub();
  assert.match(html,/data-google-health [^>]*aria-busy="false"/);
  assert.match(html,/Não foi possível concluir a verificação/);
  assert.match(html,/data-google-health-action="check">Verificar Google Health/);
  stall=false;
  await actOnGoogleHealth('check');
  assert.match(renderDataHub(),/Conta autorizada/);
  assert.deepEqual(attempts.map(a=>a.action),['status','status']);
});
