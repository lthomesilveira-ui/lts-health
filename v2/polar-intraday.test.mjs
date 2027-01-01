import {test} from 'node:test';
import assert from 'node:assert/strict';
import {currentPolarTotals,dailyPoints,shift} from './src/week-model.js';
const today='2027-06-18',tomorrow=shift(today,1);
const sample=(time,value)=>({source_record_id:'polar_flow:intraday_energy_kcal:'+today+'T'+time,
  metric_type:'polar_intraday_energy_kcal',metric_date:today,value,source_family:'polar_flow',
  flow_date:today,unit:'kcal',canonical_status:'candidate',confidence:'authenticated_provider_daily_report',
  source_name:'Polar Flow',known_partial:true,report_closed:false,components_summed:false});
const first=sample('09:33:00',700),second=sample('15:15:00',1350);
function point(rows,day=today){
 return dailyPoints('total',{data:{total:currentPolarTotals(rows,day)}},day).get(today);
}
test('Multiple samples are never added or closed by midnight, and backups keep their original rows',()=>{
 const data=[second,first],copy=structuredClone(data);
 assert.equal(point(data).value,1350);
 assert.equal(point(data).partial,true);
 assert.equal(point(data,tomorrow),undefined);
 assert.deepEqual(data,copy);
 const closed={...first,metric_type:'total_energy_kcal',source_record_id:'polar_flow:activity_day:total_energy_kcal:'+today,
   value:2030,known_partial:false,report_closed:true};
 assert.equal(point([...data,closed],tomorrow).value,2030);
 assert.equal(point([...data,closed],tomorrow).partial,false);
 assert.equal(point([...data,closed,{...closed,source_record_id:'other',value:2040}],tomorrow).ambiguous,true);
});
test('A reading must be positive, authenticated, dated and explicitly partial',()=>{
 for(const change of [{value:0},{flow_date:tomorrow},{source_family:'other'},{source_record_id:'workout'},
     {confidence:'user_confirmed'},{report_closed:true},{components_summed:true},{known_partial:false}]){
   assert.equal(point([{...second,...change}]),undefined);
 }
});
