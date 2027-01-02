import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {workingSetReader,workSetComparison,trainingVerdict,recordedWeight,setFlags}=await import('./src/training-working-sets.js');
const {renderWeek}=await import('./src/week-view.js');
const {renderProductTraining}=await import('./src/training-reference-v2.js');

const status={workouts:'ready',exercises:'ready',sets:'ready'};
const workout=(id,date)=>({source_record_id:id,workout_date:date,location:'Academia A',is_canonical:true});
const exercise=id=>({source_record_id:'ex-'+id,workout_source_record_id:id,exercise:'Remada aberta',machine:'Remada série A',order_index:1});
const set=(id,n,weight,reps,phase='working')=>({source_record_id:id+'-'+n,workout_source_record_id:id,exercise_source_record_id:'ex-'+id,set_index:n,phase,weight,weight_unit:'kg',reps_numeric:reps,technique:'convencional',failure:false,near_failure:false});
const data={
  workouts:[workout('now','2026-05-21'),workout('prev','2026-02-04')],
  exercises:[exercise('now'),exercise('prev')],
  sets:[set('now',2,43.5,9),set('prev',3,40,10),set('now',1,50,5),set('prev',4,40,4,'rest_pause'),set('prev',5,20,6,'drop'),set('prev',2,55,6),set('prev',1,45,2,'warmup'),set('now',3,50,1,'other')]
};
const model=(input=data,flags=status)=>workingSetReader(input.workouts[0],input,flags)(input.exercises[0]);
const result=model();
assert.equal(result.kind,'matched');
assert.equal(result.current.weight,43.5);
assert.equal(result.previous.weight,40);
assert.equal(result.previous.reps,10);
assert.match(workSetComparison(result),/Mudança desde a série anterior · \+3,5 kg · −1 repetição/);
assert.match(workSetComparison(result),/04\/02\/2026/);
assert.equal(model(data,{...status,sets:'error'}).kind,'unavailable');
assert.equal(model(data,{...status,exercises:'loading'}).kind,'unavailable');

