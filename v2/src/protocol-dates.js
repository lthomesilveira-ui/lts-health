import {planDay} from './documented-training-plan.js';
import {shift} from './week-model.js';

// Reduce the protocol-only read to exact day intervals. Never accept fragments
// of instructions, recurring weekdays, free-form cycles or ambiguous schedules.
export function intervalRecord(row){
  const text=String(row.frequency_raw??'').toLowerCase().trim().replace(/\s+/g,' ');
  const fixed={'semanal':7,'semanalmente':7,'uma vez por semana':7,'1 vez por semana':7,'1x por semana':7,
    'a cada semana':7,'diária':1,'diário':1,'uma vez ao dia':1};
  const unit=/^a cada ([1-9]\d{0,2}) (dias?|semanas?)$/.exec(text);
  const days=Object.hasOwn(fixed,text)?fixed[text]:unit?Number(unit[1])*(unit[2].startsWith('semana')?7:1):null;
  return {id:row.source_record_id,days,unknown:!!text&&!days,through:row.reported_through||null};
}

export function protocolDates(name,events,regimens,intervals,today){
  const rows=events.filter(row=>row.medication===name&&planDay(row.event_date));
  const last=rows.filter(r=>r.event_type==='application'&&r.event_date<=today).map(r=>r.event_date).sort().at(-1);
  const scheduled=rows.filter(r=>r.event_type==='scheduled'&&r.event_date>=today&&(!last||r.event_date>last)).map(r=>r.event_date).sort()[0];
  if(scheduled)return {last,next:scheduled,kind:'scheduled'};
  const missing=reason=>({last,reason});
  if(!last)return missing('Sem aplicação registrada para calcular a data.');
  if(!intervals)return missing('A frequência do protocolo não carregou.');
  const documented=regimens.filter(r=>r.medication===name&&(!r.document_date||planDay(r.document_date)&&r.document_date<=today));
  const latest=docDate=>documented.filter(r=>(r.document_date||'')===docDate);
  const current=latest(documented.map(r=>r.document_date||'').sort().at(-1));
  if(current.length!==1)return missing('Sem protocolo único para calcular a data.');
  const regimen=current[0],entry=intervals.find(i=>i.id===regimen.source_record_id);
  if(!entry||entry.unknown)return missing('Frequência ausente ou imprecisa.');
  if((regimen.recorded_status&&!['user_reported_current_protocol','documented_current_use_prescription_text_review'].includes(regimen.recorded_status))||
    (regimen.start_date&&(!planDay(regimen.start_date)||regimen.start_date>last))||
    (regimen.document_date&&regimen.document_date>last))return missing('Sem aplicação confirmada para este protocolo.');
  // A later statement of continued use may omit cadence. Only carry forward
  // a single agreed documented interval, corroborated by the latest two dates.
  let days=entry.days;
  if(!days&&regimen.recorded_status==='user_reported_current_protocol'){
    const prior=intervals.filter(i=>documented.some(r=>r.source_record_id===i.id&&r!==regimen));
    const agreed=[...new Set(prior.map(i=>i.days).filter(Boolean))];
    const previous=rows.filter(r=>r.event_type==='application'&&r.event_date<last).map(r=>r.event_date).sort().at(-1);
    if(!prior.some(i=>i.unknown)&&agreed.length===1&&previous&&shift(previous,agreed[0])===last)days=agreed[0];
  }
  if(!days)return missing('Sem intervalo documentado e compatível.');
  const next=shift(last,days);
  if(entry.through&&(!planDay(entry.through)||next>entry.through||today>entry.through))return missing('Fora do período informado.');
  if(next<today)return {...missing('Sem novo registro após a previsão.'),past:next,days};
  return {last,next,kind:'estimate',days};
}

// Only normalize spelling. Keep formulations, units and product names distinct.
export const protocolKey=name=>typeof name==='string'?name.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .toLocaleLowerCase('pt-BR').replace(/\s+/g,' ').trim():'';

function cleanRows(rows,problems,fields){
  const ids=new Map(),result=[];
  for(const row of rows){
    const key=protocolKey(row.medication);
    if(!key)continue;
    if(!row.source_record_id){result.push(row);continue;}
    const identity=JSON.stringify([key,...fields.map(k=>row[k]??null)]);
    const prior=ids.get(row.source_record_id);
    if(prior&&prior.identity!==identity){problems.add(key);problems.add(prior.key);}
    if(!prior){ids.set(row.source_record_id,{key,identity});result.push(row);}
  }
  return result.filter(row=>!problems.has(protocolKey(row.medication)));
}

