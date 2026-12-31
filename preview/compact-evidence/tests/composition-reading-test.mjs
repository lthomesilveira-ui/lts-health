import assert from 'node:assert/strict';
const NativeDate=Date;globalThis.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:['2026-10-24T15:00:00Z']));}static now(){return NativeDate.parse('2026-10-24T15:00:00Z');}};
globalThis.location={search:'?fixture=1'};
// CI also copies this test into v2 to exercise the integrated renderer.
const integrated=new URL('../',import.meta.url).pathname.endsWith('/v2/');
const {state}=await import('../src/core.js');
const {compositionModel,renderProductComposition}=await import('../src/composition-layout-v2.js');
state.ui={};state.domainStatus.body='ready';
state.data.body=[{source_record_id:'old',measured_at:'2021-03-20',source:'Synthetic old report',device_name:null,weight_kg:90},{source_record_id:'recent',measured_at:'2026-09-01',source:'Synthetic current report',device_name:null,weight_kg:86,body_fat_pct:18,skeletal_muscle_mass_kg:40}];
let model=compositionModel(),html=renderProductComposition();
assert.equal(model.period,'365');assert.equal(model.all.length,2);assert.equal(model.windowRows.length,1);
assert.ok(html.indexOf('ltsCompositionHeroCompact')<html.indexOf('productCompositionTrend'));
if(integrated){
  assert.match(html,/<details class="pgArchive" data-disclosure="measurement-records">/);
  assert.ok(html.indexOf('id="productCompositionSource"')<html.indexOf('<svg'));
  assert.doesNotMatch(html,/compositionMetricDelta|ltsCompositionChange|data-disclosure="measurement-change"/);
}else assert.ok(html.indexOf('<svg')<html.indexOf('id="productCompositionSource"'));
assert.ok(html.indexOf('<svg')<html.indexOf('data-composition-overview'));
assert.match(html,/86,0/);assert.match(html,/01\/09\/2026/);assert.match(html,/Synthetic current report/);
assert.doesNotMatch(html,/class="ltsDepthLine"/);
state.ui.productCompositionPeriod='all';assert.equal(compositionModel().windowRows.length,2);assert.match(renderProductComposition(),/20\/03\/2021/);
state.ui={};state.data.body=state.data.body.slice(0,1);html=renderProductComposition();assert.equal(compositionModel().windowRows.length,0);if(integrated){
  assert.match(html,/data-disclosure="measurement-history"/);
  assert.match(html,/0 nesta janela/);
}else assert.match(html,/histórico completo continua disponível/);assert.match(html,/20\/03\/2021/);assert.doesNotMatch(html,/<svg/,'an empty recent window never silently recenters to the old observation');
state.ui.productCompositionRecord='old';
Object.assign(state.data.body[0],{source_file:'example.jsx (SEED_BIO)',waist_hip_ratio:0.8,visceral_fat_level:4.5,bmr_kcal:1678.25});
const original=structuredClone(state.data.body[0]);
html=renderProductComposition();
assert.match(html,/Relação cintura\/quadril<\/span><b>0,80<\/b>/);
assert.match(html,/Nível de gordura visceral<\/span><b>4,5<\/b>/);
assert.match(html,/Metabolismo basal estimado<\/span><b>1\.678,25 kcal<\/b>/);
assert.ok(html.includes('Medição importada do histórico anterior'));
assert.ok(!html.includes(original.source_file));
assert.deepEqual(state.data.body[0],original);
Object.assign(state.data.body[0],{source_file:'synthetic report.pdf',waist_hip_ratio:null,visceral_fat_level:'',bmr_kcal:0});
html=renderProductComposition();
assert.match(html,/Relação cintura\/quadril<\/span><b>Não informado<\/b>/);
assert.match(html,/Nível de gordura visceral<\/span><b>Não informado<\/b>/);
assert.match(html,/Metabolismo basal estimado<\/span><b>0 kcal<\/b>/);
assert.ok(html.includes('synthetic report.pdf'));
console.log('Composition reading: recent default, full archive, chart before secondary context, original values and empty-window honesty pass.');

state.ui={productCompositionPeriod:'all'};
const observation=(date,device,weight,source='Synthetic report')=>({source_record_id:date+device,measured_at:date,device_name:device,source,weight_kg:weight});
state.data.body=[observation('2026-06-01','Device A',80),observation('2026-06-02','Device B',78),observation('2026-06-03','Device A',81)];
if(integrated){
  assert.doesNotMatch(renderProductComposition(),/compositionMetricDelta|compositionBaseline|data-disclosure="product-composition-compare"/);
  state.ui.productCompositionSource=compositionModel().origins.find(([,name])=>name==='Device A')[0];
  const pair=renderProductComposition();
  assert.match(pair,/data-disclosure="product-composition-compare"/);
  assert.match(pair,/Peso<\/span><b>\+1,0 kg/);
  assert.match(pair,/selected>01\/06\/2026/);
  assert.match(pair,/selected>03\/06\/2026/);
}else{
  assert.match(renderProductComposition(),/compositionMetricDelta">\+1,0 kg/);
  assert.match(renderProductComposition(),/Comparação com 01\/06\/2026/);
}
state.ui.productCompositionSource=compositionModel().origins.find(([,name])=>name==='Device B')[0];
assert.doesNotMatch(renderProductComposition(),/class="compositionMetricDelta"|class="compositionBaseline"/);
state.ui.productCompositionSource='all';
state.data.body.push(observation('2026-06-03','Device B',76));
assert.doesNotMatch(renderProductComposition(),/class="compositionBaseline"|class="ltsCompositionHero ltsCompositionHeroCompact"/);
