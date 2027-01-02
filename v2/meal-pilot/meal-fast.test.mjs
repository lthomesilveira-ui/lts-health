import assert from 'node:assert/strict';
import test from 'node:test';
import {amountText,liveMeals,localSlot,macroText,quickIndex,mealContents,shortcutFood} from './meal-fast.js';
import {mealDraft} from './meal-model.js';

// Synthetic, fixed dates exercise the year boundary without a clock or a diary.
const today='2024-01-01',yesterday='2023-12-31',older='2023-12-30',tomorrow='2024-01-02';
const item=(food,fields={})=>({food,grams:100,kcal:120,protein:6,carbs:15,fat:4,...fields});
const units=(food,fields={})=>item(food,{grams:null,unitCount:1.5,unitLabel:'fatias',unitOnly:true,...fields});
const meal=(entry_id,entry_date,items,fields={})=>({
  entry_id,entry_date,created_at:entry_date+'T12:00:00Z',kind:'meal',meal_slot:'lunch',items,...fields
});
const undo=(entry_id,reverses,entry_date)=>({kind:'undo',entry_id,reverses,entry_date});

test('As sugestões de horário usam São Paulo mesmo quando o dia UTC já virou',()=>{
  for(const [time,expected] of [
    ['00:00','snack'],['04:59','snack'],['05:00','breakfast'],['10:59','breakfast'],
    ['11:00','lunch'],['14:59','lunch'],['15:00','snack'],['18:59','snack'],
    ['19:00','dinner'],['23:59','dinner']
  ])assert.equal(localSlot(new Date(today+'T'+time+':00-03:00')),expected,time);
});

test('O almoço tardio continua sugerido por 45 minutos antes das 17h, mesmo após uma foto em Lanches',()=>{
 const recorded=(slot,t)=>meal(slot,today,[item('Prato')],{meal_slot:slot,created_at:today+'T'+t+':00-03:00'});
 const next=(rows,t='16:06')=>quickIndex(rows,{},today,new Date(today+'T'+t+':00-03:00')).next;
 const breakfast=recorded('breakfast','08:30'),lunch=recorded('lunch','16:01'),snack=recorded('snack','16:03');
 assert.equal(next([breakfast]),'lunch');
 assert.equal(next([breakfast,lunch]),'lunch');
 assert.equal(next([breakfast,lunch,snack]),'lunch');
 assert.equal(next([lunch],'16:46'),'lunch');
 assert.equal(next([lunch],'16:47'),'snack');
 assert.equal(next([recorded('lunch','16:50')],'17:00'),'snack');
 assert.equal(next([recorded('lunch','16:15')]),'snack');
 assert.equal(next([recorded('dinner','16:00')]),'snack');
});

test('liveMeals aceita uma cópia por registro válido, ordena por data e hora e preserva a entrada',()=>{
  const first=meal('a',today,[item('  Aveia lunar  ',{kcal:'120',confidence:'alta'})]);
  const history=[
    meal('old',older,[item('Lótus')]),first,structuredClone(first),
    meal('b',today,[item('Sopa estelar')],{created_at:today+'T14:00:00Z'}),
    {...first,entry_id:'v',voided:true},{...first,entry_id:'p',pending:true},
    {...first,entry_id:'x',kind:'use_native'},{...first,entry_date:null},{...first,entry_id:null},
    meal('bad',today,[item('Bom'),item('Incompleto',{protein:null})]),meal('empty',today,[])
  ];
  const snapshot=structuredClone(history);
  const rows=liveMeals(history);
  assert.deepEqual(rows.map(r=>r.entry_id),['b','a','old']);
  assert.equal(rows[1].items[0].food,'Aveia lunar');
  assert.equal(rows[1].items[0].kcal,120);
  assert.equal('confidence' in rows[1].items[0],false);
  assert.deepEqual(history,snapshot);
});

