import assert from 'node:assert/strict';
import {test} from 'node:test';
import {syntheticData,syntheticStatus,foodRow} from '../preview/compact-evidence/tests/documented-nutrition-plan-fixture.mjs';

globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {renderProductNutrition}=await import('./src/nutrition-product.js');
const {localDay,shift}=await import('./src/week-model.js');
const today=localDay(),date=i=>shift(today,i);
const fmt=d=>d.split('-').reverse().join('/');
const top=html=>html.match(/<section class="nutritionIntake nutritionVerdict"[\s\S]*?<\/section>/)?.[0]||'';
const row=(html,key)=>html.match(new RegExp('<li data-week-intake="'+key+'">([\\s\\S]*?)</li>'))?.[1]?.replace(/<[^>]*>/g,'')||'';
const goals={effective_from:date(-7),calories_kcal:1900,protein_g:112.5,water_ml:1500};
function setup(){
  state.ui={analysisPeriod:'90'};
  state.domainStatus={...syntheticStatus(),waterEntries:'ready',mealEntries:'ready'};
  state.data={...syntheticData(),mealEntries:[],goals:[{...goals}],
    nutrition:[foodRow(date(-8)),foodRow(date(-7),{protein_g:100}),foodRow(date(-6),{protein_g:800,known_partial:true}),foodRow(date(-1),{protein_g:140}),foodRow(today,{protein_g:350})].map(r=>({...r,water_ml:null})),
    waterEntries:[{entry_id:'w1',entry_date:date(-1),kind:'drink',volume_ml:1500},{entry_id:'w2',entry_date:today,kind:'drink',volume_ml:500}]};
}

test('Nutrition opens on the same seven completed days as Hoje, retaining the current drink separately',()=>{
  setup();
  const original=structuredClone(state.data),html=renderProductNutrition(),panel=top(html);
  assert.match(html,/data-period="7" aria-pressed="true"/);
  assert.ok(panel.includes(fmt(date(-7))+' a '+fmt(date(-1))));
  assert.match(panel,/data-nutrition-verdict>Energia abaixo, proteína acima e água na referência/);
  assert.match(row(panel,'protein'),/2\/7 dias[\s\S]*120 g[\s\S]*8 g acima[\s\S]*113 g/);
  assert.match(panel,/média 120 g · referência 112,5 g · 7,5 g acima/);
  assert.doesNotMatch(panel,/≈/);
  assert.match(row(panel,'water'),/1\/7 dias[\s\S]*1\.500 mL[\s\S]*Na referência/);
  assert.match(row(panel,'energy'),/1\.800 kcal[\s\S]*100 kcal abaixo/);
  assert.match(panel,/Água hoje[\s\S]*<dd>500 mL<\/dd>/);
  assert.ok(html.indexOf('data-nutrition-verdict')<html.indexOf('data-meal-diary'));
  assert.equal(panel.match(/class="nvTrack"/g).length,3);
  assert.match(panel,/width:94\.74%/);
  assert.deepEqual(state.data,original);
});

test('Plan preview stays explicitly documentary and cannot cross the receipt date',()=>{
  setup();state.data.goals=[];
  const panel=top(renderProductNutrition());
  assert.match(panel,/Prévia do plano/);
  assert.match(row(panel,'energy'),/200 kcal abaixo/);
  const doc=state.data.nutritionPlans[0];
  doc.nutrition_plan.received_on=today;
  assert.doesNotMatch(top(renderProductNutrition()),/kcal abaixo|Prévia do plano/);
});

test('New goals cannot apply retroactively and changes use only daily values in the observed denominator',()=>{
  setup();state.data.goals=[{...goals,effective_from:today}];
  const fresh=top(renderProductNutrition());
  assert.match(fresh,/referências começam hoje/);
  assert.doesNotMatch(fresh,/kcal abaixo|Prévia do plano/);
  state.data.goals=[goals,{...goals,effective_from:date(-2),protein_g:107.5}];
  assert.match(row(top(renderProductNutrition()),'protein'),/10 g acima[\s\S]*Referência média 110 g/);
});

test('A water reference can cover its observation even when food predates the first personal target',()=>{
  setup();state.data.goals=[{...goals,effective_from:date(-2)}];
  const panel=top(renderProductNutrition());
  assert.match(panel,/data-nutrition-verdict>Água na referência\./);
  assert.match(row(panel,'protein'),/120 g[\s\S]*Referência parcial/);
  assert.doesNotMatch(row(panel,'protein'),/abaixo|acima/);
  assert.match(row(panel,'water'),/1\.500 mL[\s\S]*Na referência/);
});

test('Empty, failed and partially read inputs never generate an adherence verdict',()=>{
  setup();
  state.domainStatus.sourceMetrics='error';
  const partial=top(renderProductNutrition());
  assert.match(partial,/Leitura parcial/);
  assert.doesNotMatch(partial,/acima|abaixo|Na referência|data-nv-empty/);
  state.domainStatus.sourceMetrics='ready';
  state.data.nutrition=[];state.data.waterEntries=[];
  const empty=top(renderProductNutrition());
  assert.match(empty,/Sem totais confirmados/);
  assert.doesNotMatch(empty,/acima|abaixo|Na referência/);
  assert.equal((empty.match(/width:0\.00%/g)||[]).length,3);
  assert.match(row(empty,'water'),/0\/7 dias[\s\S]*0 mL[\s\S]*Sem registro/);
});

test('An empty water diary has an unfilled track without adding water to the verdict',()=>{
  setup(); state.data.waterEntries=[];
  const original=structuredClone(state.data),html=renderProductNutrition(),panel=top(html);
  assert.match(panel,/data-nutrition-verdict>Energia abaixo, proteína acima da referência\./);
  assert.match(row(panel,'water'),/0\/7 dias[\s\S]*0 mL[\s\S]*Sem registro/);
  assert.equal((panel.match(/width:0\.00%/g)||[]).length,1);
  assert.deepEqual(state.data,original);
  assert.match(html,/class="nvNoMeals"/);
  state.domainStatus.mealEntries='error';
  assert.doesNotMatch(renderProductNutrition(),/nvNoMeals/);
});

test('Partial food records retain their message without an empty value',()=>{
  setup(); state.data.nutrition=state.data.nutrition.filter(r=>r.known_partial);
  const protein=row(top(renderProductNutrition()),'protein');
  assert.match(protein,/Só registros parciais/);
  assert.doesNotMatch(protein,/0 g|Sem registro/);
});

test('Explicit longer periods remain available with the original water panel and full archive',()=>{
  setup();
  for(const period of ['30','90','365','all']){
    state.ui.nutritionPeriod=period;
    const html=renderProductNutrition();
    assert.ok(html.includes('data-period="'+period+'" aria-pressed="true"'));
    assert.match(html,/Água consumida/);
    assert.match(html,/nutritionArchiveDiary/);
    assert.match(html,/data-nutrition-week/);
  }
});