const other=(d,date='2026-05-01')=>{
  d.workouts.push(workout('other',date));
  d.exercises.push(exercise('other'));
  d.sets.push(set('other',1,31,6));
};
for(const change of [
  d=>{other(d);d.exercises[2].machine='Máquina B';},
  d=>{other(d);d.exercises[2].exercise='Remada fechada';},
  d=>{other(d);d.exercises[2].variation='Pegada neutra';},
  d=>{other(d);d.workouts[2].location='Academia B';},
  d=>{other(d);d.workouts[2].record_status='quarantined';},
  d=>{other(d);d.workouts[2].is_canonical=false;},
  d=>{other(d);d.sets.at(-1).phase=null;},
  d=>{other(d);d.sets.at(-1).technique='ajuste';},
  d=>other(d,'2026-06-01')
]){
  const copy=structuredClone(data);
  change(copy);
  assert.equal(model(copy).previous?.date,'2026-02-04');
}
for(const [change,reason] of [
  [d=>d.sets.filter(s=>s.workout_source_record_id==='now').forEach(s=>{s.phase=null;}),/marcada como trabalho/],
  [d=>d.exercises[0].machine='Não informada',/Máquina/],
  [d=>d.workouts[0].location='',/Local/],
  [d=>d.workouts[1].location='Academia B',/local/],
  [d=>d.exercises[1].exercise='Remada fechada',/variação/],
  [d=>d.exercises[1].machine='Máquina B',/Máquina/],
  [d=>d.sets[1].weight_unit='lb',/Unidades/],
  [d=>d.sets[0].weight=null,/Carga/],
  [d=>d.sets[1].side='left',/lado/],
  [d=>d.sets[0].reps_convention='per_leg',/contar/],
  [d=>d.sets[1].technique='unilateral',/Lado/],
  [d=>{d.sets[1].reps_numeric=5.5;d.sets[5].reps_numeric=4.5;},/parciais/],
  [d=>{d.sets[0].reps_raw='6 completas + 2 parciais';d.sets[2].phase='warmup';},/parciais/],
  [d=>d.sets[0].reps_raw='3',/revisão/],
  [d=>d.sets[1].set_index=2,/posição/],
  [d=>d.sets[0].set_index=null,/Ordem/],
  [d=>d.sets[1].workout_date='2026-01-02',/inconsistente/],
  [d=>d.sets[1].workout_source_record_id='now',/inconsistente/],
  [d=>d.sets.push({...d.sets[0]}),/inconsistente/],
  [d=>other(d,'2026-02-04'),/mesma data/],
  [d=>other(d,'2026-05-21'),/mesma data/]
]){
  const copy=structuredClone(data);
  change(copy);
  const actual=model(copy);
  assert.equal(actual.kind,'unavailable');
  assert.match(actual.reason,reason);
  assert.doesNotMatch(workSetComparison(actual),/data-work-set-(?:previous|change)/);
}
for(const change of [
  d=>d.exercises.forEach(e=>{e.machine='Máquina';}),
  d=>d.sets[1].weight_is_approximate=true
]){
  const copy=structuredClone(data);
  change(copy);
  const actual=model(copy);
  assert.equal(actual.kind,'descriptive');
  assert.match(workSetComparison(actual),/data-work-set-previous/);
  assert.doesNotMatch(workSetComparison(actual),/data-work-set-change/);
}
// Recorded effort and execution are required, never inferred from load.
for(const edit of [
  d=>delete d.sets[1].technique,
  d=>delete d.sets[1].failure,
  d=>d.sets[1].failure=true,
  d=>d.sets[1].near_failure=true,
  d=>d.sets[0].rir=2,
  d=>d.sets.forEach(s=>{s.rir_min=1;s.rir_max=0;}),
  d=>d.sets.forEach(s=>{s.failure=true;s.near_failure=true;}),
  d=>d.sets[1].technique='Pausa no final',
  d=>d.sets[1].load_convention='per_side'
]){
  const sample=structuredClone(data);edit(sample);
  const result=model(sample);
  assert.notEqual(result.kind,'matched');
  assert.doesNotMatch(workSetComparison(result),/data-work-set-change/);
  assert.doesNotMatch(trainingVerdict([{result}]),/subi|mantiv|caíram/);
}
for(const [edit,expected] of [
  [s=>delete s.technique,'técnica'],
  [s=>{delete s.failure;delete s.near_failure;},'esforço'],
  [s=>{delete s.technique;delete s.failure;delete s.near_failure;},'técnica e esforço']
]){
  const sample=structuredClone(data);
  sample.sets.forEach(edit);
  const result=model(sample);
  assert.equal(result.kind,'descriptive');
  const reference=workSetComparison(result);
  assert.match(reference,/Só referência · sem comparação segura/);
  assert.match(reference,/data-work-set-previous/);
  assert.doesNotMatch(reference,/vs\. anterior|subiu|caiu|manteve|misto|[+−]\d/);
  assert.ok(reference.includes(expected+' sem confirmação.'));
  const card=trainingVerdict([{result}]);
  assert.ok(card.includes('1 exercício sem comparação segura')&&card.includes(expected+' sem confirmação.'));
  sample.sets[1].side='right';
  assert.equal(model(sample).kind,'unavailable','a reference still requires compatible side');
}
const noBase=trainingVerdict(['Sem anterior.','Sem equipamento.','Sem anterior.'].map(reason=>({result:{kind:'unavailable',reason}})));
assert.match(noBase,/3 exercícios sem comparação segura/);
assert.match(noBase,/2 exercícios · Sem anterior. • 1 exercício · Sem equipamento./);
assert.doesNotMatch(noBase,/subi|mantiv|caíram/);
const exact=structuredClone(data);
exact.sets.forEach(s=>{delete s.failure;delete s.near_failure;s.rir=1;});
assert.equal(model(exact).kind,'matched');
other(exact);
exact.sets.at(-1).rir=2;
assert.equal(model(exact).previous.date,'2026-02-04','skip a recent different effort, keep the latest comparable date');
assert.equal(recordedWeight({weight:'12.5',weight_unit:'lb_per_side',weight_is_approximate:true}),'≈ 12,5 lb por lado');
assert.deepEqual(setFlags({phase:'working',side:'left',technique:'straight_set',rir:2}),['Trabalho','Lado esquerdo','2 repetições em reserva','Série contínua']);
assert.equal(recordedWeight({weight:null,weight_unit:'kg'}),'');
const verdictRows=[];
for(const [kg,reps,label,direction] of [
  [42.5,10,'+2,5 kg','up'],[40,10,'=','same'],[40,9,'−1 repetição','down'],[41,9,'+1 kg · −1 repetição','mixed']
]){
  const sample=structuredClone(data);
  Object.assign(sample.sets[0],{weight:kg,reps_numeric:reps});
  const result=model(sample),html=workSetComparison(result);
  assert.ok(html.includes(direction==='same'?'Mesma carga e repetições da sessão anterior':'Mudança desde a série anterior · '+label+' · '+({up:'subiu',same:'manteve',down:'caiu',mixed:'misto'})[direction]));
  assert.ok(html.includes('data-work-set-change="'+direction+'"'));
  verdictRows.push({result});
}
verdictRows.push({result:{kind:'unavailable'}});
const verdict=trainingVerdict(verdictRows);
assert.match(verdict,/1 subiu · 1 se manteve · 1 caiu · 1 misto/);
assert.match(verdict,/4 de 5 exercícios com comparação/);
assert.doesNotMatch(trainingVerdict([{result:{kind:'descriptive'}}]),/0 subiram/);
const {trainingWeekText}=await import('./src/training-plan-view.js');
const {syntheticPlanData,PLAN_TODAY}=await import('../preview/compact-evidence/tests/training-plan-fixture.mjs');
const plan=syntheticPlanData();
assert.match(trainingWeekText(plan.data,plan.status,PLAN_TODAY),/1 sessão em 1 dia · Plano recebido prevê 3 sessões por semana/);
assert.doesNotMatch(trainingWeekText(plan.data,{...plan.status,trainingPlans:'error'},PLAN_TODAY),/Plano/);
delete plan.data.trainingPlans[0].training_plan.sessions_per_week;
assert.doesNotMatch(trainingWeekText(plan.data,plan.status,PLAN_TODAY),/Plano/);
data.exercises.unshift({...exercise('now'),source_record_id:'first',order_index:0,exercise:'Elevação <teste>'});
const original=structuredClone(data);
state.session={user:{id:'synthetic'}};
state.ui={weekPane:{kind:'session',id:'now'},openWorkout:'now',productTrainingView:'exercises'};
state.week={owner:'synthetic',data,status};
state.data=data;
state.domainStatus=status;
for(const html of [renderWeek(),renderProductTraining()]){
  assert.match(html,/data-work-set-comparison="matched"/);
  assert.match(html,/data-work-set-reason>Motivo · Sem série marcada como trabalho/);
  if(html.includes('class="ltsRefSetTable"')){
    assert.match(html,/<div data-work-set-current><span>2ª<\/span><b>43,5 kg<\/b><i>9/);
    assert.match(html,/data-current-step="2ª"/);
    assert.doesNotMatch(html,/43,5 kg × 9/,'the comparison points to the row, without copying it');
  }else assert.match(html,/43,5 kg × 9/);
  assert.match(html,/40 kg × 10/);
  assert.match(html,/Elevação &lt;teste&gt;/);
}
assert.equal((renderWeek().match(/43,5 kg × 9 repetições/g)||[]).length,1,'current value only appears in the original row');
assert.equal((renderWeek().match(/40 kg × 10 repetições/g)||[]).length,1,'featured comparison shown only once');
assert.ok(renderWeek().indexOf('data-work-set-previous')<renderWeek().indexOf('class="wkExercise"'));
state.week.historyLoading=true;
assert.match(renderWeek(),/data-work-set-pending/);
assert.doesNotMatch(renderWeek(),/data-work-set-(?:comparison|change)/);
state.week.historyLoading=false;
state.week.historyFailed=true;
assert.match(renderWeek(),/data-work-set-partial/);
assert.doesNotMatch(renderWeek(),/data-work-set-change/);
state.ui.productTrainingView='summary';
assert.match(renderProductTraining(),/data-work-set-comparison="matched"/);
assert.match(renderProductTraining(),/data-training-verdict[\s\S]+1 misto/);
assert.match(renderProductTraining(),/class="v2Session"[\s\S]*data-training-verdict[\s\S]*class="v2ExerciseList"/);
assert.match(renderProductTraining(),/data-lift-direction="mixed"/);
// A session with no comparable exercises has one overview notice, with reasons on demand.
state.data={
  workouts:[workout('now','2026-05-21')],
  exercises:Array.from({length:9},(_,i)=>({...exercise('now'),order_index:i+1,source_record_id:'no-pair-'+i,exercise:'Exercício '+(i+1)})),
  sets:[]
};
const unpaired=renderProductTraining();
assert.equal((unpaired.match(/Sem comparação segura/g)||[]).length,1);
assert.equal((unpaired.match(/class="ltsExerciseCard ltsRefExercisePreview"/g)||[]).length,9);
assert.match(unpaired,/data-training-reasons>9 exercícios · sem série de trabalho identificada/);
assert.equal((unpaired.match(/comparação segura/gi)||[]).length,1);
assert.equal((unpaired.match(/data-work-set-reason/g)||[]).length,9);
assert.doesNotMatch(unpaired,/data-lift-direction=|>Duração<|v2NoComparison/);
state.data.workouts[0].duration_minutes=47;
assert.match(renderProductTraining(),/>Duração<\/span><b>47<\/b>/);
state.data=data;
assert.deepEqual(data,original);
const {renderExerciseHistory}=await import('./src/training-history.js');
state.ui.productExerciseId='ex-now';
assert.match(renderExerciseHistory(),/class="ltsDepthLine"/);
state.data=structuredClone(data);
other(state.data);
state.data.sets.at(-1).weight=null;
const missing=renderExerciseHistory();
assert.match(missing,/data-chart-scope="productExercise"/);
assert.doesNotMatch(missing,/class="ltsDepthLine"/);
assert.deepEqual(data,original);
console.log('Last working sets passed on weekly sheet, full session and summary, with earlier dates, explicit working phase, true order, exact context, ambiguity, partial reps and preserved source values.');

