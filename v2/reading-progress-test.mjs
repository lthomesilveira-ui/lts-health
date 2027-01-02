import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {closedPeriods,progressSummary}=await import('./src/progress-insights.js');
const {progressInsights}=await import('./src/insight-view.js');
const {renderProductLabs}=await import('./src/labs-layout-v2.js');
const {renderProductComposition}=await import('./src/composition-layout-v2.js');
const {renderProductTraining}=await import('./src/training-reference-v2.js');

const today='2026-03-31';
const food=(day,energy,protein,known_partial=false)=>({source:'Exemplo',source_record_id:'dia-'+day,nutrition_date:'2026-03-'+day,calories_kcal:energy,protein_g:protein,known_partial});
const session={workout_date:'2026-03-30',is_canonical:true,source_record_id:'session',record_status:'validated',location:'Local de teste'};
const diary={
  nutrition:[food('01',2400,40),food('10',2700,30),food('29',2947.71,25.785714285714285),food('30',99999,1000,true),food('31',99999,1000)],
  workouts:[session,session,{...session,source_record_id:'hidden',record_status:'quarantined'}],
  sourceMetrics:[{metric_date:'2026-03-29',metric_type:'sleep_duration_h',unit:'h',source_name:'Exemplo',value:7.55,canonical_status:'canonical'}],
  exercises:[],sets:[],body:[],labs:[],waterEntries:[],mealEntries:[]
};
const status=Object.fromEntries(Object.keys(diary).map(k=>[k,'ready']));
const reset=(overrides={})=>{state.data={...diary,...overrides};state.ui={};state.domainStatus={...status};state.errors={};};

test('week, four weeks and month use closed days, eligible rows and unique sessions only',()=>{
  const copy=structuredClone(diary);
  const html=closedPeriods(diary,status,today);
  assert.match(html,/<details class="pgArchive" data-disclosure="closed-periods"><summary>Semana e mês/);
  const [,week,four,month]=html.split('<div class="pgPeriod">');
  assert.match(week,/24\/03 a 30\/03/);
  assert.match(week,/2\.948 kcal/);
  assert.match(week,/>26 g</);
  assert.match(week,/>7 h 33</);
  assert.match(four,/2\.824 kcal/);
  assert.match(month,/2\.683 kcal/);
  assert.equal((html.match(/Treinos<\/dt><dd>1<\/dd>/g)||[]).length,3);
  assert.doesNotMatch(html,/25,78|947,71|99\.999|0 mL/);
  assert.equal((closedPeriods(diary,status,'2026-03-08').match(/class="pgPeriod"/g)||[]).length,2);
  assert.equal((closedPeriods(diary,status,'2026-03-01').match(/class="pgPeriod"/g)||[]).length,2);
  assert.doesNotMatch(closedPeriods(diary,{...status,sourceMetrics:'error',workouts:'error'},today),/<dd>/);
  assert.deepEqual(diary,copy);
});

