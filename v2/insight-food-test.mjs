import assert from 'node:assert/strict';
import test from 'node:test';
import {foodInsights,dailyFoodInsights} from './src/insight-food.js';
import {shift} from './src/week-model.js';

const today='2031-01-19';
const ago=i=>shift(today,-i);
const food=(nutrition_date,calories_kcal,protein_g,source='MyFitnessPal')=>({
  source_record_id:'test-food-'+nutrition_date,source,nutrition_date,calories_kcal,protein_g
});
const active=(metric_date,value)=>({
  source_record_id:'test-active-'+metric_date,metric_date,value,unit:'kcal',metric_type:'active_energy_kcal',
  source_family:'watch',source_name:'Aparelho A',canonical_status:'canonical'
});
const session=(i,id)=>({workout_date:ago(i),is_canonical:true,source_record_id:id,record_status:'confirmed'});
function fixture(){
  const nutrition=Array.from({length:14},(_,i)=>food(ago(i+1),i<7?2400:3000,i<7?120:200));
  const data={nutrition,mealEntries:[],body:[{measured_at:ago(10),bmr_kcal:2100}],sourceMetrics:nutrition.map(x=>active(x.nutrition_date,600)),
    workouts:[session(2,'first'),session(2,'first'),session(6,'second'),session(0,'today'),session(9,'previous'),
      {...session(1,'other'),is_canonical:false},{...session(2,'invalid'),record_status:'quarantined'}]};
  return {data,status:Object.fromEntries(Object.keys(data).map(k=>[k,'ready']))};
}
function results({data,status}){
  return Object.fromEntries(foodInsights(data,status,today).map(i=>[i.id,i]));
}
test('Two matched weeks use within-day records and current calorie mix, exclude today and duplicate or quarantined sessions',()=>{
  const s=fixture();
  s.data.nutrition.push(food(today,400,9),food(shift(today,1),400,9));
  const initial=structuredClone(s);
  const {density:d,balance:b}=results(s);
  assert.match(d.sample,/14 dias · 2 treinos/);
  assert.match(d.headline,/40%/);assert.match(d.headline,/20%/);assert.match(d.headline,/40 g/);
  assert.match(d.details.join(' '),/160 g/);assert.match(d.details.join(' '),/120 g/);
  assert.equal(d.period,'05/01 a 18/01/2031');
  assert.equal(b.confidence,'Baixa');assert.match(b.headline,/300 kcal.*abaixo/);
  assert.match(b.details.join(' '),/2\.700 kcal/);
  assert.deepEqual(s,initial);
  const week={data:{...s.data,energy:[],protein:[],active:s.data.sourceMetrics},status:{...s.status,energy:'ready',protein:'ready',active:'ready'}};
  assert.deepEqual(dailyFoodInsights(week,today),[d,b]);
});
test('Proportional change and more protein per calorie do not produce a shortfall',()=>{
  const s=fixture();
  for(const row of s.data.nutrition.slice(0,7))row.protein_g=160;
  assert.match(results(s).density.headline,/acompanhou/);
  for(const row of s.data.nutrition.slice(0,7))row.protein_g=190;
  assert.match(results(s).density.headline,/30 g.*mais/);
});
test('Exclude conflicts, unmatched sources and known partials instead of adding zeros or switching source',()=>{
  const s=fixture();s.data.nutrition[0].known_partial=true;
  s.data.nutrition.push(food(ago(9),1700,180));
  assert.match(results(s).density.sample,/10 dias/);
  s.data.nutrition[2].source='Another app';
  assert.ok(results(s).density.empty);
  s.status.nutrition='error';
  assert.ok(results(s).balance.empty);
  s.status.nutrition='ready';s.status.sourceMetrics='loading';
  assert.ok(Object.values(results(s)).every(row=>row.empty&&row.action));
});
test('Projected meal totals never double a native meal. Await explicit source reconciliation on overlaps',()=>{
  const s=fixture();
  for(let i=1;i<=3;i++){
    s.data.nutrition.push({...food(ago(i),900,80,'LTS Health'),source_record_id:'native-food:'+ago(i)});
    s.data.mealEntries.push({entry_date:ago(i),entry_id:'meal'+i,kind:'meal',items:[]});
  }
  assert.ok(results(s).density.empty);assert.ok(results(s).balance.empty);
  for(let i=1;i<=3;i++)s.data.mealEntries.push({entry_date:ago(i),entry_id:'decision'+i,kind:'use_imported'});
  assert.match(results(s).density.sample,/14 dias/);assert.match(results(s).balance.headline,/300 kcal/);
});
test('Energy pairing never borrows future, stale or conflicting estimates, active calories are counted once',()=>{
  const s=fixture();
  s.data.body.push({measured_at:ago(3),bmr_kcal:2000});
  s.data.sourceMetrics.push({...active(ago(2),2600),metric_type:'total_energy_kcal'});
  assert.match(results(s).balance.headline,/257 kcal/);
  s.data.body.push({measured_at:ago(3),bmr_kcal:2050});
  assert.ok(results(s).balance.empty);
  s.data.body=[{measured_at:ago(95),bmr_kcal:1900},{measured_at:ago(1),bmr_kcal:1700}];
  assert.ok(results(s).balance.empty);
  s.data.body=[{measured_at:ago(10),bmr_kcal:2100}];
  s.data.sourceMetrics[0].source_name='Aparelho B';
  assert.ok(results(s).balance.empty);
  s.data.sourceMetrics[0].known_partial=true;
  assert.match(results(s).balance.sample,/6 dias/);
  s.status.body='error';assert.ok(results(s).balance.empty);
});
test('Personal seasonality uses matched dates across eight years and rejects sparse or unrelated records',()=>{
  const s=fixture();s.data.nutrition=[];
  for(let year=2022;year<=2031;year++){
    for(let i=1;i<=19;i++){
      if(year===2026&&i>3)continue;
      const source=year===2024?'Outro':'MyFitnessPal export';
      const old=year===2022||i===19?450:130;
      s.data.nutrition.push(food(year+'-01-'+String(i).padStart(2,'0'),2400,year===2031?145:old,source));
    }
  }
  const {season}=results(s);
  assert.match(season.sample,/6 anos anteriores/);
  assert.match(season.headline,/145 g.*acima.*130 g/);
  assert.doesNotMatch(season.details.join(' '),/2022|2026|2024/);
  const without=s.data.nutrition.filter(x=>x.nutrition_date>='2030-01-01');
  s.data.nutrition=without;assert.ok(results(s).season.empty);
});
test('Non-overlapping blocks separate next-week logging from current pauses and protein intake',()=>{
  const s=fixture();s.data.nutrition=[];
  for(let i=1;i<=14*24;i++){
    const block=Math.floor((i-1)/14),day=(i-1)%14;
    if(block%2===0&&(day===10||day===2&&block<8))continue;
    s.data.nutrition.push(food(ago(i),2100,block%2===0?120:150));
  }
  const g=results(s).gaps;
  assert.match(g.headline,/4 de 12.*0 de 12/);
  assert.match(g.details.join(' '),/120 g.*150 g/);
  assert.match(g.period,/2030.*2031/);
  for(const row of s.data.nutrition)row.known_partial=true;
  assert.ok(results(s).gaps.empty);
});
test('Negative halves round symmetrically at the final step, with no fictitious target',()=>{
  const s=fixture();
  for(const row of s.data.nutrition.slice(0,7))row.protein_g=119.5;
  s.data.body[0].bmr_kcal=2100.5;
  const {density,balance}=results(s);
  assert.match(density.headline,/41 g\/dia a menos/);
  assert.ok(density.headline.length<=100);
  assert.match(balance.headline,/301 kcal/);
  assert.doesNotMatch(density.headline+balance.headline,/meta|déficit real/i);
});
test('Training-day means refer to distinct days, not sets, and vanish on an unavailable training feed',()=>{
  const s=fixture();
  s.data.nutrition[1].protein_g=80;s.data.nutrition[5].protein_g=90;
  s.data.workouts.push(session(2,'later'));
  const d=results(s).density;
  assert.match(d.sample,/3 treinos/);
  assert.match(d.details.join(' '),/85 g por dia nos 2 dias com treino e 120 g nos 5 dias sem treino registrado/);
  s.status.workouts='error';
  assert.doesNotMatch(results(s).density.details.join(' '),/treino/);
});
test('Only known MyFitnessPal labels match older exports. Week-to-week comparisons keep exact source checks',()=>{
  const s=fixture();
  s.data.nutrition=[];
  for(let i=1;i<=18;i++){
    const day=ago(i);
    for(const [metric_type,unit,value] of [['dietary_energy_kcal','kcal',2200],['dietary_protein_g','g',150]]){
      s.data.sourceMetrics.push({source_name:'Apple Saúde · MyFitnessPal',source_family:'myfitnesspal',source_record_id:metric_type+day,
        metric_date:day,metric_type,unit,value,canonical_status:'canonical'});
    }
    for(const year of [2023,2024])s.data.nutrition.push(food(year+day.slice(4),2100,130,'MyFitnessPal export'));
  }
  assert.match(results(s).season.headline,/150 g.*130 g/);
  assert.ok(!results(s).density.empty);
  for(const row of s.data.sourceMetrics.filter(x=>x.metric_date<ago(7)))row.source_name='MyFitnessPal export';
  assert.ok(results(s).density.empty);
  for(const alias of ['MyFitnessPal · fornecedor externo','Terceiro | MyFitnessPal','Apple Saúde']){
    for(const row of s.data.nutrition)row.source=alias;
    assert.ok(results(s).season.empty);
  }
});
const reported=(day,value)=>({...active(day,value),source_record_id:'test-total-'+day,
  source_name:'Polar Flow · total diário informado',source_family:'polar',metric_type:'total_energy_kcal'});
