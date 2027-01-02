// Synthetic records, no account, storage or requests.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {syntheticData,syntheticStatus,foodRow} from '../preview/compact-evidence/tests/documented-nutrition-plan-fixture.mjs';

globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {dailyReferences}=await import('./src/personal-goals.js');
const {localDay,shift,readings,diaryReadings}=await import('./src/week-model.js');
const {nutritionAdvice,renderNutritionVerdict}=await import('./src/nutrition-verdict.js');
const {documentedNutritionPlanForDate}=await import('./src/documented-nutrition-plan.js');
const {renderProductNutrition}=await import('./src/nutrition-product.js');
const {renderWeek}=await import('./src/week-view.js');
const {waterStatus,waterPace}=await import('./src/quick-water.js');

const today=localDay(),day=offset=>shift(today,offset);
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
const goal={effective_from:day(-10),protein_g:125,calories_kcal:2100,water_ml:1900};

// Test the legacy comparison component directly. The operational diary
// must not include a second copy of the trends panel.
function comparison(data,status){
  const plan=documentedNutritionPlanForDate(data.nutritionPlans,today,status.nutritionPlans);
  return renderNutritionVerdict(diaryReadings(data,status,'7',today),data.goals,status,plan);
}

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
  assert.match(text(comparison(data,status)),/Referência 139 g/);
  assert.match(text(nutrition),/Faltam cerca de 39 g de proteína/);
  assert.match(text(nutrition),/Proteína Referência diária: 138,5 g/);
  assert.doesNotMatch(nutrition,/data-week-intake/);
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
  assert.match(text(comparison(data,status)),/Referência 139 g/);
  assert.match(text(renderProductNutrition()),/Faltam cerca de 39 g de proteína.*Proteína Referência diária: 138,5 g/);
});