test('A reversão cancela só o mesmo ID e dia, inclusive antes da refeição ou duplicada',()=>{
  const cancelled=meal('a',yesterday,[item('Arroz galáctico')],{shortcut_name:'Atalho cancelado'});
  const valid=meal('b',yesterday,[item('Cuscuz lunar')]);
  const events=[
    undo('u','a',yesterday),valid,undo('other','b',today),cancelled,structuredClone(cancelled),
    undo('u','a',yesterday),undo('missing','c',yesterday)
  ];
  for(const sequence of [events,[...events].reverse()]){
    assert.deepEqual(liveMeals(sequence).map(r=>r.entry_id),['b']);
    const index=quickIndex(sequence,{},today);
    assert.deepEqual(index.search('galactico'),[]);
    assert.deepEqual(index.frequent.map(i=>[i.food,i.count]),[['Cuscuz lunar',1]]);
    assert.deepEqual(index.recent.map(i=>i.food),['Cuscuz lunar']);
    assert.deepEqual(index.yesterday.map(m=>m.items[0].food),['Cuscuz lunar']);
    assert.equal(index.newest.items[0].food,'Cuscuz lunar');
    assert.ok(index.combos.every(m=>m.title!=='Atalho cancelado'));
  }
});

test('Sem histórico, busca local tolera acentos, pontuação e ordem das palavras',()=>{
  const index=quickIndex([],{},today);
  for(const list of [index.recent,index.frequent,index.combos,index.yesterday])assert.deepEqual(list,[]);
  assert.equal(index.search('  ')[0].source,'TACO');
  const hits=index.search('  COZIDO... FEIJA\u0303O  carioca ');
  assert.equal(hits[0].food,'Feijão carioca cozido');
  assert.equal(index.search('pao-de-sal')[0].food,'Pão francês');
  assert.deepEqual(index.search('arroz lunar'),[]);
  assert.equal(index.search('arroz',2).length,2);
});

test('A busca destaca o termo exato, depois combinações por prefixo e frequência',()=>{
  const foods=[
    item('Lótus verde',{count:7,last:yesterday}),item('Lótus',{count:1,last:today}),
    item('Creme de lótus',{count:30,last:yesterday}),item('Lótus amarelo',{count:10,last:older}),
    item('Lótus inválido',{count:900,protein:null})
  ];
  const {search,frequent,recent}=quickIndex([],{foods},today);
  assert.deepEqual(search('LOTUS').map(i=>i.food),['Lótus','Lótus amarelo','Lótus verde','Creme de lótus']);
  assert.deepEqual(search('   ',2),frequent.slice(0,2));
  assert.equal(frequent[0].food,'Creme de lótus');
  assert.equal(recent[0].food,'Lótus');
  assert.equal(search('verde lot')[0].food,'Lótus verde');
});

test('A porção típica do LTS substitui a importada, preservando frequência, apelidos e busca por código',()=>{
  const rice=(grams,more)=>item('Arroz branco cozido',{grams,kcal:grams*1.2,protein:grams*.06,...more});
  const rows=[
    meal('first',older,[rice(50),rice(50)]),meal('next',yesterday,[rice(125,{barcode:'0123456789012'})]),
    meal('latest',today,[rice(400)]),meal('future',tomorrow,[rice(10)])
  ];
  const payload={foods:[
    rice(200,{food:' ARROZ BRANCO-COZIDO ',count:9,last:older,aliases:['Arroz celeste']}),
    rice(50,{count:1,last:yesterday}),item('Arroz integral cozido',{count:5,last:yesterday})
  ]};
  const before=structuredClone({rows,payload});
  const {search,frequent}=quickIndex(rows,payload,today);
  const [usual]=search('arroz');
  assert.equal(usual.source,'LTS');
  assert.deepEqual([usual.count,usual.last,usual.grams,usual.kcal,usual.protein],[12,today,125,150,7.5]);
  assert.equal(macroText(usual),'150 kcal · 8 g prot.');
  assert.equal(amountText(usual),'125 g');
  assert.deepEqual(search('0123456789012'),[usual]);
  assert.deepEqual(search('celeste'),[usual]);
  assert.deepEqual(search('arroz branco cozido').filter(i=>i.key===usual.key),[usual]);
  assert.equal(frequent.length,2);
  assert.deepEqual({rows,payload},before);
});