test('the five answers precede a single Trends link and weak insights do not lead',()=>{
  reset();const before=structuredClone(state.data);
  const html=progressSummary(today);
  assert.equal((html.match(/data-answer="/g)||[]).length,5);
  const next=html.indexOf('data-answer="next"'),link=html.indexOf('data-trends-window="7"');
  assert.ok(next>=0&&link>next);
  assert.equal((html.match(/data-route="tendencias" data-trends-window="7"/g)||[]).length,1);
  assert.doesNotMatch(html,/pgPeriod|data-disclosure="closed-periods"/);
  const insights=progressInsights(today);
  assert.doesNotMatch(insights.split('data-disclosure="insight-archive"')[0],/confiança baixa|data-confidence="Baixa"|ainda não dá para/i);
  assert.match(insights,/data-disclosure="insight-archive"/);
  assert.equal((insights.match(/class="ixInvitation"/g)||[]).length,4);
  assert.deepEqual(state.data,before);
});

test('all markers add up, including an unclassified result and one count per catalogue alias',()=>{
  const marker=(biomarker,result_numeric)=>({biomarker,result_numeric,result_raw:String(result_numeric),collection_date:'2026-03-24',
    laboratory:'Origem exemplo',method:'A',unit:'u/L',reference_range:'10 a 20 u/L',source_record_id:biomarker});
  reset({labs:[marker('Ferro',14),marker('Ferro sérico',14),marker('Marcador',21),marker('Hematócrito',22),marker('Outro',16)]});
  const before=structuredClone(state.data);const html=renderProductLabs();
  assert.match(html,/<strong class="lrCount">4 marcadores na coleta<\/strong>/);
  const groups=Array.from(html.matchAll(/data-tier="(\w+)"[^>]*><summary>.*?<b>(\d+)<\/b><\/summary>/g),m=>[m[1],+m[2]]);
  assert.deepEqual(groups,[['outside',2],['within',1],['unknown',1]]);
  assert.equal((html.match(/data-reading="attention"/g)||[]).length,1);
  assert.equal((html.match(/data-reading="monitor"/g)||[]).length,1);
  assert.match(html,/Conferir no laudo.*falta de informação para classificar/);
  assert.match(html,/Mais de um resultado na mesma coleta/);
  assert.equal((html.match(/Sobre estes dados/g)||[]).length,1);
  assert.match(html,/<details class="lrCollection" data-disclosure="lab-collections">/);
  assert.deepEqual(state.data,before);
});

test('measurement and training keep operational details without automatic period summaries',()=>{
  const scale=(at,weight_kg)=>({source_record_id:at,measured_at:at,source:'Origem exemplo',device_name:'Balança',weight_kg});
  reset({body:[scale('2026-01-02',85),scale('2026-01-09',86)]});
  const before=structuredClone(state.data);
  state.ui={productCompositionPeriod:'all'};
  const body=renderProductComposition();
  assert.doesNotMatch(body,/compositionMetricDelta|ltsCompositionChange|data-disclosure="measurement-change"|data-trend-card/);
  assert.match(body,/<details class="pgArchive" data-disclosure="measurement-records">/);
  assert.match(body,/86,0 kg/);
  assert.match(body,/<details class="pgArchive lrCollection" data-disclosure="measurement-history">/);
  assert.match(body,/<details data-composition-overview data-reading-about/);
  assert.equal((body.match(/data-bio-conditions/g)||[]).length,1);
  const training=renderProductTraining();
  assert.doesNotMatch(training,/data-coach-pace|data-coach-week|coach-consistency|coach-volume|v2TrainWeek|data-trend-card/);
  assert.match(training,/<details class="tcLastSession"[^>]+data-coach-latest>/);
  assert.match(training,/Local de teste/);
  assert.match(training,/<details data-reading-about data-disclosure="coach-about">/);
  assert.deepEqual(state.data,before);
});

const {liveMuscleGroups,trainingAdvice,renderCoach}=await import('./src/coach-view.js');
function liveTrainingFixture(){
  const data={workouts:[],exercises:[],sets:[],polar:[],activity:[]};
  function workout(id,day,moves){
    data.workouts.push({source_record_id:id,workout_date:day,is_canonical:true});
    moves.forEach(([exercise,muscle_group,count],i)=>{
      const ex=id+'-e'+i;
      data.exercises.push({source_record_id:ex,workout_source_record_id:id,exercise,muscle_group,order_index:i+1});
      for(let n=1;n<=count;n++)data.sets.push({source_record_id:ex+'-s'+n,workout_source_record_id:id,
        exercise_source_record_id:ex,phase:'working',weight:30,weight_unit:'kg',reps_numeric:8,set_index:n});
    });
  }
  workout('current',today,[['Remada baixa','Costas',8],['Puxada alta','Costas',4],['Rosca direta','Bíceps',8],['Elevação lateral','Ombros',4]]);
  workout('recent','2026-03-25',[['Supino reto','Peito',6]]);
  workout('old','2026-03-24',[['Calf raise','Pernas',3]]);
  workout('older','2026-03-21',[['Encolhimento de ombros',null,4]]);
  workout('later','2026-04-01',[['Shrugs','Trapézio',4]]);
  data.workouts.push({...data.workouts[0]},{...data.workouts[0],is_canonical:false,source_record_id:'watch'});
  data.polar.push({source_record_id:'watch',workout_date:today});
  data.activity.push({source:'MyFitnessPal',source_record_id:'copy',activity_date:today});
  data.exercises.push({...data.exercises[0]});
  data.sets.push({...data.sets[0]},{...data.sets[1],source_record_id:'extra-drop',phase:'drop'},
    {...data.sets[2],source_record_id:'extra-warmup',phase:'warmup'});
  return data;
}
test('Treinos e Progresso incluem hoje nos grupos uma única vez e mantêm os períodos fechados',()=>{
  const data=liveTrainingFixture(),before=structuredClone(data);
  const {balance,liveGroups:b,volume}=trainingAdvice(data,status,today);
  assert.deepEqual(liveMuscleGroups(data,status,today),b);
  assert.deepEqual([balance.weekStart,balance.end,balance.weekSessions],['2026-03-24','2026-03-30',2]);
  assert.equal(volume.weeks.at(-1).end,'2026-03-30');
  assert.deepEqual([b.weekStart,b.end,b.weekSessions],['2026-03-25','2026-03-31',2]);
  assert.equal(b.groups.filter(g=>g.days===0).reduce((total,g)=>total+g.displaySets,0),24);
  assert.deepEqual(Object.fromEntries(b.groups.map(g=>[g.name,g.displaySets])),
    {Costas:12,Bíceps:8,Ombros:4,Peito:6,Panturrilhas:0,Trapézio:0});
  assert.deepEqual(b.quietGroups,['Trapézio','Panturrilhas']);
  const training=renderCoach(data.workouts,data,status,today,'7 dias encerrados');
  const groups=training.split('data-coach-groups')[1].split('</details>')[0];
  assert.doesNotMatch(groups.split('</summary>')[0],/data-coach-live|tcMuscle/);
  assert.match(groups,/25\/03–31\/03 · inclui hoje/);
  assert.match(groups,/Costas<b>12<\/b>/);
  assert.match(groups,/Panturrilhas<b>0<\/b>/);
  assert.match(groups,/Trapézio<b>0<\/b>/);
  assert.doesNotMatch(groups,/até ontem|dias encerrados/);
  reset(data);
  const progress=progressSummary(today);
  assert.match(progress,/Trapézio e panturrilhas sem séries diretas registradas/);
  assert.match(progress,/25\/03 a 31\/03 · inclui hoje/);
  assert.deepEqual(data,before);
});
test('Treino de hoje limpa a lacuna do grupo e leituras incompletas não fabricam zeros',()=>{
  const data=liveTrainingFixture();
  data.exercises[2].muscle_group='Panturrilha';
  assert.deepEqual(liveMuscleGroups(data,status,today).quietGroups,['Trapézio']);
  data.exercises[2].muscle_group='Traps';
  assert.deepEqual(liveMuscleGroups(data,status,today).quietGroups,['Panturrilhas']);
  function noFalseGaps(model){
    assert.deepEqual(model.quietGroups,[]);
    assert.ok(model.groups.every(g=>g.displaySets!==0));
  }
  noFalseGaps(liveMuscleGroups(data,{...status,sets:'error'},today));
  data.exercises[2].muscle_group=null;data.exercises[2].exercise='Sem identificação';
  noFalseGaps(liveMuscleGroups(data,status,today));
  data.exercises[2].muscle_group='Bíceps';
  data.workouts.push({...data.workouts[1],location:'conflicting'});
  const partial=liveMuscleGroups(data,status,today);
  noFalseGaps(partial);
  assert.equal(partial.groups.find(g=>g.name==='Costas').displaySets,12);
  assert.ok(partial.incomplete);
});

test('Nomes de movimentos sem grupo explícito não misturam músculos, aquecimentos ou atribuições incertas',()=>{
  const data=liveTrainingFixture();
  for(const [i,exercise] of ['Super upper chest flight','Glúteo kick back','Panturrilha bilateral na máquina','Encolhimento de ombros'].entries()){
    Object.assign(data.exercises[i],{muscle_group:null,exercise});
  }
  data.exercises[data.exercises.length-1]={...data.exercises[0]};
  const b=liveMuscleGroups(data,status,today);
  assert.deepEqual(b.quietGroups,[]);
  assert.deepEqual(Object.fromEntries(b.groups.map(g=>[g.name,g.displaySets])),
    {Peito:14,Glúteos:4,Panturrilhas:8,Trapézio:4});
  assert.equal(b.inferredSets,24);
  assert.equal(b.unassignedSets,0);
});
