import test from 'node:test';
import assert from 'node:assert/strict';
import {mealBlocks,mealSlot} from './src/meal-blocks-model.js';
import {readings,diaryReadings,shift} from './src/week-model.js';
import {withMeals} from './src/native-meal-model.js';

// Synthetic diary: the meal archive is separate from the native event log.
const date='2025-02-03',yesterday=shift(date,-1),source='MyFitnessPal export';
const statuses={mealEntries:'ready',meals:'ready',energy:'ready',protein:'ready',sourceMetrics:'ready',nutrition:'ready'};
const item=(food,kcal=100)=>({food,kcal,protein:7.2,carbs:12.5,fat:2,fiber:1,grams:80});
const native=(id,slot,...items)=>({
  kind:'meal',entry_id:id,entry_date:date,meal_slot:slot,created_at:date+'T10:00:00Z',
  items:items.length?items:[item(id)]
});
const event=(kind,extra={})=>({kind,entry_id:kind,entry_date:date,created_at:date+'T16:00:00Z',...extra});
const imported=(id,meal_name,kcal)=>({
  meal_name,meal_date:date,source_record_id:id,source,record_status:'imported',
  calories_kcal:kcal,protein_g:10,carbs_g:20,fat_g:5,fiber_g:3
});
const mfp=()=>({
  meals:[imported('l','Lunch',300),imported('b','Café da manhã',200),imported('s','Lanches',80)],
  nutrition:[{source_record_id:'total',source,nutrition_date:date,calories_kcal:580,protein_g:30}],
  mealEntries:[]
});
function compareRoutes(data){
  const before=structuredClone(data);
  const project=withMeals(data),status=statuses;
  const home=readings({data,status},'7',date);
  const nutrition=diaryReadings(project,status,'7',date);
  const blocks=(data,{metrics})=>mealBlocks({data,status},date,{energy:metrics.energy.today,protein:metrics.protein.today});
  const model=blocks(data,home);
  assert.deepEqual(blocks(project,nutrition),model);
  assert.deepEqual(mealBlocks({data:project,status},date),model);
  assert.deepEqual(data,before);
  return model;
}

test('Ordem das quatro refeições, sem fabricar zeros nem atribuir horário a um registro antigo',()=>{
  const model=compareRoutes({mealEntries:[]});
  assert.deepEqual(model.blocks.map(b=>b.label),['Café da manhã','Almoço','Jantar','Lanches']);
  assert.ok(model.blocks.every(b=>b.totals===null&&!b.rows.length));
  assert.equal(model.totals,null);
  assert.equal(model.partial,false);
  for(const [label,slot] of [['CAFÉ DA MANHÃ','breakfast'],['  Cafe  da manha ','breakfast'],['Almoco','lunch'],
    ['Breakfast','breakfast'],['dinner','dinner'],['SNACKS','snack'],['Lanche','snack'],['Lanches','snack'],
    ['Pós treino',null],['constructor',null],[null,null]])assert.equal(mealSlot(label),slot);
  const unknown=compareRoutes({mealEntries:[native('original',null),native('b','breakfast')]});
  assert.equal(unknown.blocks.length,5);
  assert.equal(unknown.blocks.at(-1).slot,null);
  assert.equal(unknown.blocks[0].rows.length,1);
  assert.equal(unknown.totals.kcal,200);
});

test('Soma todos os itens e lançamentos no mesmo bloco sem misturar outras refeições ou datas',()=>{
  const lunch=native('segundo','lunch',item('A',135.3),item('B',120.1));
  lunch.photo_used=true;
  const model=compareRoutes({mealEntries:[native('a','breakfast'),native('z','snack'),native('primeiro','lunch'),
    native('d','dinner'),lunch,{...lunch},{...native('ontem','dinner'),entry_date:yesterday}]});
  assert.deepEqual(model.blocks.map(b=>b.rows.length),[1,2,1,1]);
  assert.equal(model.blocks[1].rows.some(r=>r.photoUsed&&r.items.length===2),true);
  assert.deepEqual(model.blocks[1].totals,{kcal:355.4,protein:21.6,carbs:37.5,fat:6,fiber:3});
  assert.deepEqual(model.totals,{kcal:655.4,protein:43.2,carbs:75,fat:12,fiber:6});
  assert.equal(model.mismatch,false);
});

test('Desfazer é imutável e específico para lançamento e data, inclusive em páginas fora de ordem',()=>{
  const undo=event('undo',{reverses:'b'});
  const model=compareRoutes({mealEntries:[undo,native('a','lunch'),native('b','lunch'),undo,
    {...undo,entry_id:'x',entry_date:yesterday,reverses:'a'}]});
  assert.deepEqual(model.blocks[1].rows.map(x=>x.id),['a']);
  assert.equal(model.totals.kcal,100);
  const drafts=mealBlocks({status:statuses,data:{mealEntries:[
    {...native('x','lunch'),pending:true},{...native('y','snack'),confirmed:false},
    {...native('z','lunch'),draft:true},{...native('w','lunch'),voided:true}
  ]}},date);
  assert.equal(drafts.totals,null);
});

