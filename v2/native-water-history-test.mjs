import assert from 'node:assert/strict';
import {readings,localDay} from './src/week-model.js';

// In-memory Supabase transport. No network, secrets or real account writes.
let posts=0;
const saved=new Map(),owner='synthetic-owner';
const fake={from(table){
 const filters={};
 return {
   select(){return this;},order(){return this;},range(){return this;},eq(k,v){filters[k]=v;return this;},
   then(ok){
    if(table==='health_water_diary'){
     assert.deepEqual(filters,{user_id:owner,scope:'live'});
     return ok({data:[...saved.values()]});
    }
    if(table==='health_meal_diary')assert.equal(filters.user_id,owner);
    return ok({data:[]});
   },
   upsert(row,options){
    assert.equal(table,'health_water_diary');
    assert.deepEqual(options,{onConflict:'user_id,scope,entry_id',ignoreDuplicates:true});
    assert.equal(row.user_id,owner);
    return {async abortSignal(){
     posts++;
     await new Promise(resolve=>setTimeout(resolve,10));
     if(!saved.has(row.entry_id))saved.set(row.entry_id,{...row,created_at:new Date().toISOString()});
     return {error:null};
    }};
   }
 };
}};
globalThis.window={supabase:{createClient:()=>fake}};
globalThis.location={search:''};
const {state}=await import('./src/core.js');
const {waterAction,waterUi}=await import('./src/native-water.js');
const {renderWeek}=await import('./src/week-view.js');
const {ensureRouteData,renderWithDiaries}=await import('./src/diary-history.js');
const {hydrationSummary,usefulReports}=await import('./src/reports-model.js');
const {integratedReview}=await import('./src/integrated-review.js');
const {calendarReport}=await import('./src/calendar-report-model.js');
const {homePeriodModel}=await import('./src/home-period-model.js');
const {renderProductNutrition}=await import('./src/nutrition-product.js');
const {renderUsefulReports}=await import('./src/reports-screen.js');

state.session={user:{id:owner}};
state.route='hoje';
state.week={owner,data:{},readAt:{},status:{waterEntries:'ready',nutrition:'error',water:'error'}};
function reload(){
 state.week.data.waterEntries=[...saved.values()];
 return new Promise(()=>{}); // A stalled import must never hold the water lock.
}
const tap=()=>waterAction('add','250',()=>{},reload);
assert.match(renderWeek(),/data-water-value="250"\s*>/);
const first=tap();
assert.match(renderWeek(),/data-water-value="250"\s+disabled/);
await Promise.all([first,tap()]);
assert.equal(posts,1);assert.equal(saved.size,1);
assert.equal(waterUi().busy,false);
for(const [nutrition,water] of [['ready','error'],['error','ready'],['error','error'],['loading','error']]){
 Object.assign(state.week.status,{nutrition,water});
 const output=renderWeek();
 assert.match(output,/data-water-partial[^>]*>Total parcial/);
 assert.match(output,/250 mL<\/strong>/);
 assert.match(output,/data-water-value="250"\s*>/);
 assert.equal(readings(state.week).metrics.water.today.value,250);
}
state.week.status.nutrition='ready';state.week.status.water='ready';
assert.doesNotMatch(renderWeek(),/data-water-partial/);
state.route='nutricao';
await ensureRouteData(state.route);
assert.equal(state.data.waterEntries.length,1);
assert.match(renderWithDiaries(renderProductNutrition),/250 mL/);
state.route='analise';
await ensureRouteData(state.route);
assert.match(renderWithDiaries(renderUsefulReports),/250 mL/);
assert.equal(posts,1);