test('A later change never produces retroactive adherence or a second current denominator',()=>{
  const {data,status}=setup([goal,{...goal,effective_from:today,protein_g:135}]);
  const protein=compare(data,status);
  assert.equal(protein.target,135);
  assert.equal(protein.delta,null);
  assert.match(text(renderWeek()),/Faltam 35 g de proteína.*100 de 135 g/);
  const diary=renderProductNutrition();
  assert.doesNotMatch(diary,/data-week-intake/);
  assert.match(text(diary),/Faltam 35 g de proteína.*Proteína · Meta vigente: 135 g/);
  const panel=comparison(data,status).split('data-week-intake="protein"')[1].split('</li>')[0];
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

test('Hoje uses only the same-day Polar total and never credits activity to the food goal',()=>{
  setup([{...goal,calories_kcal:2815}]);
  const {data,status}=state.week;
  data.nutrition.find(r=>r.nutrition_date===today).calories_kcal=2060;
  const row={source_family:'polar_flow',source_name:'Polar Flow · total diário informado',metric_date:today,
    canonical_status:'candidate',source_record_id:'day',metric_type:'total_energy_kcal',unit:'kcal',value:2420};
  const get=()=>text(renderWeek().split('data-week-id="today-energy">')[1].split('</button>')[0]);
  Object.assign(status,{active:'ready',total:'ready'});
  data.active=[{...row,metric_type:'active_energy_kcal',value:730}];
  data.total=[row];
  const before=structuredClone(data);
  assert.match(get(),/Comeu 2\.060 kcal Meta 2\.815 kcal Gastou ~2\.420 kcal Saldo −360 kcal Faltam 755 kcal/);
  assert.deepEqual(data,before);
  data.total=[{...row,known_partial:true,flow_sync:today+'T17:26:00-03:00'}];
  assert.match(get(),/Polar · parcial até 17:26 .*Gastou ~2\.420 kcal Saldo −360 kcal/);
  const next=readings(state.week,'7',day(1)).metrics.total;
  assert.equal(next.count,0,'an unfinalized day must not enter closed averages');
  assert.equal(next.lastClosed,undefined);
  data.total=[{...row,known_partial:true,flow_sync:day(-1)+'T17:26:00-03:00'}];
  assert.doesNotMatch(get(),/17:26/);
  data.total=[{...row,known_partial:false}];
  assert.equal(readings(state.week,'7',day(1)).metrics.total.count,1);
  data.total=[{...row,value:1900}];
  assert.match(get(),/Saldo \+160 kcal Faltam 755 kcal/);
  data.total=[{...row,value:2060}];
  assert.match(get(),/Saldo 0 kcal Faltam 755 kcal/);
  for(const missing of [[],[row,{...row,value:2200,source_record_id:'duplicate'}],[{...row,metric_date:day(-1)}],
    [{...row,source_family:'health_auto_export',source_name:'Outro'}],data.active,[{...row,value:0}]]){
    data.total=missing;
    assert.match(get(),/Comeu 2\.060 kcal Meta 2\.815 kcal .*Polar.*Saldo pendente · Como sincronizar .*Faltam 755 kcal/);
  }
  data.total=[row];status.total='error';
  assert.match(get(),/Falha ao ler o Polar.*Saldo pendente/);
  status.total='ready';data.nutrition=[];
  assert.match(get(),/Comeu — Meta 2\.815 kcal Gastou ~2\.420 kcal Saldo Pendente/);
});

const {closingIdea,closingView,ageOf,ageLabel,dailyTasks}=await import('./src/daily-review.js');
test('A closing idea uses the available energy once, without changing diary, plan or goal',()=>{
  const point=value=>({status:'ready',today:{date:today,value}});
  const week={today,metrics:{energy:point(1875),protein:point(170)}};
  const refs={targets:{calories_kcal:2815,protein_g:196.5}};
  const original=structuredClone({week,refs});
  const plan=closingIdea(week,refs);
  assert.deepEqual(plan.dish.map(r=>r.grams),[150,100,60]);
  assert.equal(Math.round(plan.totals.kcal),363);
  assert.equal(Math.round(plan.remaining),577);
  assert.equal(Math.round(plan.totals.protein),28);
  const html=closingView(week,refs);
  assert.match(html,/Sugestão para fechar o dia/);
  assert.doesNotMatch(html,/button|data-entry|data-submit/);
  assert.deepEqual({week,refs},original);
  for(const changed of [{status:'error'},{incomplete:true},{today:{value:null,date:today}},
    {today:{value:200,date:today}},{today:{value:170,date:day(-1)}},
    {today:{value:170,date:today,mealPending:true}},{today:{value:170,date:today,ambiguous:true}}]){
    week.metrics.protein={...point(170),...changed};
    assert.equal(closingIdea(week,refs),null);
  }
  week.metrics.protein=point(170);
  week.metrics.energy=point(2800);
  assert.equal(closingIdea(week,refs),null);
  assert.equal(closingIdea(week,{targets:{}}),null);
});

test('One review list anchors ages to the displayed day and distinguishes failed readings',()=>{
  assert.equal(ageOf('2026-09-24','2026-12-29'),96);
  assert.equal(ageOf('2027-01-01','2026-12-29'),null);
  assert.equal(ageLabel(1),'ontem');
  setup([]);
  const s=state.week,refs=dailyReferences(s,today);
  s.status.lastLab=s.status.body='ready';
  s.data.lastLab=[{collection_date:day(-96)}];
  const week={today,metrics:{sleep:{status:'ready',count:1}}};
  const read=()=>dailyTasks(s,week,refs,[{measured_at:day(-18)}]).note;
  const note=read();
  for(const phrase of ['Peso · há 18 dias','Exames · há 96 dias','Sono · 1 noite','Escolher objetivo','Revisar referências'])
    assert.ok(note.includes(phrase),phrase);
  s.status.lastLab=s.status.body=week.metrics.sleep.status='error';
  assert.doesNotMatch(read(),/data-task="(body|lab|sleep)"/);
});