test('An independent total is checked only on shared days and is never added to activity',()=>{
  const s=fixture();
  s.data.sourceMetrics[0].value=1300;
  for(let i=2;i<=7;i++)s.data.sourceMetrics.push(reported(ago(i),2100));
  s.data.sourceMetrics.push(reported(today,5000),reported(ago(8),5000),{...reported(ago(1),5000),known_partial:true});
  const b=results(s).balance;
  assert.match(b.headline,/600 kcal.*incerto/);
  assert.match(b.sample,/7 dias · 6 dias com gasto total/);
  assert.match(b.details[0],/2\.800 kcal/);
  assert.match(b.details[1],/Polar.*2\.100 kcal.*2\.700 kcal nos mesmos dias/);
  const week={data:{...s.data,energy:[],protein:[],active:s.data.sourceMetrics,total:s.data.sourceMetrics},
    status:{...s.status,energy:'ready',protein:'ready',active:'ready',total:'ready'}};
  assert.deepEqual(dailyFoodInsights(week,today)[1],b);
  week.status.total='error';
  assert.doesNotMatch(dailyFoodInsights(week,today)[1].details.join(' '),/Polar/);
});
test('An extreme difference carries uncertainty even if the independent total is missing or similar',()=>{
  const s=fixture();
  for(const row of s.data.sourceMetrics)row.value=2000;
  for(let i=0;i<=1;i++){
    const b=results(s).balance;
    assert.match(b.headline,/1\.700 kcal.*confiar/);
    assert.match(b.action,/peso/);
    assert.equal(b.confidence,'Baixa');
    assert.doesNotMatch(b.headline,/déficit|perda|ganho/);
    for(let j=1;j<=7;j++)s.data.sourceMetrics.push(reported(ago(j),4050));
  }
});
test('a single total cannot overturn a whole week of balance estimates',()=>{
  const s=fixture();
  s.data.sourceMetrics.push(reported(ago(1),800));
  assert.doesNotMatch(results(s).balance.headline,/estimativas de gasto diferem/);
});
test('a completely silent following week counts as a logging gap, never as zero protein',()=>{
  const s=fixture();s.data.nutrition=[];
  for(let i=1;i<=14*24;i++){
    const block=Math.floor((i-1)/14),day=(i-1)%14;
    if(block%2===0&&(day===10||day<7&&block<8))continue;
    s.data.nutrition.push(food(ago(i),2100,block%2===0?120:150));
  }
  const g=results(s).gaps;
  assert.match(g.headline,/4 de 12.*0 de 12/);
  assert.match(g.details.join(' '),/120 g.*150 g/);
});