const date='2026-12-15',today='2026-12-16',bounds={start:'2026-12-14',end:today};
const event=(entry_id,kind='drink',volume_ml=250)=>({entry_id,entry_date:date,kind,volume_ml,created_at:date+'T10:00:00Z'});
const water={source_record_id:'mfp-water:'+date,metric_type:'dietary_water_ml',metric_date:date,source_name:'MyFitnessPal',source_family:'myfitnesspal',canonical_status:'canonical',confidence:'account_authenticated_export',unit:'mL',value:1800};
const status={waterEntries:'ready',nutrition:'ready',sourceMetrics:'ready'};
for(const [choice,expected] of [[null,null],['use_manual',750],['use_imported',1800]]){
 const waterEntries=[event('a'),event('a'),event('b','drink',500)];
 if(choice)waterEntries.push(event('z',choice,0));
 const data={waterEntries,nutrition:[],sourceMetrics:[water,water]};
 const input=JSON.stringify(data);
 const report=hydrationSummary(data,status,bounds);
 assert.equal(report.mean,expected);assert.equal(report.days,choice?1:0);
 assert.equal(report.conflicts.length,choice?0:1);
 assert.equal(integratedReview(data,status,bounds,{},today).water.mean,expected);
 assert.equal(usefulReports(data,status,{analysisPeriod:'all'},today).hydration.mean,expected);
 const metric=calendarReport(data,status,{calendarReportSelection:'current'},today).metricsByKey.water;
 assert.equal(metric.value,expected);assert.equal(metric.count,choice?1:0);
 assert.equal(homePeriodModel(data,status,'all',{},today).water.mean,expected);
 assert.equal(readings({data:{...data,water:data.sourceMetrics},status:{...status,water:'ready'}},'7',today).metrics.water.value,expected);
 assert.equal(JSON.stringify(data),input);
}
const partial={...status,nutrition:'error',sourceMetrics:'error'};
const native={waterEntries:[event('a')],sourceMetrics:[water]};
assert.equal(hydrationSummary(native,partial,bounds).partial,true);
assert.equal(hydrationSummary(native,partial,bounds).rows[0].value,250);
assert.equal(calendarReport(native,partial,{calendarReportSelection:'current'},today).metricsByKey.water.value,null);
assert.equal(hydrationSummary({...native,waterEntries:[...native.waterEntries,event('z','use_imported',0)]},partial,bounds).rows.length,0);
assert.equal(hydrationSummary({...native,waterEntries:[event('a','drink',0)]},status,bounds).mean,1800);
assert.equal(hydrationSummary({...native,waterEntries:[],sourceMetrics:[]},status,bounds).mean,null);
assert.equal([...saved.values()][0].entry_date,localDay());
console.log('Native water +250: one delayed write under double tap, partial reads, source reconciliation, replay, reload, reports, nutrition, calendar and gaps passed.');

const previousDate='2026-12-14',previousImport={...water,metric_date:previousDate,source_record_id:'mfp-water:'+previousDate};
const mixed={waterEntries:[event('a','drink',500),event('z','use_manual',0)],sourceMetrics:[previousImport,water]};
const calendar=calendarReport(mixed,status,{calendarReportSelection:'current'},today);
const mixedMetric=calendar.metricsByKey.water;
assert.equal(mixedMetric.count,2);
assert.equal(mixedMetric.value,1150);
assert.equal(mixedMetric.comparison.comparable,false);
assert.deepEqual(mixedMetric.points.filter(p=>p.value!=null).map(p=>[p.date,p.value,p.dailySource]),[[previousDate,1800,'MyFitnessPal'],[date,500,'LTS Health']]);
assert.equal(mixedMetric.coverageAudit.receivedDays,2);
assert.equal(mixedMetric.coverageAudit.multipleSourceDays,0);
const review=integratedReview(mixed,status,bounds,{},today).water;
assert.equal(review.mean,1150);
assert.equal(review.closedRows.length,2);
assert.equal(hydrationSummary(mixed,status,bounds).mean,1150);
assert.equal(homePeriodModel(mixed,status,'30',{},today).water.mean,1150);
assert.equal(integratedReview(mixed,status,bounds,{reviewWaterSource:'myfitnesspal'},today).water.mean,1800);
assert.equal(integratedReview(mixed,status,bounds,{reviewWaterSource:'lts health'},today).water.mean,500);
console.log('Mixed sources: 1,800 mL imported + next day 500 mL native yields 1,150 mL over two dates. Competing import excluded. Origins and individual filters preserved.');

// A selected historical source has no authority over a current native total.
const {renderHealthDashboard}=await import('./src/health-dashboard.js');
const liveDate=localDay();
const current={...mixed,waterEntries:[{...event('new','drink',700),entry_date:liveDate}],nutrition:[]};
const currentCard=status=>renderHealthDashboard(current,status,{dashboardPeriod:'7'},liveDate)
 .match(/<dl class="healthCurrentReadings"[^>]*>\s*(<div>.*?<\/div>)/)?.[1];
assert.match(currentCard(status),/700 mL/);
const failed={...status,waterEntries:'error'};
assert.match(currentCard(failed),/Indisponível.*Recarregar água/);
assert.doesNotMatch(currentCard(failed),/Sem registro|700 mL/);
assert.equal(hydrationSummary(current,failed,bounds).available,false);
assert.equal(hydrationSummary(current,failed,bounds).mean,null);
assert.equal(posts,1);
console.log('Current dashboard uses native water independently of the historical source. Failed refresh is never an empty diary.');
