import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {closedPeriods,progressSummary}=await import('./src/progress-insights.js');
const {progressInsights}=await import('./src/insight-view.js');
const {renderProductLabs}=await import('./src/labs-layout-v2.js');
const {renderProductComposition}=await import('./src/composition-layout-v2.js');
const {renderProductTraining}=await import('./src/training-reference-v2.js');

const today='2026-03-31';
const food=(day,energy,protein,known_partial=false)=>({source:'Exemplo',source_record_id:'dia-'+day,nutrition_date:'2026-03-'+day,calories_kcal:energy,protein_g:protein,known_partial});
const session={workout_date:'2026-03-30',is_canonical:true,source_record_id:'session',record_status:'validated',location:'Local de teste'};
const diary={
  nutrition:[food('01',2400,40),food('10',2700,30),food('29',2947.71,25.785714285714285),food('30',99999,1000,true),food('31',99999,1000)],
  workouts:[session,session,{...session,source_record_id:'hidden',record_status:'quarantined'}],
  sourceMetrics:[{metric_date:'2026-03-29',metric_type:'sleep_duration_h',unit:'h',source_name:'Exemplo',value:7.55,canonical_status:'canonical'}],
  exercises:[],sets:[],body:[],labs:[],waterEntries:[],mealEntries:[]
};
const status=Object.fromEntries(Object.keys(diary).map(k=>[k,'ready']));
const reset=(overrides={})=>{state.data={...diary,...overrides};state.ui={};state.domainStatus={...status};state.errors={};};

test('week, four weeks and month use closed days, eligible rows and unique sessions only',()=>{
  const copy=structuredClone(diary);
  const html=closedPeriods(diary,status,today);
  assert.match(html,/<details class="pgArchive" data-disclosure="closed-periods"><summary>Semana e mês/);
  const [,week,four,month]=html.split('<div class="pgPeriod">');
  assert.match(week,/24\/03 a 30\/03/);
  assert.match(week,/2\.948 kcal/);
  assert.match(week,/>26 g</);
  assert.match(week,/>7 h 33</);
  assert.match(four,/2\.824 kcal/);
  assert.match(month,/2\.683 kcal/);
  assert.equal((html.match(/Treinos<\/dt><dd>1<\/dd>/g)||[]).length,3);
  assert.doesNotMatch(html,/25,78|947,71|99\.999|0 mL/);
  assert.equal((closedPeriods(diary,status,'2026-03-08').match(/class="pgPeriod"/g)||[]).length,2);
  assert.equal((closedPeriods(diary,status,'2026-03-01').match(/class="pgPeriod"/g)||[]).length,2);
  assert.doesNotMatch(closedPeriods(diary,{...status,sourceMetrics:'error',workouts:'error'},today),/<dd>/);
  assert.deepEqual(diary,copy);
});

test('the five answers precede the archive and weak insights do not lead',()=>{
  reset();const before=structuredClone(state.data);
  const html=progressSummary(today);
  assert.equal((html.match(/data-answer="/g)||[]).length,5);
  assert.ok(html.indexOf('data-answer="next"')<html.indexOf('data-disclosure="closed-periods"'));
  const insights=progressInsights(today);
  assert.doesNotMatch(insights.split('data-disclosure="insight-archive"')[0],/confiança baixa|data-confidence="Baixa"|ainda não dá para/i);
  assert.match(insights,/data-disclosure="insight-archive"/);
  assert.equal((insights.match(/class="ixInvitation"/g)||[]).length,4);
  assert.deepEqual(state.data,before);
});

test('all markers add up, including an unclassified result and one count per catalogue alias',()=>{
  const marker=(biomarker,result_numeric)=>({biomarker,result_numeric,result_raw:String(result_numeric),collection_date:'2026-03-24',
    laboratory:'Origem exemplo',method:'A',unit:'u/L',reference_range:'10 a 20 u/L',source_record_id:biomarker});
  reset({labs:[marker('Ferro',14),marker('Ferro sérico',14),marker('Marcador',21),marker('Hematócrito',22),marker('Outro',16)]});
  const before=structuredClone(state.data);const html=renderProductLabs();
  assert.match(html,/<strong class="lrCount">4 marcadores na coleta<\/strong>/);
  const groups=Array.from(html.matchAll(/data-tier="(\w+)"[^>]*><summary>.*?<b>(\d+)<\/b><\/summary>/g),m=>[m[1],+m[2]]);
  assert.deepEqual(groups,[['attention',1],['monitor',1],['within',1],['unknown',1]]);
  assert.match(html,/Sem faixa ou valor único, confira o laudo/);
  assert.equal((html.match(/Sobre estes dados/g)||[]).length,1);
  assert.match(html,/<details class="lrCollection" data-disclosure="lab-collections">/);
  assert.deepEqual(state.data,before);
});

test('the measurement headline carries the delta once, other origins and sessions stay folded',()=>{
  const scale=(at,weight_kg)=>({source_record_id:at,measured_at:at,source:'Origem exemplo',device_name:'Balança',weight_kg});
  reset({body:[scale('2026-01-02',85),scale('2026-01-09',86)]});
  const before=structuredClone(state.data);
  state.ui={productCompositionPeriod:'all'};
  const body=renderProductComposition();
  assert.equal((body.match(/class="compositionMetricDelta">\+1,0 kg/g)||[]).length,1);
  assert.match(body,/<details class="pgArchive lrCollection" data-disclosure="measurement-history">/);
  assert.match(body,/<details data-composition-overview data-reading-about/);
  assert.equal((body.match(/data-bio-conditions/g)||[]).length,1);
  const training=renderProductTraining();
  assert.match(training,/<details class="tcLastSession"[^>]+data-coach-latest>/);
  assert.match(training,/Local de teste/);
  assert.match(training,/<details data-reading-about data-disclosure="coach-about">/);
  assert.deepEqual(state.data,before);
});
