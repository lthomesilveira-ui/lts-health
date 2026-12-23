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
  if(next<today)return {...missing('Sem novo registro após a previsão.'),past:next};
  return {last,next,kind:'estimate',days};
}
