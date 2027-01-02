import assert from 'node:assert/strict';
globalThis.location={search:'?fixture=1'};
const {weeklyStory,renderWeeklyStory}=await import('./src/calendar-report-story.js');
const {renderCalendarReport,printCalendarReport,shareWeeklyStory}=await import('./src/calendar-report-view.js');
const {diaryReadings}=await import('./src/week-model.js');
const {storyText}=await import('./src/calendar-report-sharing.js');

const ready=Object.fromEntries('nutrition waterEntries mealEntries sourceMetrics metrics workouts sets exercises labs treatments body polarSessions nutritionPlans goals'.split(' ').map(k=>[k,'ready']));
const today='2031-03-14';
const day=d=>'2031-03-'+String(d).padStart(2,'0');
const nutrition=Array.from({length:9},(_,i)=>({
  source_record_id:'row'+i,nutrition_date:day(i+6),source:'Teste',
  calories_kcal:i===8?9000:1973,protein_g:i===8?400:114,known_partial:i===2
}));
const workout={source_record_id:'session',is_canonical:true,workout_date:day(10),workout_type:'Teste',source:'Teste'};
const data={nutrition,goals:[{effective_from:'2030-01-01',protein_g:125.3}],
  workouts:[workout,{...workout},{...workout,workout_date:today,source_record_id:'today'}],sets:[],exercises:[],
  sourceMetrics:[{metric_date:day(12),unit:'h',metric_type:'sleep_duration_h',canonical_status:'canonical',source_name:'Teste',value:6.9,source_record_id:'sleep'}],
  waterEntries:[{entry_id:'drink',kind:'drink',entry_date:day(8),volume_ml:600}]};
const before=structuredClone(data),story=weeklyStory(data,ready,today);
const text=s=>s.lines.map(l=>l.before+(l.value||'')+(l.after||'')+(l.coverage?' · '+l.coverage:''));
const [training,energy,protein,water,sleep]=text(story);
assert.deepEqual([story.start,story.end],[day(7),day(13)]);
assert.equal(story.lines.length,5);
assert.equal(diaryReadings(data,ready,'7',today).metrics.protein.count,6);
assert.match(training,/1 treino em 1 dia/);
assert.match(energy,/1\.973 kcal por dia.*6 de 7/);
assert.match(protein,/114 g por dia, abaixo da meta de 125 g.*6 de 7/);
assert.match(water,/600 mL por dia.*1 de 7/);
assert.match(sleep,/6 h 54 min.*1 de 7/);
assert.match(text(weeklyStory({...data,goals:[{effective_from:day(1),protein_g:114.4}]},ready,today))[2],/perto da meta/);
assert.doesNotMatch(text(weeklyStory({...data,goals:[{effective_from:today,protein_g:160}]},ready,today))[2],/meta|abaixo|acima/);
assert.doesNotMatch(text(weeklyStory({...data,nutrition:nutrition.slice(0,5)},ready,today))[2],/meta|abaixo|acima/);
assert.doesNotMatch(text(weeklyStory(data,{...ready,mealEntries:'error'},today))[2],/114|abaixo|acima/);
const empty=renderWeeklyStory(weeklyStory({},ready,today));
assert.equal((empty.match(/data-route=/g)||[]).length,5);
assert.doesNotMatch(empty,/NaN|undefined|0 de 7|0 kcal|0 treino/);
const monthly={calendarReportMode:'month'};
const report=renderCalendarReport(data,ready,monthly,today);
const [face,details]=report.split('data-disclosure="report-reading-depth"');
assert.match(face,/ltsReportHeading[\s\S]*data-period-summary/);
assert.doesNotMatch(face,/data-report-kpi=/);
assert.equal((face.match(/data-report-coverage=/g)||[]).length,3);
assert.match(face,/data-trends-window="1m"/);
assert.doesNotMatch(face,/data-weekly-story/);
assert.match(details,/Ver detalhes do período[\s\S]*data-weekly-story/);
assert.equal((report.match(/data-story-line/g)||[]).length,5);
assert.match(report,/07\/03\/2031 a 13\/03\/2031/);
assert.match(report,/<details class="ltsCalendarFullDetails" data-disclosure="calendar-full">/);
assert.match(report,/data-calendar-print="story"/);
assert.match(report,/data-calendar-print="summary"/);
assert.match(report,/data-calendar-print="full"/);
assert.doesNotMatch(report,/<table[\s\S]*?<details class="ltsCalendarFullDetails"/);

// No real browser service or clipboard. A dismissed share sheet is final.
const manual={focus(){},select(){}},status={};
const root={
  querySelector:key=>key==='[data-story-status]'?status:key==='[data-story-copy]'?manual:{textContent:story.period},
  querySelectorAll:()=>text(story).map(textContent=>({textContent}))
};
const button={dataset:{storyShare:'native'},closest:()=>root};
const shared=storyText(root);
assert.deepEqual(shared.split('\n').slice(1),text(story));
let copied=null;
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{
  share:async contents=>{assert.deepEqual(contents,{text:shared});throw {name:'AbortError'};},
  clipboard:{writeText:async value=>{copied=value;}}
}});
await shareWeeklyStory(button);
assert.equal(copied,null);
assert.equal(manual.hidden,true);
assert.equal(button.disabled,false);
button.dataset.storyShare='copy';
await shareWeeklyStory(button);
assert.equal(copied,shared);
delete navigator.clipboard;
await shareWeeklyStory(button);
assert.equal(manual.value,shared);
assert.equal(manual.hidden,false);

let paper=null,cleanup=null;
globalThis.document={title:'Original',body:{classList:{add(){},remove(){}},appendChild(el){paper=el;}},createElement(){return {remove(){paper=null;}};}};
globalThis.window={print(){},addEventListener(name,fn){if(name==='afterprint')cleanup=fn;},removeEventListener(){}};
for(const [options,expected] of [[{story:true},'ltsWeeklyPaper'],[{summary:true},'ltsCalendarSummaryDocument'],[{},'ltsCalendarPrintDocument']]){
  assert.equal(printCalendarReport(data,ready,monthly,today,options),true);
  assert.equal(paper.id,'calendarPrintRoot');
  assert.match(paper.innerHTML,new RegExp(expected));
  assert.doesNotMatch(paper.innerHTML,/<button|<details|<textarea|<input/);
  if(options.story){
    assert.equal((paper.innerHTML.match(/data-story-line/g)||[]).length,5);
    assert.match(document.title,/2031-03-07 a 2031-03-13/);
  }else assert.match(document.title,/mensal/);
  cleanup();
  assert.equal(document.title,'Original');
  assert.equal(paper,null);
}
assert.deepEqual(data,before);
console.log('Weekly story: closed dates, canonical diary and sessions, targets, missing data, copy/share mocks, independent print modes and cleanup passed.');