const pair={
  workouts:[workout('a','2026-12-21'),workout('b','2026-12-16')],
  exercises:['a','b'].map(id=>({...exercise(id),exercise:'Leg press horizontal',machine:'Modelo A'})),
  sets:[set('a',1,80,9),set('b',1,80,8),set('a',2,80,4.5),set('b',2,80,1.5)]
};
const unchanged=structuredClone(pair);
const compared=model(pair);
assert.equal(compared.kind,'matched');
assert.equal(compared.current.reps,9);
assert.equal(compared.previous.reps,8);
assert.match(workSetComparison(compared),/Mudança desde a série anterior · \+1 repetição · subiu/);
assert.match(workSetComparison(compared),/Repetições parciais fora da comparação/);
assert.deepEqual(pair,unchanged);
const generic=structuredClone(pair);
generic.exercises.forEach(e=>{e.machine='Máquina';});
assert.equal(model(generic).kind,'descriptive');
assert.match(workSetComparison(model(generic)),/Só referência · sem comparação segura/);
assert.doesNotMatch(workSetComparison(model(generic)),/vs\. anterior|data-work-set-(?:literal|change)|subiu|manteve|caiu/);
assert.match(trainingVerdict([{result:model(generic)}]),/1 exercício sem comparação segura/);
generic.sets[1].failure=true;
assert.doesNotMatch(workSetComparison(model(generic)),/data-work-set-literal/);

