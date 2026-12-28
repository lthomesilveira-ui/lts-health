// Synthetic fixtures only. None of these cases opens the app or a real diary.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mealDays,mealFields,withMeals} from './src/native-meal-model.js';
import {readings,diaryReadings,localDay,shift} from './src/week-model.js';

const today=localDay(),date=shift(today,-1),source='MyFitnessPal export';
const status=Object.fromEntries(['energy','protein','meals','nutrition','mealEntries','waterEntries','sourceMetrics','metrics',
  'workouts','sets','exercises','labs','treatments','body','polarSessions','nutritionPlans'].map(k=>[k,'ready']));
const entry=(id,slot='lunch')=>({entry_id:id,entry_date:date,created_at:date+'T11:00:00Z',kind:'meal',
  meal_slot:slot,shortcut_name:'Meu almoço',items:[{food:'Teste',grams:100,kcal:400,protein:40,carbs:30,fat:10,fiber:3}]});
const choice=kind=>({entry_id:'choice',entry_date:date,created_at:date+'T13:00:00Z',kind});
const undo={...choice('undo'),entry_id:'undo',reverses:'meal'};
const sample=()=>({
  mealEntries:[entry('meal')],nutrition:[{nutrition_date:date,source_record_id:'day',source,calories_kcal:1000,protein_g:61}],
  meals:[['Café da manhã',250,12],['Almoço',500,32.5],['Lanches',50,3.1],['Jantar',200,13.4]]
    .map(([meal_name,calories_kcal,protein_g],i)=>({source,meal_name,meal_date:date,source_record_id:'seg'+i,
      record_status:'imported',calories_kcal,protein_g})),sourceMetrics:[]
});
const point=(data,key='energy',states=status)=>readings({data,status:states},'7',today).metrics[key].points.at(-1);

test('Almoço é substituído pelo LTS e os demais horários entram uma única vez em todas as telas',async()=>{
  const data=sample(),before=structuredClone(data);
  const day=mealDays(data.mealEntries).get(date);
  assert.equal(day.meals[0].slot,'lunch');assert.equal(day.meals[0].shortcut,'Meu almoço');
  const projected=withMeals(data);
  assert.equal(projected.nutrition[0].calories_kcal,900);
  assert.equal(projected.nutrition[0].protein_g,68.5);
  assert.equal(projected.nutrition[0].fiber_g,undefined);
  assert.equal(projected.meals[0].meal_name,'Teste');
  const week=diaryReadings(projected,status,'7',today);
  const {calendarReport}=await import('./src/calendar-report-model.js');
  const report=calendarReport(projected,status,{},today);
  for(const [key,value,part] of [['energy',900,500],['protein',68.5,28.5]]){
    const p=point(data,key);
    assert.equal(p.value,value);assert.equal(p.mealImportedTotal,part);
    assert.equal(p.mealMerged,true);assert.equal(p.mealPending,false);assert.equal(p.partial,false);
    assert.deepEqual(p.mealSlots,['Café da manhã','Jantar','Lanches']);
    assert.equal(week.metrics[key].value,value);
    assert.equal(report.metricsByKey[key].value,value);
  }
  assert.deepEqual(data,before);
  data.meals.push({...data.meals[0]});
  assert.equal(point(data).value,900);
  data.mealEntries.push(entry('second'));
  assert.equal(point(data).value,1300);
  data.mealEntries.push(entry('third','snack'));
  assert.equal(point(data).value,1650);
  data.nutrition[0].known_partial=true;
  assert.equal(point(data).partial,true);
});

test('Sem segmento comum também se preservam horários distintos, e as escolhas explícitas continuam soberanas',()=>{
  const data=sample();
  data.meals.splice(1,1);Object.assign(data.nutrition[0],{calories_kcal:500,protein_g:28.5});
  assert.equal(point(data).value,900);
  data.mealEntries.push(choice('use_native'));
  assert.equal(point(data).value,400);
  data.mealEntries[1]=choice('use_imported');
  assert.equal(point(data).value,500);
  assert.equal(withMeals(data),data);
  assert.equal(point(data).mealMerged,undefined);
});

test('Sem comprovação do dia inteiro, nenhuma métrica se soma e o dia fica fora das médias',()=>{
  for(const change of [
    data=>{data.meals=[];},
    data=>{data.mealEntries[0].meal_slot=null;},
    data=>{data.meals[0].record_status='quarantined';},
    data=>{data.meals[0].meal_name='Outros';},
    data=>{data.meals[0].meal_name='Jantar';},
    data=>{data.meals[0].protein_g=null;},
    data=>{data.meals[0].calories_kcal-=1;},
    data=>{data.nutrition[0].protein_g+=0.1;},
    data=>{data.nutrition[0].source='Outro';},
    data=>{data.nutrition.push({...data.nutrition[0],source_record_id:'other'});},
    data=>{data.protein=[{metric_date:date,value:57,unit:'g',source_name:source,canonical_status:'canonical',metric_type:'dietary_protein_g'}];}
  ]){
    const data=sample();change(data);
    for(const key of ['energy','protein']){
      const p=point(data,key);
      assert.equal(p.value,key==='energy'?400:40);
      assert.equal(p.mealPending,true);assert.equal(p.partial,true);assert.equal(p.mealMerged,undefined);
      assert.equal(readings({data,status},'7',today).metrics[key].count,0);
    }
  }
  assert.equal(point(sample(),'energy',{...status,meals:'error'}).mealPending,true);
});

