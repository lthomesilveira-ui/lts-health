import assert from 'node:assert/strict';
import test from 'node:test';
import {reviewMfpDiary} from './src/mfp-diary-review.js';
import {localDay,shift,readings,diaryReadings} from './src/week-model.js';
import {withMeals} from './src/native-meal-model.js';

// Synthetic responses only. Simulate both load orders using the same paged
// reads as the signed-in routes, without a remote client or a user account.
const today=localDay(),date=shift(today,-1);
const bridge='Apple Saúde · MyFitnessPal',unknown='Apple Saúde · Origem não informada pelo Saúde';
const direct={source_record_id:'mfp:'+date,source:'MyFitnessPal export',source_file:'MyFitnessPal · diário autenticado',
  confidence:'high',known_partial:false,nutrition_date:date,water_ml:'1750',
  calories_kcal:1000,protein_g:60,carbs_g:105,fat_g:30,fiber_g:8};
const apple={source_record_id:'health_auto_export:nutrition:'+date,source:bridge+' (Health Auto Export)',
  confidence:'authenticated_auto_export',nutrition_date:date,calories_kcal:550,protein_g:35,carbs_g:60,fat_g:15,fiber_g:5};
const macros=[['dietary_energy_kcal','kcal',550],['dietary_protein_g','g',35],['dietary_carbs_g','g',60],
  ['dietary_fat_g','g',15],['dietary_fiber_g','g',5]].map(([metric_type,unit,value])=>({
    metric_type,unit,value,metric_date:date,source_name:bridge,source_family:'health_auto_export',
    confidence:apple.confidence,canonical_status:'canonical',source_record_id:'health_auto_export:'+metric_type
  }));
const water={metric_type:'dietary_water_ml',metric_date:date,source_name:'MyFitnessPal',source_family:'myfitnesspal',
  canonical_status:'canonical',confidence:'account_authenticated_export',source_record_id:'mfp-water:'+date,
  known_partial:true,value:300,unit:'mL'};
const sleep={...macros[0],metric_type:'sleep_duration_h',unit:'h',value:7};

test('O fechamento do diário substitui só os macros dos três espelhos conhecidos, sem mudar os originais',()=>{
  const candidate=macros.map(row=>({...row,source_name:'MyFitnessPal via Apple Health',source_family:'myfitnesspal',
    source_record_id:'apple_mfp:'+date+':'+row.metric_type,canonical_status:'candidate'}));
  const rows=[direct,apple,{...apple,source:unknown+' (Health Auto Export)'}];
  const metrics=[...macros,...candidate,...macros.map(row=>({...row,source_name:unknown})),sleep,water];
  const before=structuredClone({rows,metrics});
  const review=reviewMfpDiary(rows,today);
  assert.deepEqual(review.nutrition,[{...direct,water_ml:null}]);
  const selected=review.metrics(metrics);
  assert.equal(selected.length,2);
  assert.deepEqual(selected[0],sleep);
  assert.equal(selected[1].value,1750);
  assert.equal(selected[1].known_partial,false);
  assert.equal(selected[1].reviewed_from,direct.source_record_id);
  assert.deepEqual({rows,metrics},before);
});

test('Nenhum fechamento é inferido por data, volume, nome aproximado ou histórico legado',()=>{
  for(const changed of [
    {source_file:'arquivo.zip'},{source:'Outro'},{source_record_id:'mfp:outro'},{confidence:'candidate'},
    {known_partial:null},{known_partial:'false'},{protein_g:null},{calories_kcal:-1}
  ]){
    const metrics=[...macros,water];
    const review=reviewMfpDiary([{...direct,...changed},apple],today);
    assert.deepEqual(review.metrics(metrics),metrics);
  }
  const review=reviewMfpDiary([direct],today);
  const kept=[
    {...macros[0],metric_date:today},{...macros[0],source_name:'Outro app'},
    {...macros[0],canonical_status:'held'},{...macros[0],confidence:'candidate'},
    {...macros[0],source_family:'manual'},{...macros[0],source_record_id:'test'},
    {...water,confidence:'user_confirmed'},{...water,source_record_id:'mfp-water:outra-data'},
    {...water,unit:'L'},{...water,canonical_status:'held'}
  ];
  assert.deepEqual(review.metrics(kept),kept);
  assert.deepEqual(review.metrics([]),[]);
  assert.equal(review.nutrition[0].water_ml,null);
  for(const water_ml of [null,0,-1,0.1,'',true,100001]){
    assert.deepEqual(reviewMfpDiary([{...direct,water_ml}],today).metrics([water]),[water]);
  }
  assert.deepEqual(reviewMfpDiary([{...direct,fiber_g:null}],today).metrics(macros),[macros.at(-1)]);
});

