import {sb,state,fixtureMode} from './core.js';
import {localHealthDay} from './health-context.js';
import {protocolChecklist,protocolKey,singleSlot} from './protocol-dates.js';
import {documentedTreatmentStatus,selectPlanRecord} from './documented-training-plan.js';

const owner=()=>state.session?.user?.id;
const available=()=>['treatments','regimens','protocolIntervals','treatmentStatuses'].every(key=>
  state.domainStatus[key]==='ready'&&Array.isArray(state.data[key])&&!state.errors?.[key]);
let busy=false,notice=null;

export function currentChecklist(today){
  const current=selectPlanRecord(state.data.treatmentStatuses,state.domainStatus.treatmentStatuses,today,'patient_status',documentedTreatmentStatus);
  const ready=available()&&['empty','ready'].includes(current.state);
  return {...protocolChecklist(state.data,state.domainStatus,today,current.value),
    ready,busy,message:notice?.owner===owner()&&notice?.date===today?notice.text:''};
}

async function recordId(ownerId,date,key){
  const bytes=new TextEncoder().encode(JSON.stringify([ownerId,date,key]));
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return 'lts-application:'+date+':'+Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
}

// One owner-confirmed item on the local calendar day, never an automated
// conversion of an estimate. This path cannot change a previous record.
export async function handleProtocolRegistration(button,refresh,render){
  if(!button||button.disabled||busy||fixtureMode||!owner()||state.route!=='tratamentos')return;
  const user=owner(),date=localHealthDay(),key=button.dataset.registerProtocol;
  const status=state.domainStatus;
  const current=()=>owner()===user&&state.route==='tratamentos'&&!state.loading&&status===state.domainStatus&&
    date===localHealthDay()&&date===button.dataset.protocolDay;
  const candidate=()=>{
    if(!current()||!available())return null;
    const model=currentChecklist(date);
    return model.ready&&model.items.find(item=>item.key===key&&item.eligible&&!item.done&&
      (item.expected||button.dataset.protocolManual==='true'));
  };
  const report=text=>{notice={owner:user,date,text};};
  const item=candidate();
  if(!item){report('A lista mudou. Confira os registros de hoje.');render();return;}
  busy=true;button.disabled=true;notice=null;
  render();
  try{
    const source_record_id=await recordId(user,date,key);
    if(!current())return;
    // Recheck every origin for this account and day. A truncated or failed
    // response is not proof that an existing registration is absent.
    const {data,error,count}=await sb.from('health_medication_events')
      .select('source_record_id,medication,event_type,local_time:source_payload->>local_time',{count:'exact'})
      .eq('user_id',user).eq('event_date',date).limit(1000);
    if(error||!Array.isArray(data)||!Number.isSafeInteger(count)||count!==data.length||
      data.some(row=>!protocolKey(row?.medication)||!row?.event_type))throw Error('unavailable');
    const matching=data.filter(row=>protocolKey(row.medication)===key);
    const latest=candidate();
    if(!latest||latest.name!==item.name||!singleSlot(matching)||matching.some(row=>row.event_type!=='scheduled')||
      (item.expected==='scheduled')!==matching.some(row=>row.event_type==='scheduled')){
      report('A lista mudou. Confira os registros de hoje.');
    }else{
      const result=await sb.from('health_medication_events').insert({
        user_id:user,source_record_id,event_date:date,medication:item.name,
        event_type:'application',source:'LTS Health',confidence:'high'
      });
      if(!Object.hasOwn(result,'error')||result.error&&result.error.code!=='23505')throw Error('write');
      report(result.error?'Há um registro para este item. Confira o histórico.':'Registro salvo para hoje.');
    }
    if(owner()===user)await refresh();
  }catch{
    if(owner()===user)report('Não foi possível confirmar o registro. Atualize a lista antes de tentar de novo.');
  }finally{
    busy=false;
    if(owner()===user)render();
  }
}
