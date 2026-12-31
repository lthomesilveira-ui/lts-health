import assert from 'node:assert/strict';
import {test} from 'node:test';
import {syntheticData,syntheticStatus,foodRow,sourceMetric} from '../preview/compact-evidence/tests/documented-nutrition-plan-fixture.mjs';

globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {renderProductNutrition}=await import('./src/nutrition-product.js');
const {nutritionPlanComparison}=await import('./src/nutrition-plan-comparison.js');
const {renderNutritionPlanComparison}=await import('./src/nutrition-plan-view.js');
const {localDay,shift,readings,diaryReadings}=await import('./src/week-model.js');

const today=localDay(),day=offset=>shift(today,offset);
function setup(){
  state.domainStatus={...syntheticStatus(),mealEntries:'ready',waterEntries:'ready'};
  state.ui={nutritionPeriod:'90',nutritionDate:today};
  state.data={...syntheticData(),waterEntries:[],mealEntries:[]};
  state.data.nutrition=[foodRow(day(-8)),foodRow(day(-7),{protein_g:110}),
    foodRow(day(-2),{protein_g:70,known_partial:true}),foodRow(day(-1),{protein_g:120}),
    foodRow(today,{protein_g:45,calories_kcal:850})];
  state.data.waterEntries=[{entry_date:day(-1),entry_id:'drink-a',kind:'drink',volume_ml:250}];
  // The nutrition fixture's water is an import. Keep the native-only day separate.
  state.data.nutrition.forEach(row=>{row.water_ml=null;});
  state.data.sourceMetrics=[sourceMetric(day(-7),'dietary_protein_g',140)];
  state.data.goals=[{effective_from:day(-9),calories_kcal:1600,protein_g:95,water_ml:1800,
    notes:JSON.stringify({type:'historical_protocol',documented_on:day(-9),current_validity:'unconfirmed',source:'synthetic'})},
    {effective_from:today,calories_kcal:2350,protein_g:165.5,water_ml:2650}];
}
const obsolete=/data-nutrition-week|data-nutrition-window|nutrition-trends|data-week-intake|data-week-verdict|nutritionPlanPeriodProduct|data-trend-card/;
const planMetric=(html,key)=>html.match(new RegExp('data-plan-metric="'+key+'"[\\s\\S]*?</small>'))?.[0]||'';
const archivedDay=html=>html.match(/<section id="nutritionArchiveDiary"[\s\S]*?<\/section>/)?.[0]||'';
const fmt=iso=>iso.split('-').reverse().join('/');

test('The diary resolver still agrees with Hoje on sources, partial days and native water',()=>{
  setup();
  const initial=structuredClone(state.data);
  const weekly=diaryReadings(state.data,state.domainStatus,'7',today);
  const home=readings({data:{...initial,protein:initial.sourceMetrics},status:{...state.domainStatus,energy:'ready',protein:'ready',water:'ready'}},'7',today);
  assert.deepEqual([weekly.bounds.start,weekly.bounds.end,weekly.bounds.days],[day(-7),day(-1),7]);
  for(const [key,value,count] of [['protein',130,2],['water',250,1],['energy',1800,2]]){
    assert.equal(weekly.metrics[key].value,home.metrics[key].value);
    assert.deepEqual([weekly.metrics[key].value,weekly.metrics[key].count],[value,count]);
  }
  assert.deepEqual(initial,state.data);
});

test('Nutrition keeps the plan on today even with stale historical period filters',()=>{
  setup();
  Object.assign(state.ui,{dashboardMode:'period',dashboardPeriod:'30',dashboardDate:day(-7),nutritionPlanPeriod:'30'});
  const initial=structuredClone(state.data),html=renderProductNutrition();
  assert.doesNotMatch(html,obsolete);
  assert.ok(html.includes(fmt(today)+' · hoje parcial'));
  assert.match(planMetric(html,'protein_g'),/>45 g<\/b><span>Valor registrado no dia/);
  assert.match(planMetric(html,'calories_kcal'),/>850 kcal<\/b>/);
  assert.match(planMetric(html,'water_ml'),/Sem registro hoje/);
  assert.doesNotMatch(html,/médias por dia observado|Médias por período/);
  assert.deepEqual(initial,state.data);
});

test('Personal references keep their precision, date and scope, independently of archival plans',()=>{
  setup();
  const html=renderProductNutrition();
  assert.match(html,/data-nutrition-verdict>Faltam cerca de 121 g de proteína/);
  assert.match(archivedDay(html),/Meta vigente: 165,5 g/);
  assert.doesNotMatch(html,/Sem meta neste dia|Vigência (atual |das metas )?não confirmada/i);
  state.ui.nutritionDate=day(-1);
  assert.doesNotMatch(archivedDay(renderProductNutrition()),/Meta vigente|Sem meta neste dia/);
});

test('Unavailable sources do not show cached means or independent empty panels',()=>{
  setup();
  Object.assign(state.domainStatus,{nutrition:'error',sourceMetrics:'error',nutritionPlans:'error'});
  const html=renderProductNutrition();
  assert.doesNotMatch(html,obsolete);
  assert.doesNotMatch(html,/130 g|1\.800 kcal/);
  assert.doesNotMatch(html,/Fonte indisponível|data-nutrition-plan|Diário indisponível nesta atualização/);
});

test('Daily plan views use words for coverage, including absent values',()=>{
  setup();
  for(const date of [today,day(-1),day(-3)]){
    const plan=nutritionPlanComparison(state.data,state.domainStatus,{dashboardMode:'day',dashboardDate:date},today);
    const html=renderNutritionPlanComparison(plan);
    assert.doesNotMatch(html,/[01]\/1 dias com registro/);
    if(date===today)assert.match(html,/Sem registro hoje/);
    else if(date===day(-3))assert.match(html,/Sem registro neste dia/);
  }
});

test('The weekly plan model respects diary precedence, explicit source filters and date gates',()=>{
  setup();
  // This period comparison remains testable independently of the daily screen.
  const weeklyPlan=()=>{
    const week=diaryReadings(state.data,state.domainStatus,'7',today);
    const model=nutritionPlanComparison(state.data,state.domainStatus,{...state.ui,dashboardMode:'period',dashboardPeriod:'7'},today,week.metrics);
    return renderNutritionPlanComparison(model);
  };
  const html=weeklyPlan();
  assert.match(planMetric(html,'protein_g'),/>130 g<\/b>/);
  assert.match(planMetric(html,'water_ml'),/>250 mL<\/b>/);
  assert.match(html,/Energia e proteína no diário consolidado/);
  state.ui.nutritionPlanFoodSource='Synthetic food origin';
  assert.match(planMetric(weeklyPlan(),'protein_g'),/>115 g<\/b>/);
  assert.match(planMetric(renderProductNutrition(),'protein_g'),/>45 g<\/b>/);
  state.ui.nutritionPlanFoodSource='missing';
  assert.doesNotMatch(planMetric(weeklyPlan(),'protein_g'),/>130 g<\/b>/);
  assert.doesNotMatch(planMetric(renderProductNutrition(),'protein_g'),/>45 g<\/b>/);
  state.ui.nutritionPlanFoodSource='';
  const row=state.data.nutritionPlans[0];
  row.document_date=row.nutrition_plan.documented_on=row.nutrition_plan.received_on=today;
  const blocked=weeklyPlan();
  assert.match(blocked,/data-plan-state="retrospective_required"/);
  assert.doesNotMatch(planMetric(blocked,'protein_g'),/>130 g<\/b>/);
  assert.match(renderProductNutrition(),/data-plan-state="ready"/);
});
