import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {state}=await import('../src/core.js');
const {renderProductTraining}=await import('../src/training-reference-v2.js');
const workout={source_record_id:'synthetic-session',workout_date:'2025-01-01',workout_type:'Synthetic workout',location:'Synthetic gym',is_canonical:true};
const exercise={source_record_id:'synthetic-exercise',workout_source_record_id:workout.source_record_id,exercise:'Synthetic press',machine:'Synthetic station'};
const sets=['warmup','other','working',null,'drop','rest_pause'].map((phase,i)=>({source_record_id:`synthetic-set-${i}`,workout_source_record_id:workout.source_record_id,exercise_source_record_id:exercise.source_record_id,phase,set_index:i+1,weight:20,reps_numeric:8,weight_unit:'kg',notes:phase==='other'?'Série de ajuste, conforme relato. <original>':null}));
const data={workouts:[workout],exercises:[exercise],sets},snapshot=JSON.stringify(data);
state.data=data;state.domainStatus={workouts:'ready',exercises:'ready',sets:'ready'};state.ui={openWorkout:workout.source_record_id,productTrainingView:'exercises'};
const html=renderProductTraining();
// The frozen preview has its own copy. The production integration workflow
// mirrors this test beside v2/src. Check each phase on the actual set row.
const preview=new URL('../src/',import.meta.url).pathname.includes('/preview/compact-evidence/');
const row=preview
  ? /<div><span>(S\d+|Drop|Rest-pause)<\/span><b>[^<]*<\/b><i>8(?:<em>([^<]*)<\/em>)?<\/i><\/div>/g
  : /<div(?: data-work-set-current)?><span>([^<]+)<\/span><b>20 kg<\/b><i>8<em>([^<]+)<\/em><\/i><\/div>/g;
const rows=[...html.matchAll(row)].map(([,step,phase])=>[step,phase??'']);
assert.deepEqual(rows,preview?[
  ['S1','aquec.'],['S2','outra fase informada'],['S3','série de trabalho'],
  ['S4',''],['Drop','drop'],['Rest-pause','']
]:[
  ['1ª','Aquecimento'],['2ª','Outra fase'],['3ª','Trabalho'],
  ['4ª','Fase não registrada'],['Redução','Redução de carga'],['Pausa','Continuação após pausa']
],'correct phase, unknown left unclassified, extensions have no primary number');
assert.equal((html.match(/Tipo de série não informado em 1 série/g)||[]).length,1);
assert.doesNotMatch(html,/<em>fase desconhecida<\/em>/i);
assert.match(html,/Série de ajuste, conforme relato\. &lt;original&gt;/);assert.match(html,/<summary>Observações registradas<\/summary>/);
if(preview){
  assert.match(html,/>Drop<\/span>/);assert.match(html,/>Rest-pause<\/span>/);
}else{
  assert.equal((html.match(/data-work-set-current/g)||[]).length,1);
  assert.match(html,/data-work-set-current><span>3ª<\/span>/);
  assert.equal((html.match(/>3ª<\/span>/g)||[]).length,1);
  assert.doesNotMatch(html,/Última série|>S\d+<\/span>|>Drop<\/span>|>Rest-pause<\/span>/);
}
assert.doesNotMatch(html,/<em>ajuste<\/em>/,'other does not imply adjustment');
assert.equal(JSON.stringify(data),snapshot);
console.log('Training phase labels: warmup, generic other, recorded working, explicit unknown, extensions and original escaped notes preserved without data mutation.');