test('Recentes e frequentes ordenam cada ocorrência uma vez, com desempate por data',()=>{
  const foods=Array.from({length:8},(_,i)=>item('Grão '+i,{last:'2023-12-2'+i,count:i===0?25:2}));
  const {recent,frequent}=quickIndex([],{foods},today);
  assert.deepEqual(recent.map(i=>i.food),[7,6,5,4,3,2].map(n=>'Grão '+n));
  assert.deepEqual(frequent.map(i=>i.food),[0,7,6,5,4,3,2,1].map(n=>'Grão '+n));
});

test('Uma porção em unidades sem peso não vira gramas nem se mistura com a porção pesada',()=>{
  const name='Pão espacial',slice=units(name,{unitOnly:undefined});
  const payload={
    foods:[slice,item(name),{...slice,unitLabel:''},{...slice,unitCount:0},{...slice,carbs:null}],
    combos:[{slot:'breakfast',date:yesterday,items:[slice]}]
  };
  const {search,combos}=quickIndex([],payload,today);
  const options=search(name);
  assert.equal(options.length,2);
  const portion=options.find(i=>i.unitOnly);
  assert.equal(portion.grams,null);
  assert.equal(amountText(portion),'1,5 fatias');
  assert.equal(amountText(options.find(i=>!i.unitOnly)),'100 g');
  assert.equal(amountText({...portion,grams:75}),'1,5 fatias · 75 g');
  assert.equal(combos[0].title,'Café de ontem');
  assert.equal(combos[0].source,'MFP');
  assert.deepEqual(mealDraft(combos[0].items).totals,{kcal:120,protein:6,carbs:15,fat:4});
  assert.equal(combos[0].items[0].grams,null);
});

test('Atalhos priorizam a última versão salva e não repetem o mesmo prato em outra ordem',()=>{
  const first=item('Grão solar',{kcal:107.2}),second=item('Geleia lunar',{kcal:22.6});
  const rows=[
    meal('old',older,[item('Prato antigo')],{shortcut_name:'MEU-CAFE',meal_slot:'breakfast'}),
    meal('new',yesterday,[second,first],{shortcut_name:'Meu café',meal_slot:'breakfast'}),
    meal('current',today,[item('Sopa nova')],{meal_slot:'dinner'})
  ];
  const payload={combos:[
    {date:yesterday,slot:'breakfast',items:[first,second]},
    {date:yesterday,slot:'lunch',items:[item('Prato de ontem')]},
    {date:yesterday,slot:'invalid',items:[item('Sem horário')]},
    {date:tomorrow,slot:'snack',items:[item('Futuro')]},
    {date:today,slot:'snack',items:[first,item('Quebrado',{kcal:null})]}
  ]};
  const {combos,newest,yesterday:prior}=quickIndex(rows,payload,today);
  assert.deepEqual(combos.map(c=>[c.title,c.kcal,c.source]),[
    ['Meu café',130,'LTS'],['Repetir último',120,'LTS'],['Almoço de ontem',120,'MFP']
  ]);
  assert.equal(newest.items[0].food,'Sopa nova');
  assert.deepEqual(combos[0].items.map(i=>i.food),['Geleia lunar','Grão solar']);
  assert.ok(prior.every(m=>m.date===yesterday&&['breakfast','lunch'].includes(m.slot)));
});

test('Arroz, feijão e frango abrem nos preparos mais comuns, mas o histórico pessoal tem prioridade',()=>{
  const names={arroz:'Arroz branco cozido',feijao:'Feijão carioca cozido',frango:'Peito de frango sem pele grelhado'};
  for(const [q,expected] of Object.entries(names)){
    const [match]=quickIndex([],{},today).search(q);
    assert.equal(match.food,expected);
    assert.equal(match.source,'TACO');
    const local=meal('one',today,[item('Meu '+q+' lunar')]);
    assert.equal(quickIndex([local],{},today).search(q)[0].source,'LTS');
  }
});

