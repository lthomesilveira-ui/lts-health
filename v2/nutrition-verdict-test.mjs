import assert from 'node:assert/strict';
import {test} from 'node:test';
import {syntheticData,syntheticStatus,foodRow} from '../preview/compact-evidence/tests/documented-nutrition-plan-fixture.mjs';

globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {renderProductNutrition}=await import('./src/nutrition-product.js');
const {nutritionAdvice,renderNutritionVerdict,weekNotes}=await import('./src/nutrition-verdict.js');
const {documentedNutritionPlanForDate}=await import('./src/documented-nutrition-plan.js');
const {localDay,shift,diaryReadings}=await import('./src/week-model.js');
const today=localDay(),date=i=>shift(today,i);
const fmt=d=>d.split('-').reverse().join('/');
// Exercise the weekly calculation and its standalone formatter directly.
// The diary must never embed this panel, including in collapsed details.
function weeklyPanel(){
  const {data,domainStatus:status}=state;
  const week=diaryReadings(data,status,'7',today);
  const plan=documentedNutritionPlanForDate(data.nutritionPlans,today,status.nutritionPlans);
  return renderNutritionVerdict(week,data.goals,status,plan);
}
const obsolete=/data-nutrition-week|data-nutrition-window|data-week-intake|nutrition-trends|data-week-verdict|data-nutrition-comparison|data-trend-card|nutritionPlanPeriodProduct|Médias por período/;
const row=(html,key)=>html.match(new RegExp('<li data-week-intake="'+key+'">([\\s\\S]*?)</li>'))?.[1]?.replace(/<[^>]*>/g,'')||'';
const goals={effective_from:date(-7),calories_kcal:1900,protein_g:112.5,water_ml:1500};
function setup(){
  state.ui={analysisPeriod:'90'};
  state.domainStatus={...syntheticStatus(),waterEntries:'ready',mealEntries:'ready'};
  state.data={...syntheticData(),mealEntries:[],goals:[{...goals}],
    nutrition:[foodRow(date(-8)),foodRow(date(-7),{protein_g:100}),foodRow(date(-6),{protein_g:800,known_partial:true}),foodRow(date(-1),{protein_g:140}),foodRow(today,{protein_g:350})].map(r=>({...r,water_ml:null})),
    waterEntries:[{entry_id:'w1',entry_date:date(-1),kind:'drink',volume_ml:1500},{entry_id:'w2',entry_date:today,kind:'drink',volume_ml:500}]};
}

test('Nutrition opens on the daily diary and does not render the completed week',()=>{
  setup();
  const original=structuredClone(state.data),html=renderProductNutrition(),panel=weeklyPanel();
  assert.doesNotMatch(html,obsolete);
  assert.match(html,/data-fast-search/);
  assert.match(html,/data-disclosure="nutrition-archive"/);
  assert.match(html,/data-disclosure="nutrition-document"/);
  assert.doesNotMatch(html,/Últimos sete dias encerrados|Energia 2\/7 · Proteína 2\/7 · Água 1\/7/);
  assert.ok(panel.includes(fmt(date(-7))+' a '+fmt(date(-1))));
  assert.match(panel,/data-week-verdict>Energia abaixo, proteína acima e água na referência/);
  assert.match(row(panel,'protein'),/120 g[\s\S]*8 g acima[\s\S]*113 g/);
  assert.doesNotMatch(panel,/112,5 g|7,5 g acima/);
  const week=diaryReadings(state.data,state.domainStatus,'7',today);
  assert.match(weekNotes(week,state.data.goals,state.domainStatus),/Energia 2\/7 · Proteína 2\/7 · Água 1\/7/);
  assert.equal(html.match(/data-reading-about/g)?.length,1);
  assert.doesNotMatch(panel,/≈/);
  assert.match(row(panel,'water'),/1\.500 mL[\s\S]*Na referência/);
  assert.match(row(panel,'energy'),/1\.800 kcal[\s\S]*100 kcal abaixo/);
  const water=html.match(/<section class="nvWater"[\s\S]*?<\/section>/)?.[0];
  assert.match(water,/Água de hoje[\s\S]*500<\/b> <span>de 1\.500 mL[\s\S]*Faltam 1\.000 mL/);
  assert.ok(html.indexOf('data-nutrition-water')<html.indexOf('data-meal-diary'));
  assert.equal(html.match(/data-card-water=/g)?.length,4);
  assert.match(water,/data-bottle-plan>1 garrafa \+ 300 mL até o fim do dia/);
  assert.match(water,/data-card-water="700".*data-card-water="250".*data-card-water="500".*data-card-water="other"/);
  assert.doesNotMatch(html.split('data-disclosure="nutrition-about"')[1],/Água hoje|<dd>500 mL/);
  assert.ok(html.indexOf('data-nutrition-verdict')<html.indexOf('data-meal-diary'));
  assert.equal(panel.match(/class="nvTrack"/g).length,3);
  assert.match(panel,/width:94\.74%/);
  assert.deepEqual(state.data,original);
});

