import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {polarReadings}=await import('./src/polar-readings.js');
const {renderConnections}=await import('./src/polar-connection.js');
const status={sourceMetrics:'ready',polarSessions:'ready'};
const date='2026-12-31';
const source='Polar Flow · TEST_DEVICE_2345';
const mock={
  sourceMetrics:[{metric_type:'polar_step_samples_count',source_family:'polar_flow',source_name:source,
    metric_date:date,unit:'count',value:3175,sample_count:131}],
  polarSessions:[{workout_date:date,duration_minutes:77.379}]
};
const details=html=>html.replace(/<details\b[\s\S]*?<\/details>/g,'');
test('Polar puts sample counts, device and timestamps in details and converts fractional minutes',()=>{
  const before=structuredClone(mock);
  const html=polarReadings(mock,status,{status:'ready',connected:true,activity_authorized:true},date);
  const front=details(html);
  assert.match(front,/3\.175 passos/);
  assert.match(front,/contagem parcial do Polar/);
  assert.match(front,/1 h 17 min 23 s/);
  assert.doesNotMatch(front,/amostra|TEST_DEVICE|77[.,]|131|API|https?:\/\//i);
  assert.match(html,/<details class="sourceMore" data-disclosure="polar-reading-details"><summary>Detalhes/);
  assert.match(html,/131 amostras · Polar Flow · TEST_DEVICE_2345/);
  assert.deepEqual(mock,before);
  for(const [duration_minutes,expected] of [[0,'Duração indisponível'],[60,'1 h'],[40,'40 min'],[1.5,'1 min 30 s'],[59.999,'1 h']]){
    const item={...mock,polarSessions:[{workout_date:date,duration_minutes}]};
    assert.ok(polarReadings(item,status,null,date).includes('<strong>'+expected+'</strong>'));
  }
});
test('Connection actions are visible while provider details and endpoints start collapsed',()=>{
  state.autoExportConnection={status:'ready',configured:true};
  state.polarConnection={status:'ready',configured:true,connected:true,activity_authorized:true,
    update_mode:'scheduled_hourly',activity_observations:[{date,observed_steps:3175,unit:'count',sample_count:131,source_name:source}]};
  const html=renderConnections(),front=details(html);
  assert.match(front,/Conferir passos do Polar/);
  assert.match(front,/Verificar recebimento/);
  assert.match(front,/contagem de passos do Polar é parcial/);
  assert.doesNotMatch(front,/amostra|TEST_DEVICE|API|https?:\/\/|x-lts-health-key/i);
  assert.match(html,/Detalhes dos passos/);
  assert.match(html,/TEST_DEVICE_2345/);
  assert.match(html,/Detalhes de configuração do iPhone/);
  assert.match(html,/Detalhes de configuração do Polar/);
  assert.match(html,/health-auto-export-receive/);
  assert.doesNotMatch(html,/<details [^>]*\bopen\b/);
});