const nine=[
  ...Array(2).fill('Sem série marcada como trabalho nesta ficha.'),
  ...Array(3).fill('Máquina não informada.'),
  ...Array(4).fill('Sem registro anterior desta variação.')
].map(reason=>({result:{kind:'unavailable',reason}}));
const breakdown=trainingVerdict(nine,'2026-12-21');
assert.match(breakdown,/21\/12 · Sem comparação de desempenho/);
assert.match(breakdown,/9 exercícios sem comparação segura/);
assert.match(breakdown,/4 exercícios · sem registro anterior da variação • 3 exercícios · sem máquina informada • 2 exercícios · sem série de trabalho identificada/);
const noSet=structuredClone(pair);
noSet.sets.forEach(s=>{s.phase=null;});
assert.match(workSetComparison(model(noSet)),/data-work-set-current[\s\S]*Indisponível[\s\S]*Sem série marcada como trabalho/);

const {exerciseDirectoryModel,exerciseHistoryModel,renderExerciseDirectory}=await import('./src/training-history.js');
state.data=structuredClone(pair);
state.data.exercises[0].exercise='Bíceps Scott na máquina bilateral';
state.data.exercises[1].exercise='Bíceps Scott máquina bilateral';
assert.equal(model(state.data).kind,'matched');
other(state.data,'2026-12-11');
state.data.exercises[2].exercise='Bíceps Scott unilateral';
assert.equal(exerciseDirectoryModel().length,2);
assert.equal(exerciseHistoryModel('ex-a').occurrences.length,2);
assert.match(renderExerciseDirectory(),/2 registros/);
assert.match(renderExerciseDirectory(),/1 registro · 1 série vinculada/);
assert.doesNotMatch(renderExerciseDirectory(),/1 registros/);
state.data.exercises[1].variation='Pegada neutra';
assert.equal(model(state.data).kind,'unavailable');
assert.equal(exerciseHistoryModel('ex-a').same.length,1);
console.log('Session reasons, complete-set fallback, numeric-only context, exercise aliases and singular counts passed.');