test('Plan preview stays explicitly documentary and cannot cross the receipt date',()=>{
  setup();state.data.goals=[];
  const panel=weeklyPanel();
  assert.match(panel,/Referência do plano/);
  assert.match(row(panel,'energy'),/200 kcal abaixo/);
  const doc=state.data.nutritionPlans[0];
  doc.nutrition_plan.received_on=today;
  assert.doesNotMatch(weeklyPanel(),/kcal abaixo|Referência do plano/);
});

test('New goals cannot apply retroactively and changes use only daily values in the observed denominator',()=>{
  setup();state.data.goals=[{...goals,effective_from:today}];
  const fresh=weeklyPanel();
  assert.match(fresh,/referências começam hoje/);
  assert.doesNotMatch(fresh,/kcal abaixo|Referência do plano/);
  state.data.goals=[goals,{...goals,effective_from:date(-2),protein_g:107.5}];
  assert.match(row(weeklyPanel(),'protein'),/10 g acima[\s\S]*Referência média 110 g/);
});

test('A water reference can cover its observation even when food predates the first personal target',()=>{
  setup();state.data.goals=[{...goals,effective_from:date(-2)}];
  const panel=weeklyPanel();
  assert.match(panel,/data-week-verdict>Água na referência\./);
  assert.match(row(panel,'protein'),/120 g[\s\S]*Referência parcial/);
  assert.doesNotMatch(row(panel,'protein'),/abaixo|acima/);
  assert.match(row(panel,'water'),/1\.500 mL[\s\S]*Na referência/);
});

test('Empty, failed and partially read inputs never generate an adherence verdict',()=>{
  setup();
  state.domainStatus.sourceMetrics='error';
  const partial=weeklyPanel();
  assert.match(partial,/Leitura parcial/);
  assert.doesNotMatch(partial,/acima|abaixo|Na referência|data-nv-empty/);
  state.domainStatus.sourceMetrics='ready';
  state.data.nutrition=[];state.data.waterEntries=[];
  const empty=weeklyPanel();
  assert.match(empty,/Sem totais confirmados/);
  assert.doesNotMatch(empty,/acima|abaixo|Na referência/);
  assert.equal((empty.match(/width:0\.00%/g)||[]).length,3);
  assert.match(row(empty,'water'),/—[\s\S]*Sem registro/);
  assert.doesNotMatch(row(empty,'water'),/0 mL/);
});

test('An empty water diary has an unfilled track without adding water to the verdict',()=>{
  setup(); state.data.waterEntries=[];
  const original=structuredClone(state.data),html=renderProductNutrition(),panel=weeklyPanel();
  assert.match(panel,/data-week-verdict>Energia abaixo, proteína acima da referência\./);
  assert.match(row(panel,'water'),/—[\s\S]*Sem registro/);
  assert.doesNotMatch(row(panel,'water'),/0 mL/);
  assert.equal((panel.match(/width:0\.00%/g)||[]).length,1);
  assert.deepEqual(state.data,original);
  assert.match(html,/Sem divisão por refeição/);
  state.domainStatus.mealEntries='error';
  assert.match(renderProductNutrition(),/Diário indisponível/);
});

