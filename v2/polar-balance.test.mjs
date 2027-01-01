// Synthetic calendar, diary, workout and Polar observations. No network.
import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location={search:'?fixture=1'};
const {localDay,readings,shift}=await import('./src/week-model.js');
const {energyBalance,renderWeek}=await import('./src/week-view.js');
const {state}=await import('./src/core.js');
const day=localDay(new Date('2028-01-01T03:00:00Z'));
const before=localDay(new Date('2028-01-01T02:59:59Z'));
const polar=(date,value,other={})=>({
  metric_type:'total_energy_kcal',metric_date:date,flow_date:date,unit:'kcal',value,
  source_family:'polar_flow',source_name:'Polar Flow',source_record_id:'total-'+date,
  confidence:'provider_authenticated_daily',canonical_status:'candidate',
  known_partial:false,report_closed:true,components_summed:false,...other
});
const meal=(entry_date,kcal)=>({entry_id:'meal-'+entry_date,kind:'meal',meal_slot:'lunch',
  entry_date,items:[{food:'Exemplo',grams:450,kcal,protein:65,carbs:180,fat:50}]});
function setup(total,today=day){
  return {owner:'demo',status:{energy:'ready',mealEntries:'ready',nutrition:'ready',total:'ready',active:'ready',workouts:'ready'},
    data:{total,energy:[],nutrition:[],mealEntries:[meal(today,1250),meal(shift(today,-1),2350)],
      active:[polar(today,430,{metric_type:'active_energy_kcal'})],
      workouts:[{workout_date:today,calories_kcal:430,source_record_id:'one'}]}};
}
const net=(store,date=day,today=day)=>energyBalance(store,readings(store,'7',today),{},date);
test('At midnight in São Paulo yesterday accepts only the closed total, today remains independent',()=>{
  assert.equal(before,'2027-12-31');assert.equal(day,'2028-01-01');
  const prior=polar(before,2270,{known_partial:true,report_closed:false});
  const s=setup([prior,polar(day,0,{known_partial:true,report_closed:false})]);
  const open=setup([prior],before);
  assert.equal(net(open,before,before).spent,2270);
  assert.equal(net(s,before).spent,null);
  assert.equal(net(s,before).balance,null);
  s.data.total.push(polar(before,2680));
  const untouched=structuredClone(s);
  assert.equal(net(s,before).eaten,2350);
  assert.equal(net(s,before).spent,2680);
  assert.equal(net(s,before).balance,-330);
  assert.equal(net(s).eaten,1250);
  assert.equal(net(s).spent,null);assert.equal(net(s).balance,null);
  assert.deepEqual(s,untouched);
});
test('No spend from workouts, estimates added together, other sources or mismatched dates',()=>{
  for(const candidate of [{value:0},{value:null},{source_family:'apple_health'},{metric_type:'active_energy_kcal'},
    {flow_date:before},{components_summed:true},{unit:'kJ'},{canonical_status:'held'}]){
    const current=net(setup([polar(day,430,candidate)]));
    assert.equal(current.spent,null);assert.equal(current.balance,null);
  }
  for(const candidate of [{report_closed:false},{report_closed:undefined},{known_partial:true},{is_partial:true}]){
    assert.equal(net(setup([polar(before,1600,candidate)]),before).balance,null);
  }
});
test('Late partial arrivals cannot overwrite a final net, conflicts and failed reads withhold it',()=>{
  const final=polar(before,2190);
  const s=setup([final,{...final,value:1100,known_partial:true,report_closed:false}]);
  assert.equal(net(s,before).balance,160);
  s.data.total.push({...final,value:2500,source_record_id:'other'});
  assert.equal(net(s,before).conflict,true);assert.equal(net(s,before).balance,null);
  s.data.total=[final];s.status.total='error';
  assert.equal(net(s,before).spent,null);assert.equal(net(s,before).balance,null);
  s.status.total='ready';s.status.mealEntries='error';assert.equal(net(s,before).balance,null);
  s.status.mealEntries='ready';s.data.nutrition=[{nutrition_date:before,source:'Other',calories_kcal:1700}];
  assert.equal(net(s,before).balance,null);
});
test('When a valid Polar total arrives today, use only that total and retain yesterday',()=>{
  const s=setup([polar(before,2350),polar(day,1740,{known_partial:true,report_closed:false,flow_sync:day+'T14:05:00-03:00'})]);
  assert.equal(net(s,before).balance,0);
  assert.equal(net(s).balance,-490);assert.equal(net(s).through,'14:05');
  assert.equal(net(s).partial,true);
});
test('Today and historical navigation show the same reconciled result, even outside the current week',()=>{
  const now=localDay(),previous=shift(now,-1),old=shift(now,-18);
  const s=setup([polar(previous,2520),polar(old,2075)],now);
  s.data.mealEntries.push(meal(old,1900));
  s.data.workouts=[];
  state.session={user:{id:s.owner}};state.week=s;state.ui={};
  const home=renderWeek();
  assert.ok(home.includes('data-diary-open="'+previous+'"'));
  assert.ok(home.includes('data-net-date="'+now+'"'));
  assert.match(home,/data-net="spent" class="waiting">Pendente/);
  assert.match(home,/data-net="balance" class="waiting">pendente/i);
  const withUnit=(html,key,amount)=>assert.ok(html.includes('data-net="'+key+'">'+amount+'</span> <small>kcal</small>'));
  const checkUnits=html=>{
    withUnit(html,'intake','2.350');withUnit(html,'spent','2.520');withUnit(html,'balance','−170');
  };
  checkUnits(home);
  state.ui.diaryDay=previous;
  checkUnits(renderWeek());
  s.data.total.unshift(polar(previous,2350));s.data.total.splice(1,1);
  withUnit(renderWeek(),'balance','0');
  s.data.total.shift();
  const pending=renderWeek();
  assert.match(pending,/data-net="spent" class="waiting">Pendente<\/span><\/b>/);
  assert.match(pending,/data-net="balance" class="waiting">Pendente<\/span><\/b>/);
  state.ui.diaryDay=old;
  assert.match(renderWeek(),/data-net="balance">−175/);
});
test('A missing total offers watch sync guidance, never a daily web sign-in or a workout sum',()=>{
  const s=setup([],localDay());s.data.workouts=[];
  state.session={user:{id:s.owner}};state.week=s;state.ui={weekPane:{kind:'metric',id:'today-energy'}};
  const detail=renderWeek().split('class="netSteps">')[1].split('</section>')[0];
  assert.match(detail,/Saldo pendente/);
  assert.match(detail,/app Polar Flow e sincronize o relógio/);
  assert.match(detail,/tenta consultar o Polar a cada 30 minutos/);
  assert.match(detail,/treinos não são somados/);
  assert.doesNotMatch(detail,/https?:|login|430 kcal/);
});