test('Desfazer só alcança o lançamento do mesmo dia, sem importar a ordem dos eventos',()=>{
  for(const field of ['meal_slot','shortcut_name','reverses'])assert.ok(mealFields.split(',').includes(field));
  for(const rows of [[entry('meal'),undo],[undo,entry('meal'),undo]]){
    const data=sample();data.mealEntries=rows;
    assert.equal(mealDays(rows).size,0);
    assert.equal(point(data).value,1000);assert.equal(withMeals(data),data);
  }
  const rows=[entry('meal'),entry('other','dinner'),{...undo,entry_date:today}];
  assert.equal(mealDays(rows).get(date).totals.kcal,800);
  rows.push(undo);
  assert.equal(mealDays(rows).get(date).meals[0].id,'other');
});

const calls=[];
let diary=[],fail=false;
const client={from(table){
  const call={table};calls.push(call);
  const q={
    select(s){call.fields=s;return q;},gte(k,v){call.start=[k,v];return q;},lte(k,v){call.end=[k,v];return q;},eq(){return q;},order(){return q;},range(){return q;},
    in(key,values){call[key]=values;return q;},
    async abortSignal(){
      if(table==='health_meal_diary')return {data:diary};
      if(table==='health_nutrition_meals')return fail?{error:{code:'synthetic_failure'}}:{data:sample().meals};
      if(table==='health_daily_nutrition')return {data:sample().nutrition};
      return {data:[]};
    }
  };return q;
}};
globalThis.location={search:''};globalThis.window={supabase:{createClient:()=>client}};

test('A semana lê refeições importadas na janela mesmo sem nativas, e falha mantém o diário disponível',async()=>{
  const {loadWeek,clearWeek}=await import('./src/week-data.js');
  const {state}=await import('./src/core.js');
  const load=()=>loadWeek(null,'7',{owner:'synthetic',refresh:true});
  const segments=()=>calls.filter(call=>call.table==='health_nutrition_meals');
  await load();assert.equal(segments().length,1);
  assert.deepEqual(segments()[0].start,['meal_date',shift(today,-28)]);
  assert.deepEqual(segments()[0].end,['meal_date',today]);
  assert.deepEqual(state.week.data.meals,sample().meals);
  diary=[entry('meal'),undo];await load();assert.equal(segments().length,2);
  diary=[entry('meal')];await load();
  assert.equal(segments().length,3);
  assert.equal(point(state.week.data).value,900);
  fail=true;await load();
  assert.equal(state.week.status.mealEntries,'ready');assert.equal(state.week.status.meals,'error');
  assert.equal(point(state.week.data,'energy',state.week.status).value,400);
  clearWeek();
});

test('Relatório frio consulta só datas coincidentes, sem carregar ou sobrescrever o arquivo',async()=>{
  const {ensureRouteData,renderWithDiaries}=await import('./src/diary-history.js');
  const {state}=await import('./src/core.js');
  state.session={user:{id:'synthetic'}};state.route='analise';
  state.domainStatus={...status,regimens:'ready',waterReferences:'ready',goals:'ready'};
  delete state.domainStatus.meals;
  const {meals,...data}=sample();
  data.mealEntries.push({...entry('old'),entry_date:shift(date,-5)});
  state.data=data;
  calls.length=0;fail=false;
  await ensureRouteData('analise');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].meal_date,[date]);
  assert.deepEqual(calls[0].source,['MyFitnessPal','MyFitnessPal export']);
  assert.doesNotMatch(calls[0].fields,/user_id|source_payload|notes|\*/);
  assert.equal(renderWithDiaries(()=>diaryReadings(state.data,state.domainStatus,'7',today).metrics.energy.points.at(-1).value),900);
  assert.equal(state.data.meals,undefined);
  assert.equal(state.domainStatus.meals,undefined);
  fail=true;await ensureRouteData('analise');
  assert.equal(renderWithDiaries(()=>diaryReadings(state.data,state.domainStatus,'7',today).metrics.energy.points.at(-1).value),400);
  calls.length=0;data.mealEntries=[...data.mealEntries,undo];
  await ensureRouteData('analise');assert.equal(calls.length,0);
});