test('Partial food records retain their message without an empty value',()=>{
  setup(); state.data.nutrition=state.data.nutrition.filter(r=>r.known_partial);
  const protein=row(weeklyPanel(),'protein');
  assert.match(protein,/Só registros parciais/);
  assert.doesNotMatch(protein,/0 g|Sem registro/);
});

test('Stored historical filters cannot restore duplicate summaries or replace the daily controls',()=>{
  setup();
  for(const period of ['7','28','30','90','365','all']){
    state.ui.nutritionPeriod=period;
    const html=renderProductNutrition();
    assert.doesNotMatch(html,obsolete);
    assert.match(html,/data-nutrition-water/);
    assert.match(html,/data-meal-diary/);
    assert.match(html,/nutritionArchiveDiary/);
  }
});

function matchedWeeks(){
  setup();
  state.data.goals=[{effective_from:date(-14),calories_kcal:2000,protein_g:150,water_ml:2000}];
  state.data.nutrition=Array.from({length:15},(_,i)=>foodRow(date(-i),{
    calories_kcal:i?1900:940,protein_g:i===0?48:i<=7?120.2:168.4,water_ml:null
  }));
  state.data.waterEntries=[];
}

test('Matched weekly diagnosis stays separate from imported food today',()=>{
  matchedWeeks();
  const snapshot=structuredClone(state.data),result=nutritionAdvice(state.data,state.domainStatus,today);
  const html=renderProductNutrition(),panel=weeklyPanel();
  assert.equal(result.bottleneck,'protein');
  assert.equal(result.week.protein.count,7);
  assert.equal(result.week.protein.delta,-29.8);
  assert.equal(result.today.protein.delta,-102);
  assert.equal(result.today.water.value,null);
  assert.equal(result.today.water.delta,null);
  assert.equal(result.previous.start,date(-14));
  assert.equal(result.previous.end,date(-8));
  assert.equal(result.previous.protein.comparable,true);
  assert.match(result.sentence,/proteína.*80% da meta.*168 g para 120 g/);
  assert.ok(panel.includes(result.sentence));
  assert.ok(!html.includes(result.sentence));
  assert.doesNotMatch(html,obsolete);
  assert.match(panel,/data-nutrition-comparison/);
  assert.ok(panel.includes(fmt(date(-14))+' a '+fmt(date(-8))));
  assert.match(html,/data-meal-kcal="940"/);
  assert.match(html,/Sem divisão por refeição/);
  assert.equal(html.split('<div class="nvDetails">')[0].match(/940 kcal/g)?.length,1);
  assert.match(html,/<details class="nvConsult" data-disclosure="nutrition-archive"><summary>Histórico alimentar<\/summary>/);
  assert.equal((html.match(/data-meal-open/g)||[]).length,1);
  assert.ok(html.indexOf('data-meal-open')<html.indexOf('data-disclosure="nutrition-archive"'));
  const direct=nutritionAdvice({...state.data,energy:[],protein:[],water:[]},
    {...state.domainStatus,energy:'ready',protein:'ready',water:'ready'},today);
  assert.deepEqual(direct,result);
  assert.deepEqual(state.data,snapshot);
});

test('Changed sources, partial days or mismatched coverage suppress the prior-week trend',()=>{
  for(const replacement of [{source:'Other journal'},{known_partial:true},{protein_g:null}]){
    matchedWeeks();
    Object.assign(state.data.nutrition[9],replacement);
    const result=nutritionAdvice(state.data,state.domainStatus,today);
    assert.equal(result.previous.protein.comparable,false);
    assert.equal(result.week.protein.previous,null);
    assert.doesNotMatch(result.sentence,/queda|alta|estável|168 g/);
  }
});

test('A documented preview never becomes a confirmed target or a retroactive meal count',()=>{
  matchedWeeks();
  state.data.goals=[];
  state.data.nutritionPlans[0].nutrition_plan.daily_targets.protein_g.value=150;
  const result=nutritionAdvice(state.data,state.domainStatus,today);
  assert.equal(result.preview,true);
  assert.equal(result.today.preview,true);
  assert.match(result.sentence,/referência do plano/);
  assert.doesNotMatch(result.sentence,/da meta/);
});
