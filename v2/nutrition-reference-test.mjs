// Synthetic records, no account, storage or requests.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {syntheticData,syntheticStatus,foodRow} from '../preview/compact-evidence/tests/documented-nutrition-plan-fixture.mjs';

globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {dailyReferences}=await import('./src/personal-goals.js');
const {localDay,shift}=await import('./src/week-model.js');
const {nutritionAdvice}=await import('./src/nutrition-verdict.js');
const {renderProductNutrition}=await import('./src/nutrition-product.js');
const {renderWeek}=await import('./src/week-view.js');
const {waterStatus,waterPace}=await import('./src/quick-water.js');

const today=localDay(),day=offset=>shift(today,offset);
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
const goal={effective_from:day(-10),protein_g:125,calories_kcal:2100,water_ml:1900};

function setup(goals=[]){
  const data={...syntheticData(),goals,waterEntries:[],mealEntries:[],
    nutrition:Array.from({length:15},(_,i)=>foodRow(day(-i),{protein_g:i>7?171:100,water_ml:null}))};
  data.nutritionPlans[0].nutrition_plan.daily_targets.protein_g.value=138.5;
  const status={...syntheticStatus(),mealEntries:'ready',waterEntries:'ready'};
  const {sourceMetrics,...rest}=status;
  const owner='test';
  state.session={user:{id:owner}};
  state.week={owner,data:{...data,energy:[],protein:[],water:[]},
    status:{...rest,energy:'ready',protein:'ready',water:'ready'}};
  state.ui={nutritionPeriod:'7'};
  state.data=data;
  state.domainStatus=status;
  return {data,status};
}

function compare(data,status){
  const todayRef=dailyReferences(state.week,today);
  const progress=nutritionAdvice(data,status,today),direct=nutritionAdvice(state.week.data,state.week.status,today);
  assert.deepEqual(direct,progress);
  for(const item of [progress.today.protein,progress.week.protein]){
    assert.equal(item.target,todayRef.targets?.protein_g??null);
    assert.equal(item.origin,todayRef.sources?.protein_g?.origin);
  }
  return progress.week.protein;
}

test('A prior intake and an unconfirmed historical protocol never become the plan',()=>{
  const {data,status}=setup([{...goal,notes:JSON.stringify({type:'historical_protocol',
    current_validity:'unconfirmed',documented_on:goal.effective_from})}]);
  // Imported precision must not make the verdict and the card differ by a gram.
  data.nutrition[0].protein_g=100.0456;
  const before=structuredClone(data),protein=compare(data,status);
  assert.equal(protein.target,138.5);
  assert.equal(protein.previous,171);
  assert.equal(protein.delta,-38.5);
  assert.equal(protein.preview,true);
  const home=renderWeek(),nutrition=renderProductNutrition();
  assert.ok(home.indexOf('data-today-verdict')<home.indexOf('data-reference-origin'));
  assert.match(home,/name="protein_g" value="138,5"/);
  assert.match(text(home),/Faltam cerca de 39 g de proteína/);
  assert.match(text(home),/100 de 139 g/);
  assert.doesNotMatch(text(home),/Faltam ~39 g/);
  assert.match(text(home),/Semana anterior · 171 g por dia/);
  assert.match(text(nutrition),/Referência 139 g/);
  assert.ok(home.includes(protein.origin)&&nutrition.includes(protein.origin));
  assert.deepEqual(data,before);
});

test('A personal goal takes precedence, even if water still comes from the plan',()=>{
  for(const water_ml of [1900,null]){
    const {data,status}=setup([{...goal,water_ml}]);
    const protein=compare(data,status);
    assert.equal(protein.target,125);
    assert.equal(protein.delta,-25);
    assert.equal(protein.preview,false);
    assert.match(protein.origin,/Meta pessoal desde/);
    assert.match(text(renderWeek()),/Faltam 25 g de proteína.*100 de 125 g/);
    const week=nutritionAdvice(data,status,today).week;
    assert.equal(week.water.target,water_ml??2400);
    assert.equal(week.water.preview,water_ml===null);
  }
});

test('Missing personal field uses the same eligible plan on all screens',()=>{
  const {data,status}=setup([{...goal,protein_g:null}]);
  const protein=compare(data,status);
  assert.equal(protein.target,138.5);
  assert.equal(protein.delta,-38.5);
  assert.equal(protein.preview,true);
  assert.match(text(renderProductNutrition()),/Referência 139 g/);
});

test('A later change never produces retroactive adherence or a second current denominator',()=>{
  const {data,status}=setup([goal,{...goal,effective_from:today,protein_g:135}]);
  const protein=compare(data,status);
  assert.equal(protein.target,135);
  assert.equal(protein.delta,null);
  assert.match(text(renderWeek()),/Faltam 35 g de proteína.*100 de 135 g/);
  const panel=renderProductNutrition().split('data-week-intake="protein"')[1].split('</li>')[0];
  assert.match(text(panel),/Meta atual 135 g/);
  assert.match(panel,/<details [^>]*>[^]*Referência média 125 g/);
});

test('A missing source cannot promote cached or future numbers',()=>{
  const {data,status}=setup([{...goal,effective_from:day(1)}]);
  status.goals=state.week.status.goals='error';
  assert.equal(compare(data,status).target,null);
  status.goals=state.week.status.goals='ready';
  status.nutritionPlans=state.week.status.nutritionPlans='error';
  assert.equal(compare(data,status).target,null);
  status.nutritionPlans=state.week.status.nutritionPlans='ready';
  data.nutritionPlans[0].nutrition_plan.received_on=today;
  const protein=compare(data,status);
  assert.equal(protein.target,138.5);
  assert.equal(protein.delta,null);
});

test('Water status stays factual at any time, including before the first checkpoint',()=>{
  const water={today:{},status:'ready'};
  assert.equal(waterStatus(water),'Sem registro');
  water.today.value=600;
  assert.equal(waterPace(1800,600,9).phase,'early');
  assert.equal(waterPace(1800,600,13).phase,'on');
  assert.equal(waterPace(1800,600,20).phase,'behind');
  assert.equal(waterStatus(water),'600 mL');
  assert.equal(waterStatus({...water,incomplete:true}),'Total parcial');
  assert.equal(waterStatus({...water,today:{ambiguous:true}}),'Conciliar');
  assert.equal(waterStatus({...water,today:{value:0}}),'Sem registro');
});
