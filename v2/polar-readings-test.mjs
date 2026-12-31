// Synthetic data only. No access to a user account or a Polar service.
import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {polarReadings,diaryStatus}=await import('./src/polar-readings.js');
const {energyBalance}=await import('./src/week-view.js');
const {readings}=await import('./src/week-model.js');
const today='2025-03-11',yesterday='2025-03-10',prior='2025-03-09';
const connection={status:'ready',connected:true,activity_authorized:true,
  diary:{checked_at:'2025-03-11T12:30:00Z',status:'authorization_error'}};
const total={source_record_id:'a',metric_date:today,source_name:'Polar Flow',source_family:'polar_flow',
  canonical_status:'candidate',metric_type:'total_energy_kcal',value:2500,unit:'kcal',
  flow_sync:'2025-03-12T01:45:00Z',report_closed:false};
const week={today,metrics:{energy:{status:'ready',today:{date:today,value:2200}}}};
function net(rows,status='ready',w=week){
  return energyBalance({data:{total:rows},status:{total:status}},w,{targets:{calories_kcal:1900}});
}
assert.equal(net([total]).balance,-300);
assert.equal(net([total]).through,'22:45');
assert.equal(net([{...total,value:1800}]).balance,400);
assert.equal(net([{...total,value:2200}]).balance,0);
assert.equal(net([total],'error').balance,null);
assert.equal(net([total],'ready',{today,metrics:{energy:{status:'ready',today:{date:today,value:2200,mealPending:true}}}}).balance,null);
for(const row of [{value:0},{value:null},{metric_date:yesterday},{source_family:'apple_health'},
  {metric_type:'active_energy_kcal'},{metric_type:'polar_step_samples_count'},{unit:'kJ'},
  {components_summed:true},{flow_date:yesterday},{canonical_status:'held'}]){
  assert.equal(net([{...total,...row}]).balance,null,JSON.stringify(row));
}
assert.ok(net([total,{...total,source_record_id:'b',value:2400}]).conflict);
assert.equal(net([total,{...total,source_record_id:'b',value:2400}]).balance,null);
const rows=[{...total,metric_date:prior,report_closed:true,value:2000,flow_sync:null},
  {...total,metric_date:yesterday,flow_sync:yesterday+'T17:30:00-03:00'}];
const metric=readings({data:{total:rows},status:{total:'ready'}},'7',today).metrics.total;
assert.equal(metric.count,1);
assert.equal(metric.value,2000);
assert.equal(metric.lastClosed.date,prior);
const html=polarReadings({sourceMetrics:rows},{sourceMetrics:'ready',polarSessions:'error'},connection,today);
for(const expected of ['Último fechado · 09/03','10/03 às 17:30:00 · parcial','11/03 às 09:30:00','Erro na autorização','saldo pendente','Falha ao ler os dados'])assert.ok(html.includes(expected),expected);
assert.doesNotMatch(polarReadings({sourceMetrics:rows},{sourceMetrics:'error'},connection,today),/2\.500/);
assert.equal(diaryStatus({diary:{status:'unexpected'}}),'');
console.log('PASS: Polar readings, daily authorization error, São Paulo date boundary, no inferred total, partial exclusions, net signs and conflict handling');