test('Rascunhos, lançamentos inválidos e estornos pendentes não geram nem apagam sugestões',()=>{
  const row=meal('a',today,[item('Melão lunar')]);
  const events=[row,null,{...row,entry_id:'bad',entry_date:'2023-02-29'},undo('a','a',today)];
  for(const flags of [{confirmed:false},{draft:true},{pending:true},{voided:true}]){
    events.push({...row,entry_id:'r'+events.length,...flags},{...undo('u'+events.length,'a',today),...flags});
  }
  assert.deepEqual(liveMeals(events).map(r=>r.entry_id),['a']);
  const index=quickIndex(events,{},today);
  assert.equal(index.frequent[0].count,1);
  assert.equal(index.combos.length,1);
});

test('Em unidades, cada refeição conta uma vez e cada tipo de porção tem uma data própria',()=>{
  const name='Pão espacial',slice=units(name);
  const history=[
    meal('a',older,[slice,slice]),meal('b',yesterday,[units(name,{unitLabel:'FATIAS',unitCount:2})]),
    meal('c',today,[units(name,{unitLabel:'pacote'})]),meal('d',older,[item(name)])
  ];
  const {frequent,recent}=quickIndex(history,{foods:[{...slice,count:6,last:older}]},today);
  assert.deepEqual(frequent.map(i=>[i.unitLabel,i.count,i.last]),[
    ['FATIAS',8,yesterday],['pacote',1,today],[undefined,1,older]
  ]);
  assert.equal(frequent[0].unitCount,2);
  assert.equal(frequent[0].grams,null);
  assert.equal(recent[0].unitLabel,'pacote');
});

test('Recentes exclui datas desconhecidas ou futuras e conserva a data mais nova entre fontes',()=>{
  const payload={foods:[
    item('Antigo sem data',{count:9}),item('Futuro',{last:tomorrow,count:100}),
    item('Dia inválido',{last:'2023-02-29',count:3}),item('Lótus',{last:yesterday,count:2}),
    item('Lótus',{last:today,count:2})
  ]};
  const {recent,frequent}=quickIndex([meal('a',older,[item('Lótus')])],payload,today);
  assert.deepEqual(recent.map(i=>[i.food,i.last,i.count]),[['Lótus',today,3]]);
  assert.equal(frequent.length,3);
  assert.equal(frequent[0].food,'Antigo sem data');
});

test('Repetir último e copiar de ontem sempre têm kcal, inclusive para a importação mais recente',()=>{
  const rows=[meal('a',yesterday,[item('Prato antigo',{kcal:111.6})])];
  const payload={combos:[
    {date:today,slot:'snack',items:[units('Pão lunar',{kcal:35.6})]},
    {date:yesterday,slot:'dinner',items:[item('Sopa'),item('Ervilha')]}
  ]};
  const {newest,yesterday:prior}=quickIndex(rows,payload,today);
  assert.equal(newest.source,'MFP');
  assert.equal(newest.kcal,36);
  assert.deepEqual(prior.map(m=>m.kcal),[112,240]);
  assert.equal(quickIndex(rows,{},today).newest.kcal,112);
});

test('Mesmo alimento com as mesmas kcal pode ter atalhos diferentes por unidade ou composição',()=>{
  const rows=[units('Pão lunar'),units('Pão lunar',{protein:5,carbs:16}),units('Pão lunar',{unitLabel:'pacotes'})]
    .map((i,k)=>meal('e'+k,today,[i],{shortcut_name:'Variação '+k}));
  const {combos}=quickIndex(rows,{},today);
  assert.equal(combos.length,3);
  assert.deepEqual(new Set(combos.map(c=>c.title)),new Set(rows.map(r=>r.shortcut_name)));
});