// An item with several different scheduled times cannot be checked once
// on behalf of the whole day. Identical duplicate imports are a single slot.
export function singleSlot(dayRows){
  return new Set(dayRows.filter(row=>row.event_type==='scheduled').map(row=>row.local_time||'')).size<=1;
}

export function protocolChecklist(data,status,today,current=null){
  const issues=new Set(),start=shift(today,-7),end=shift(today,-1);
  const rawEvents=cleanRows(data.treatments||[],issues,['event_date','event_type','local_time','recorded_site','recorded_side']);
  const rawRegimens=cleanRows(data.regimens||[],issues,['document_date','start_date','recorded_status']);
  const intervals=status.protocolIntervals==='ready'&&Array.isArray(data.protocolIntervals)?data.protocolIntervals:null;
  const names=new Map();
  for(const row of [...rawEvents,...rawRegimens]){
    const key=protocolKey(row.medication);
    if(!issues.has(key)&&!names.has(key))names.set(key,row.medication.trim());
  }
  const events=[],regimens=[],items=[],slots=[],weeks=[];
  for(const [key,name] of names){
    const belongs=row=>protocolKey(row.medication)===key;
    const named=row=>({...row,medication:name});
    const history=rawEvents.filter(belongs).filter(row=>planDay(row.event_date)&&
      (row.event_type==='scheduled'||row.event_date<=today)).map(named);
    const plans=rawRegimens.filter(belongs).map(named).sort((a,b)=>String(a.document_date||'').localeCompare(String(b.document_date||'')));
    events.push(...history);regimens.push(...plans);
    const actual=history.filter(row=>row.event_type==='application');
    const onDay=history.filter(row=>row.event_date===today);
    const done=actual.some(row=>row.event_date===today);
    const dates=protocolDates(name,history,plans,intervals,today);
    const scheduled=onDay.some(row=>row.event_type==='scheduled');
    const expected=scheduled?'scheduled':dates.next===today?'estimate':null;
    const latest=plans.filter(row=>!row.document_date||planDay(row.document_date)&&row.document_date<=today).at(-1);
    const latestEntries=latest&&intervals?.filter(entry=>entry.id===latest.source_record_id);
    const until=latestEntries?.[0]?.through;
    const namedCurrent=current?.in_use.some(label=>protocolKey(label)===key);
    const listed=current&&!namedCurrent&&!actual.some(row=>row.event_date>current.documented_on);
    const active=!listed&&(!latest?.recorded_status||['user_reported_current_protocol','documented_current_use_prescription_text_review'].includes(latest.recorded_status))&&
      (!latest?.start_date||planDay(latest.start_date)&&latest.start_date<=today)&&(!until||planDay(until)&&today<=until);
    const clear=singleSlot(onDay)&&onDay.every(row=>row.event_type==='scheduled')&&
      !history.some(row=>['stopped','discontinued'].includes(row.event_type)&&(!dates.last||row.event_date>=dates.last))&&
      !plans.some(row=>row.document_date&&!planDay(row.document_date))&&
      (!latest||plans.filter(row=>row.document_date===latest.document_date).length===1&&latestEntries?.length===1);
    // An explicit personal entry outside the checklist lives inside the item.
    // A prescription by itself does not establish that treatment has started.
    const eligible=clear&&active&&!!(scheduled||dates.last||namedCurrent||latest?.recorded_status==='user_reported_current_protocol'||latest?.started_by_user_confirmation===true);
    items.push({name,key,done,expected,dates,eligible});
    const inWeek=history.filter(row=>row.event_date>=start&&row.event_date<=end);
    const agenda=new Set(inWeek.filter(row=>row.event_type==='scheduled').map(row=>row.event_date));
    for(const date of agenda){
      const dayRows=inWeek.filter(row=>row.event_date===date);
      if(singleSlot(dayRows))slots.push({name,date,done:dayRows.some(row=>row.event_type==='application')});
      else issues.add(key);
    }
    // Use one observation per item in a complete seven-day window. Require
    // a weekly interval documented before it and an anchor in the prior week.
    // A later observation never retroactively defines a target.
    const prior=protocolDates(name,actual.filter(row=>row.event_date<start),plans,intervals,end);
    if(!agenda.size&&active&&prior.days===7&&prior.last>=shift(start,-7)&&
      !history.some(row=>['stopped','discontinued'].includes(row.event_type)&&row.event_date>=prior.last)){
      weeks.push({name,done:inWeek.some(row=>row.event_type==='application')});
    }
  }
  const rows=slots.length?slots:weeks;
  const covered=rows.filter(row=>row.done).length;
  items.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  return {today,items,events,regimens,issues:issues.size,adherence:{start,end,scheduled:!!slots.length,
    covered,total:rows.length,percent:rows.length?Math.round(100*covered/rows.length):null,rows}};
}