test('Só MFP conserva a categoria, o nome original e o subtotal, sem somar o total diário',()=>{
  const data=mfp();
  data.meals.push({...data.meals[0]}, {...data.meals[1],meal_date:yesterday},
    {...data.meals[2],record_status:'quarantined'},{...data.meals[0],source:'Outro'});
  const model=compareRoutes(data);
  assert.deepEqual(model.blocks.map(b=>b.totals?.kcal??null),[200,300,null,80]);
  assert.equal(model.blocks[1].rows[0].label,'Lunch');
  assert.equal(model.blocks[1].rows[0].imported,true);
  assert.deepEqual(model.totals,{kcal:580,protein:30,carbs:60,fat:15,fiber:9});
  assert.equal(model.pending,false);
  assert.equal(model.unallocated,false);
  assert.equal(model.mismatch,false);
  const custom=mfp();
  custom.meals[0].meal_name='Personalizado';
  assert.equal(compareRoutes(custom).blocks.at(-1).rows[0].label,'Personalizado');
});

test('Importado e sincronizado com leituras divergentes mantêm origens e totais separados',()=>{
  const data=mfp();
  const energy={metric_date:date,source_name:'Apple Saúde · MyFitnessPal',source_family:'health_auto_export',
    canonical_status:'canonical',metric_type:'dietary_energy_kcal',value:579.75,unit:'kcal'};
  data.energy=[energy];data.sourceMetrics=[energy];
  const model=compareRoutes(data);
  assert.equal(model.totals.kcal,580);
  assert.equal(model.aggregate.kcal,579.75);
  assert.equal(model.mismatch,true);
});

test('Almoço local substitui o almoço MFP inteiro, mantém outros horários e volta ao original após desfazer',()=>{
  const data=mfp();
  data.mealEntries=[native('a','lunch'),native('b','lunch')];
  const model=compareRoutes(data);
  assert.deepEqual(model.blocks.map(b=>b.totals?.kcal??null),[200,200,null,80]);
  assert.deepEqual(model.totals,{kcal:480,protein:34.4,carbs:65,fat:14,fiber:8});
  assert.equal(model.aggregate.kcal,480);
  assert.equal(model.pending,false);
  data.mealEntries.push(event('undo',{reverses:'a'}));
  assert.equal(compareRoutes(data).totals.kcal,380);
  data.mealEntries.push(event('undo',{entry_id:'undo-b',reverses:'b'}));
  assert.equal(compareRoutes(data).totals.kcal,580);
});

test('Registro e importação em conflito mantêm somente a fonte escolhida no cálculo',()=>{
  const data=mfp();
  data.nutrition[0].protein_g=30.5;
  data.mealEntries=[native('a','lunch')];
  const pending=compareRoutes(data);
  assert.equal(pending.totals.kcal,100);
  assert.equal(pending.pending,true);
  assert.equal(pending.partial,true);
  data.mealEntries.push(event('use_native'));
  assert.equal(compareRoutes(data).pending,false);
  assert.equal(compareRoutes(data).totals.kcal,100);
  data.mealEntries.push(event('use_imported',{created_at:date+'T17:00:00Z'}));
  const chosen=compareRoutes(data);
  assert.equal(chosen.totals.kcal,580);
  assert.equal(chosen.blocks[1].rows.length,1);
  assert.deepEqual(chosen.excludedNative.map(r=>r.id),['a']);
});

test('Totais sem refeições identificadas não viram lançamentos fictícios',()=>{
  const data=mfp();
  data.meals=[];
  const model=compareRoutes(data);
  assert.equal(model.unallocated,true);
  assert.equal(model.totals.kcal,580);
  assert.equal(model.totals.carbs,null);
  assert.ok(model.blocks.every(b=>!b.rows.length));
  data.mealEntries=[native('l','lunch'),event('use_imported')];
  assert.equal(compareRoutes(data).totals.kcal,580);
  assert.equal(compareRoutes(data).blocks[1].totals,null);
});

test('Leitura inconclusiva, em erro ou com subtotais conflitantes nunca soma espelhos',()=>{
  const data=mfp();
  data.meals.push(imported('l2','Almoço',400));
  const conflict=compareRoutes(data);
  assert.equal(conflict.partial,true);
  assert.equal(conflict.unallocated,true);
  assert.equal(conflict.totals.kcal,580);
  data.mealEntries=[native('a','breakfast')];
  for(const phase of ['error','loading']){
    const local=mealBlocks({data,status:{...statuses,meals:phase}},date);
    assert.equal(local.totals.kcal,100);
    assert.equal(local.partial,true);
    const missing=mealBlocks({data,status:{...statuses,mealEntries:phase,meals:phase,nutrition:phase}},date);
    assert.equal(missing.totals,null);
    assert.equal(missing.partial,true);
  }
});

test('Ausência de macro permanece ausente e zero explícito continua zero',()=>{
  const data=mfp();
  Object.assign(data.meals[0],{fiber_g:null,fat_g:'',carbs_g:'0',protein_g:'10'});
  const result=compareRoutes(data);
  assert.equal(result.blocks[1].totals.fat,null);
  assert.equal(result.blocks[1].totals.carbs,0);
  assert.equal(result.totals.fiber,null);
  assert.equal(result.totals.fat,null);
  assert.equal(result.totals.carbs,40);
  assert.equal(result.partial,true);
  const partial=compareRoutes({mealEntries:[native('valid','snack'),{...native('invalid','snack'),items:[]}]});
  assert.equal(partial.partial,true);
  assert.equal(partial.totals.kcal,100);
});