test('Uma refeição por dia e bloco, mesmo em várias entradas, sem omitir itens repetidos de verdade',()=>{
  const rows=[
    meal('a',yesterday,[item('Ovo cozido')],{meal_slot:'breakfast',created_at:yesterday+'T10:00Z'}),
    meal('b',yesterday,[item('Whey protein')],{meal_slot:'breakfast',created_at:yesterday+'T10:15Z'}),
    meal('c',yesterday,[item('Picolé')]),meal('d',today,[item('Ovo cozido')],{meal_slot:'breakfast'})
  ];
  const payload={combos:[{slot:'breakfast',date:yesterday,items:[item('Café importado')]}]};
  const input=structuredClone(rows);
  const index=quickIndex([...rows,rows[1]],payload,today);
  assert.equal(index.yesterday.length,2);
  const coffee=index.yesterday.find(m=>m.slot==='breakfast');
  assert.equal(mealContents(coffee),'Ovos + Whey');
  assert.equal(coffee.kcal,240);
  assert.equal(mealContents(index.yesterday.find(m=>m.slot==='lunch')),'Picolé');
  assert.deepEqual(rows,input);
  const more=quickIndex([...rows,meal('e',yesterday,[item('Ovo cozido')],{meal_slot:'breakfast'})],payload,today);
  assert.equal(more.yesterday.find(m=>m.slot==='breakfast').items.length,3);
  const after=quickIndex([...rows,undo('u','b',yesterday)],payload,today);
  assert.equal(after.yesterday.find(m=>m.slot==='breakfast').items.length,1);
});
test('Uma variante por atalho, gramas e preparos distintos preservados na edição e busca',()=>{
  const names=['Arroz branco','Arroz branco, cozido','Arroz tipo 1 cozido','Arroz cozido branco'];
  const raw=names.map((name,j)=>item(name,{grams:110+j*10}));
  assert.equal(new Set(names.map(shortcutFood)).size,1);
  assert.equal(shortcutFood('Arroz, branco, cozido (100 g)'),shortcutFood('Arroz branco'));
  assert.notEqual(shortcutFood('Arroz branco com óleo'),shortcutFood('Arroz branco'));
  const idx=quickIndex([],{foods:[...raw,item('Arroz integral'),item('Arroz branco frito')]},today);
  const hits=idx.search('arroz');
  assert.equal(hits.filter(i=>shortcutFood(i.food)==='arroz branco'&&i.grams).length,1);
  assert.ok(hits.some(i=>i.food==='Arroz integral'));
  assert.ok(hits.some(i=>i.food==='Arroz branco frito'));
  assert.equal(idx.search('arroz tipo 1 cozido')[0].grams,130);
});
test('Próxima refeição acompanha São Paulo, horário dos lanches, correções e fonte escolhida',()=>{
 const mk=(name,hour,slot)=>meal(name,today,[item(name)],{meal_slot:slot,created_at:today+'T'+hour+':00:00-03:00'});
 const morning=mk('lanche cedo','09','snack'),lunch=mk('almoço','12','lunch'),late=mk('lanche tarde','15','snack');
 const next=(rows,hour)=>quickIndex(rows,{},today,new Date(today+'T'+hour+':00:00-03:00')).next;
 assert.equal(next([],'13'),'lunch');
 assert.equal(next([lunch],'13'),'snack');
 assert.equal(next([morning,lunch],'15'),'snack');
 assert.equal(next([morning,lunch,late],'15'),'dinner');
 assert.equal(next([lunch],'20'),'dinner');
 assert.equal(next([lunch,undo('x','almoço',today)],'13'),'lunch');
 const imported={slot:'breakfast',date:today,items:[item('Café importado')]};
 const source=kind=>({kind,entry_id:'choice',entry_date:today,created_at:today+'T15:00Z'});
 const index=kind=>quickIndex([lunch,source(kind)],{combos:[imported,imported]},today,new Date(today+'T13:00:00-03:00'));
 assert.equal(index('use_imported').next,'lunch');
 assert.equal(index('use_imported').newest.source,'MFP');
 assert.equal(index('use_imported').combos[0].items.length,1);
 assert.equal(index('use_native').next,'snack');
 assert.equal(index('use_native').newest.source,'LTS');
});