// The directory may gather labels without licensing a new load comparison.
const fly=structuredClone(pair);
fly.exercises.forEach(x=>{x.exercise='Voador peito';x.machine='Máquina';});
fly.sets=[set('a',1,45,6),set('b',1,45,8)];
fly.sets.forEach(x=>{x.technique=null;});
state.data=fly;state.ui={openWorkout:'a',productTrainingView:'exercises',weekPane:{kind:'session',id:'a'}};
state.week={owner:'synthetic',data:fly,status};
const beforeFly=structuredClone(fly);
const ref=workSetComparison(model(fly));
for(const markup of [ref,renderProductTraining(),renderWeek()]){
  if(markup.includes('class="ltsRefSetTable"')){
    assert.match(markup,/<div data-work-set-current><span>1ª<\/span><b>45 kg<\/b><i>6/);
    assert.doesNotMatch(markup,/45 kg × 6/);
  }else assert.match(markup,/45 kg × 6/);
  assert.match(markup,/45 kg × 8/);
  assert.match(markup,/Só referência · sem comparação segura/);
  assert.doesNotMatch(markup,/vs\. anterior|−2 rep|data-work-set-(?:change|literal)|caiu|subiu|manteve/);
}
assert.equal(exerciseHistoryModel('ex-a').points.length,0,'unspecified machines do not form one comparison curve');
assert.deepEqual(fly,beforeFly);
const {exerciseKey,exerciseLabel}=await import('./src/training-working-sets.js');
for(const name of ['Voador','Voador peito','Voador máquina','Voador de peito','Voador peito máquina','Pec fly na máquina']){
  assert.equal(exerciseLabel(name),'Voador peitoral');
}
for(const other of ['Voador inverso','Crucifixo invertido','Voador inclinado'])assert.notEqual(exerciseKey(other),exerciseKey('Voador'));
for(const [a,b] of [['Bíceps Scott unilateral','Bíceps Scott bilateral'],['Remada baixa','Remada alta sentada'],['Puxada alta pegada aberta','Puxada alta pegada neutra'],['Supino reto','Supino inclinado']])assert.notEqual(exerciseKey(a),exerciseKey(b));
fly.exercises[0].exercise='Voador';fly.exercises[1].exercise='Voador máquina';
fly.exercises.forEach(x=>{x.machine='Modelo B';});fly.sets.forEach(x=>{x.technique='contínua';});
assert.equal(exerciseDirectoryModel().length,1);
assert.equal(exerciseHistoryModel('ex-a').occurrences.length,2);
assert.equal(exerciseHistoryModel('ex-a').points.length,1);
assert.equal(model(fly).kind,'unavailable','a directory alias alone is not a comparable variation');
fly.exercises[1].exercise='Voador';
assert.match(workSetComparison(model(fly)),/Mudança desde a série anterior · −2 repetições · caiu/);
console.log('Reference-only work sets, equivalent directory names and strict comparison conditions passed.');

