import assert from 'node:assert/strict';
import {readings,shift} from './src/week-model.js';
import {withMeals} from './src/native-meal-model.js';
globalThis.location={search:'?fixture=1'};
const {calendarReport,calendarReportCalendar}=await import('./src/calendar-report-model.js');
const {renderCalendarReport,renderCalendarReportPrint,updateCalendarReportSelection}=await import('./src/calendar-report-view.js');
const {renderCalendarSummaryPrint}=await import('./src/calendar-report-overview.js');
const today='2026-12-22',date=i=>shift(today,i);
const period=(ui={},now=today)=>calendarReportCalendar(ui,now);
const move=(ui,n)=>({...ui,...updateCalendarReportSelection(ui,'step',n,today)});
const latest=period();
assert.deepEqual([latest.bounds.start,latest.bounds.end],['2026-12-15','2026-12-21']);
assert.equal(latest.name,'Últimos 7 dias encerrados');
assert.equal(latest.bounds.includesToday,false);
assert.equal(period({},'2027-01-01T02:59:59Z').bounds.end,'2026-12-30');
assert.equal(period({},'2027-01-01T03:00:00Z').bounds.end,'2026-12-31');
const older=move({},-1);
assert.deepEqual(period(older).bounds,latest.previousBounds);
assert.deepEqual(period(move(older,1)).bounds,latest.bounds);
assert.equal(updateCalendarReportSelection({},'step',1,today),null);
assert.equal(updateCalendarReportSelection(older,'date',today,today),null);
assert.deepEqual(period({calendarReportSelection:'rollingDate',calendarReportDate:today}).bounds,latest.bounds);
const calendar=period({calendarReportSelection:'last'});
assert.equal(calendar.name,'Semana de calendário');
assert.equal(calendar.bounds.start,'2026-12-14');
assert.equal(period({calendarReportMode:'month'}).bounds.start,'2026-11-01');
assert.deepEqual(period(updateCalendarReportSelection({calendarReportMode:'month'},'mode','week',today)).bounds,latest.bounds);

const status=Object.fromEntries(['nutrition','waterEntries','mealEntries','sourceMetrics','metrics','workouts','sets','exercises','labs','treatments','body','polarSessions','nutritionPlans'].map(k=>[k,'ready']));
const nutrition=[[-8,700,70],[-7,900,90],[-6,1000,100],[-4,1100,110],[-2,1200,120],[0,1800,180]].map(([i,calories_kcal,protein_g])=>({
  source_record_id:'n'+i,nutrition_date:date(i),source:'Diário de teste',calories_kcal,protein_g,known_partial:i===-4
}));
const water=[{metric_date:date(-7),metric_type:'dietary_water_ml',unit:'mL',value:1600,source_record_id:'mfp-water:'+date(-7),source_family:'myfitnesspal',source_name:'MyFitnessPal',canonical_status:'canonical',confidence:'user_confirmed'}];
const waterEntries=[{entry_id:'water',entry_date:date(-1),kind:'drink',volume_ml:600}];
const meal=(i)=>({entry_id:'meal'+i,entry_date:date(i),kind:'meal',created_at:date(i)+'T16:00:00Z',items:[{food:'Teste',grams:250,kcal:600,protein:60,fat:20,carbs:50}]});
const mealEntries=[meal(-3),meal(-2)]; // Pending overlap on day -2.
const metric=(key,i,value)=>({metric_type:'dietary_'+key,source_name:'Outro diário',source_family:'test',source_record_id:key+i,metric_date:date(i),unit:key==='protein_g'?'g':'kcal',canonical_status:'canonical',value});
const energy=[metric('energy_kcal',-6,1500)],protein=[metric('protein_g',-6,150)];
const data={nutrition,waterEntries,mealEntries,sourceMetrics:[...water,...energy,...protein]};
const before=structuredClone(data);
const report=calendarReport(withMeals(data),status,{},today);
const home=readings({data:{nutrition,waterEntries,mealEntries,water,energy,protein},status:{...status,water:'ready',energy:'ready',protein:'ready'}},'7',today);
for(const [key,value,count] of [['energy',1000,3],['protein',100,3],['water',1100,2]]){
  const metric=report.metricsByKey[key];
  assert.equal(metric.value,value);
  assert.equal(metric.count,count);
  assert.equal(metric.value,home.metrics[key].value);
  assert.deepEqual(metric.points.filter(p=>p.eligible).map(p=>p.date),home.metrics[key].used.map(p=>p.date));
  assert.equal(metric.coverageAudit.usedDays,count);
  assert.equal(metric.comparison.comparable,false);
}
const html=renderCalendarReport(withMeals(data),status,{},today);
assert.match(html,/data-calendar-metric="energy"[^]*?ltsCalendarMetricValue">1\.000 kcal<\/p>/);
assert.match(html,/data-calendar-metric="protein"[^]*?ltsCalendarMetricValue">100 g<\/p>/);
assert.match(html,/data-report-signal="water"[^]*?<b>1\.100 /);
assert.deepEqual([...html.matchAll(/data-report-plot-date="([^"]+)"/g)].map(x=>x[1]),home.metrics.energy.used.map(p=>p.date));
for(const output of [html,renderCalendarReportPrint(report),renderCalendarSummaryPrint(report)]){
  assert.match(output,/Últimos 7 dias encerrados/);
  assert.doesNotMatch(output,/Semana de segunda a domingo|0\/1 dias?|1\/1 dias?|0\/0 dias?|NaN|undefined/);
}
const current=renderCalendarReport(data,status,{calendarReportSelection:'current'},today);
assert.match(current,/Semana de calendário · parcial/);
assert.doesNotMatch(current,/\b[01]\/1 dias?|0\/0 dias?/);
const explicit=calendarReport(data,status,{calendarReportSources:{energy:'Diário de teste'}},today);
assert.equal(explicit.metricsByKey.energy.source.label,'Diário de teste');
assert.equal(explicit.metricsByKey.energy.sourceSelectionMode,'explicit');
const empty=calendarReport({},status,{},today);
assert.equal(empty.metricsByKey.protein.value,null);
assert.equal(empty.metricsByKey.water.value,null);
assert.equal(calendarReport(data,{...status,mealEntries:'error'},{},today).metricsByKey.energy.readComplete,false);
const failedStatus={...status,sourceMetrics:'error',nutrition:'error',mealEntries:'error',waterEntries:'error'};
const failed=calendarReport(data,failedStatus,{},today);
assert.equal(failed.metricsByKey.protein.value,null);
assert.equal(failed.metricsByKey.protein.coverageUnavailable,true);
const compact=renderCalendarReport(data,failedStatus,{},today).split('class="ltsCalendarFullDetails"')[0];
assert.match(compact,/data-report-coverage="protein"><dt>Proteína<\/dt><dd>Leitura indisponível<\/dd>/);
assert.match(compact,/data-report-coverage="water"><dt>Água<\/dt><dd>Leitura indisponível<\/dd>/);
assert.doesNotMatch(compact,/data-report-signal="water"|Fonte indisponível/);
assert.deepEqual(data,before);
console.log('Closed week: local midnight, equal diary means, overlaps, gaps, history, explicit calendar, coverage, both print views and read-only data passed.');
