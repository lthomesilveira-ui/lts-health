import assert from 'node:assert/strict';

globalThis.location={search:'?fixture=1'};
const {renderBodyInterval}=await import('./src/body-interval-view.js');
const status={body:'ready',workouts:'ready',exercises:'ready',sets:'ready'};
const body=(day,fat)=>({measured_at:`2030-01-${day}`,source:'Synthetic',device_name:'Synthetic model',body_fat_pct:fat,skeletal_muscle_mass_kg:30,weight_kg:80});
const render=(venue='Studio A',setOverrides={},day='08',assessments=[body('01',20),body('10',19)])=>{
  const ids=['a','b'], dates=['2030-01-02',`2030-01-${day}`];
  const workouts=ids.map((id,i)=>({source_record_id:id,workout_date:dates[i],is_canonical:true,location:i?venue:'Studio A'}));
  const exercises=ids.map(id=>({source_record_id:'exercise-'+id,workout_source_record_id:id,exercise:'Synthetic lift',machine:'Synthetic equipment',muscle_group:'Quadríceps'}));
  const sets=ids.map((id,i)=>({source_record_id:'set-'+id,exercise_source_record_id:'exercise-'+id,workout_source_record_id:id,phase:'working',weight_unit:'kg',weight:i?120:100,reps_numeric:8,...(i?setOverrides:{})}));
  return renderBodyInterval({body:assessments,workouts,exercises,sets},status,{},'2030-01-15');
};
const progress=/Houve avanço de carga registrada/;
assert.match(render(),progress);
assert.match(render(),/O que os dados indicam/);
assert.match(render(),/não prova ganho de força/);
assert.match(render(),/mesmo exercício, local e rótulo de aparelho/);
for(const miscomparison of [
  render('Studio B'),render(''),render(undefined,{phase:'unknown'}),render(undefined,{phase:'warmup'}),
  render(undefined,{phase:'rest_pause'}),render(undefined,{phase:'drop'}),render(undefined,{technique:'rest_pause'}),
  render(undefined,{weight_is_approximate:true}),render(undefined,{load_basis:'per_side'}),
  render(undefined,{reps_numeric:5}),render(undefined,{},'10')
]){
  assert.doesNotMatch(miscomparison,progress);
  assert.match(miscomparison,/Não há séries de trabalho suficientemente documentadas/);
}
assert.doesNotMatch(render(undefined,{},undefined,[body('01',20)]),/O que os dados indicam/);
const fresh=render(undefined,{},undefined,[body('01',20),body('10',19),body('15',18)]);
assert.match(fresh,/<option value="2030-01-15" selected>/);
assert.match(fresh,/O que os dados indicam/);
console.log('Body interval interpretation: synthetic render and comparison regressions passed.');
