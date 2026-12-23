import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {bodyAxis,recentFit,renderEvolutionBodyChart,evolutionBodyModel}=await import('./src/evolution-body-chart.js');
const rows=[92.6,92.9,92.8,93.4].map((weight_kg,i)=>({weight_kg,source_record_id:'fake-'+i,source_name:'Test',device:'Test A',device_model:'Test A',measured_at:'2026-03-0'+(i+1)}));
const m=evolutionBodyModel(rows,'weight_kg',{today:'2026-03-08'});
const {min,max}=bodyAxis(m.points,null);
assert.ok(min<92.6&&max>93.4&&min>85&&max<100);
const band=[90,92];
const axis=bodyAxis(m.points,band);assert.ok(axis.min<=90&&axis.max>93.4);
const opts={unit:'kg',label:'Peso'};
assert.doesNotMatch(renderEvolutionBodyChart(m,opts),/data-body-target/);
assert.match(renderEvolutionBodyChart(m,{...opts,band}),/data-body-target/);
const points=m.points.map(p=>({...p,origin:JSON.stringify(['Test','Test A'])}));
const line=recentFit(points);
assert.ok(line.end>line.start);
assert.equal(recentFit(points.slice(0,2)),null);
for(const origin of [JSON.stringify(['Test','Test B']),JSON.stringify(['Test','unknown'])]){
  assert.equal(recentFit([...points.slice(0,-1),{...points.at(-1),origin}]),null);
}
assert.equal(recentFit([...points,points.at(-1)]),null);
console.log('Zoom, goal band only when supplied, same-device trend and ambiguous dates passed.');