test('Um dia parcial cede ao Saúde quando sincronizado e continua parcial se não chegou uma leitura',()=>{
  const partial={...direct,known_partial:true,water_ml:null};
  const source=[...macros,water];
  for(const now of [date,today]){
    const result=reviewMfpDiary([apple,partial],now);
    assert.deepEqual(result.nutrition,[apple]);
    assert.deepEqual(result.metrics(source),source);
    assert.deepEqual(reviewMfpDiary([partial],now).nutrition,[partial]);
    assert.deepEqual(reviewMfpDiary([partial,{...apple,confidence:'low'}],now).nutrition[0],partial);
  }
  assert.deepEqual(reviewMfpDiary([direct,apple],date).metrics(source),source);
  const status={nutrition:'ready',sourceMetrics:'ready'};
  const week=diaryReadings({nutrition:[partial],sourceMetrics:[]},status,'7',today);
  assert.equal(week.metrics.energy.count,0);
  assert.equal(week.metrics.energy.points.at(-1).partial,true);
});

const tables={health_daily_nutrition:[apple,direct],health_source_daily_metrics:[...macros,water,sleep]};
let late;
const client={from(table){
  const filters={};
  const q={
    select(){return q;},gte(){return q;},lte(){return q;},order(){return q;},range(){return q;},
    eq(key,value){filters[key]=[value];return q;},in(key,values){filters[key]=values;return q;},
    abortSignal(){return q;},
    async then(resolve){
      if(table===late)await new Promise(r=>setTimeout(r,5));
      resolve({data:(tables[table]||[]).filter(row=>Object.entries(filters).every(([k,v])=>v.includes(row[k])))});
    }
  };
  return q;
}};
globalThis.location={search:''};
globalThis.window={supabase:{createClient:()=>client}};

test('Hoje, Nutrição e Relatórios leem um único valor por dia nas duas ordens de resposta',async()=>{
  const {loadWeek,clearWeek}=await import('./src/week-data.js');
  const {ensureRouteData,buildStructuredBackup}=await import('./src/data-layer.js');
  const {calendarReport}=await import('./src/calendar-report-model.js');
  const {state}=await import('./src/core.js');
  state.session={user:{id:'synthetic'}};
  for(late of ['health_daily_nutrition','health_source_daily_metrics']){
    state.data={};state.domainStatus={};
    await Promise.all([loadWeek(null,'7',{refresh:true}),ensureRouteData('nutricao')]);
    const {data,domainStatus}=state;
    const week=readings(state.week,'7',today);
    const nutrition=diaryReadings(data,domainStatus,'7',today);
    const report=calendarReport(data,domainStatus,{},today);
    for(const [key,expected] of [['energy',1000],['protein',60],['water',1750]]){
      for(const m of [week.metrics[key],nutrition.metrics[key],report.metricsByKey[key]]){
        assert.equal(m.value,expected,key);
      }
      assert.equal(week.metrics[key].count,1);
    }
    assert.deepEqual(data.weekNutrition,[{...direct,water_ml:null}]);
    assert.equal(data.sourceMetrics.length,2);
    assert.equal(state.week.data.water.length,1);
    assert.equal(state.week.data.nutrition.length,1);
    assert.equal(data.nutrition.length,1);
    clearWeek();
  }
  const backup=await buildStructuredBackup();
  assert.deepEqual(backup.data.nutrition,[apple,direct]);
  assert.deepEqual(backup.data.sourceMetrics,[...macros,water,sleep]);
});

test('Manter a escolha explícita de água e a troca de refeições quando há diário nativo',()=>{
  const review=reviewMfpDiary([direct,apple],today);
  const data={
    nutrition:review.nutrition,sourceMetrics:review.metrics([...macros,water]),
    waterEntries:[{kind:'drink',entry_date:date,entry_id:'a',volume_ml:450}],
    mealEntries:[{kind:'meal',entry_date:date,entry_id:'b',meal_slot:'lunch',
      items:[{food:'Prato teste',kcal:200,protein:11,carbs:22,fat:7,grams:220}]}],
    meals:[['Almoço',600,40],['Jantar',400,20]].map(([meal_name,calories_kcal,protein_g])=>({
      meal_date:date,source:direct.source,record_status:'imported',meal_name,calories_kcal,protein_g
    }))
  };
  const status={nutrition:'ready',sourceMetrics:'ready',mealEntries:'ready',meals:'ready',waterEntries:'ready'};
  const metrics=()=>diaryReadings(withMeals(data),status,'7',today).metrics;
  assert.equal(metrics().energy.value,600);
  assert.equal(metrics().protein.value,31);
  assert.equal(metrics().water.points.at(-1).needsReview,true);
  data.waterEntries.push({kind:'use_imported',entry_id:'c',entry_date:date});
  assert.equal(metrics().water.value,1750);
  data.waterEntries[1].kind='use_manual';
  assert.equal(metrics().water.value,450);
});