// Missing equipment is explained once. Every recorded set and its original
// unit must be visible once, including the third set used as a reference.
{
 const source=workout('log','2026-10-11');
 const exercises=['Exercício esquerdo','Exercício direito'].map((exercise,i)=>({
   source_record_id:'movement-'+i,workout_source_record_id:'log',exercise,machine:i?null:'Máquina não informada',order_index:i+1
 }));
 const sets=exercises.flatMap((ex,i)=>[1,2,3].map(n=>({...set('log',n,20+i*10+n,10-n),
   exercise_source_record_id:ex.source_record_id,source_record_id:ex.source_record_id+'-set-'+n})));
 const synthetic={workouts:[source],exercises,sets,workoutPlans:[
  {source_record_id:'history',status:'planned',plan_date:'2026-06-03',source:'training_import',title:'FULL BODY — 03/06/2026 · Local sintético · ___:___',
   planned_content:'FULL BODY — 03/06/2026 · Local sintético · ___:___\nChest Press\n10kg x 12 / 12 x 8\nPolar: ____min / ____FC / ____kcal'},
  {source_record_id:'next',status:'planned',plan_date:'2099-08-04',source:'LTS Health personal workout plan',title:'Plano <privado>',planned_content:'Treino personalizado'}
 ]};
 const original=structuredClone(synthetic);
 state.data=synthetic;state.domainStatus={...status,workoutPlans:'ready',trainingPlans:'ready'};
 state.ui={openWorkout:'log',productTrainingView:'exercises',weekPane:{kind:'session',id:'log'}};
 state.week={owner:'synthetic',data:synthetic,status:state.domainStatus};
 const sheet=renderProductTraining(),quick=renderWeek();
 assert.equal((sheet.match(/data-equipment-note/g)||[]).length,1);
 assert.doesNotMatch(sheet,/Máquina não informada|Última série/);
 assert.equal((quick.match(/sem máquina informada/gi)||[]).length,1);
 for(const view of [sheet,quick]){
  assert.equal((view.match(/>3ª</g)||[]).length,2);
  for(const row of sets)assert.equal(view.split(row.weight+' kg').length,2,'each recorded load is displayed once');
 }
 state.ui.productTrainingView='plan';
 const panel=renderProductTraining();
 assert.match(panel,/data-disclosure="training-plan-comparison"/);
 assert.match(panel,/data-disclosure="training-imported-plans"/);
 assert.equal((panel.match(/Corpo inteiro/g)||[]).length,1);
 assert.match(panel,/Supino na máquina/);
 assert.match(panel,/10 kg × 12 repetições · 12 × 8 repetições/);
 assert.match(panel,/Plano &lt;privado&gt;/);
 assert.equal((panel.match(/Editar planejamento/g)||[]).length,1);
 assert.doesNotMatch(panel,/___|FULL BODY|Chest Press|Polar:/);
 assert.deepEqual(synthetic,original);
}
