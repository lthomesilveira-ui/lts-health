import {localDay,addDays} from './polar-contract.mjs';
import {hasActivityScope} from './polar-activity.mjs';
import {readDaily} from './polar-daily-provider.mjs';

const ownerTable='health_polar_connections',metrics='health_source_daily_metrics';
const success=new Set(['verified','inserted','corroborated']);
const projection='id,source_record_id,metric_date,metric_type,source_family,unit,canonical_status,confidence,value,source_payload,updated_at';
const key=day=>'polar_flow:activity_day:total_energy_kcal:'+day;
function canonicalEnd(value){
 const m=typeof value==='string'&&/^(\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d)(?:\.(\d{1,9}))?)?$/.exec(value);
 if(!m)return null;
 const sub=(m[3]||'').replace(/0+$/,'');
 return m[1]+':'+(m[2]||'00')+(sub?'.'+sub:'');
}
const requireRow=async query=>{
 const {data,error}=await query.maybeSingle();
 if(error||!data)throw Error('save_error');
 return data;
};
async function reconcile(db,userId,r,today,stamp,checkOwner,laterActivity){
 if(r.state!=='valid')return ({unauthorized:'authorization_error',forbidden:'authorization_error',
  no_reading:'no_reading',date_mismatch:'date_mismatch'})[r.state]||'source_unavailable';
 // Closed totals have one stable key per day. Intraday reports have
 // separate immutable keys by the provider's coverage, never by poll time.
 const date=r.date,closed=date<today;
 if(r.http!==200||!(r.kcal>0&&r.steps>0)||!Number.isSafeInteger(r.kcal)||!Number.isSafeInteger(r.steps)||
    !r.start?.startsWith(date+'T')||!r.end?.startsWith(date+'T')||date>today)return 'no_reading';
 const coverage=canonicalEnd(r.end);
 if(!coverage)return 'no_reading';
 const type=closed?'total_energy_kcal':'polar_intraday_energy_kcal';
 const sourceId=closed?key(date):'polar_flow:intraday_energy_kcal:'+coverage;
 const {data:rows,error}=await db.from(metrics).select(projection).eq('user_id',userId).eq('metric_date',date)
  .in('metric_type',['total_energy_kcal','polar_intraday_energy_kcal']).in('source_family',['polar','polar_flow'])
  .in('canonical_status',['canonical','candidate']);
 if(error||!Array.isArray(rows))throw Error('save_error');
 const totals=rows.filter(v=>v.metric_type==='total_energy_kcal');
 if(totals.length>1)return 'date_mismatch';
 const prior=totals[0],old=prior?.source_payload;
 if(prior){
  // Existing records, including manual confirmations, are immutable. Put
  // corroboration in the technical log. A conflict needs explicit review.
  if(!closed||prior.source_record_id!==key(date)||prior.unit!=='kcal'||prior.source_family!=='polar_flow'||
     old?.local_date!==date||old.components_summed!==false||old.report_date_closed!==true||
     old.partial_day===true||Number(prior.value)!==r.kcal)return 'date_mismatch';
  return prior.confidence==='user_confirmed'?'corroborated':'verified';
 }
 const partials=rows.filter(v=>v.metric_type==='polar_intraday_energy_kcal');
 if(partials.some(v=>!canonicalEnd(v.source_payload?.activity_end)||
    v.source_record_id!=='polar_flow:intraday_energy_kcal:'+canonicalEnd(v.source_payload.activity_end)||
    v.source_payload.local_date!==date||v.source_payload.partial_day!==true||
    v.source_payload.report_date_closed!==false||v.source_payload.components_summed!==false||
    v.source_family!=='polar_flow'||v.unit!=='kcal'||v.confidence!=='authenticated_provider_daily_report'))return 'date_mismatch';
 if(partials.some(v=>canonicalEnd(v.source_payload.activity_end)>coverage))return 'date_mismatch';
 // Do not promote an old partial on clock change alone.
 if(closed&&!laterActivity&&!coverage.startsWith(date+'T23:59'))return 'no_reading';
 const already=partials.find(v=>v.source_record_id===sourceId);
 if(already)return Number(already.value)===r.kcal?'verified':'date_mismatch';
 const url='https://www.polaraccesslink.com/v3/users/activities/'+date;
 const payload={unit:'kcal',local_date:date,timezone:'America/Sao_Paulo',source_url:url,
  original_source:'Polar Flow',source_surface:'Polar AccessLink · Atividade',metric_label:'Total de calorias',
  provider_field:'calories',aggregation:'provider_daily_total',components_summed:false,wear_time_verified:false,
  partial_day:!closed,report_date_closed:closed,entry_method:'polar_accesslink_daily_v3',
  activity_start:r.start,activity_end:r.end,steps:r.steps,active_duration:r.active,provider_read_at:stamp};
 await checkOwner();
 // The unique (user_id, source_record_id) constraint also protects concurrent
 // retries. Only accept an existing key if its full daily identity matches.
 const added=await db.from(metrics).insert({user_id:userId,source_record_id:sourceId,metric_date:date,
   metric_type:type,unit:'kcal',canonical_status:'candidate',source_family:'polar_flow',
   source_name:'Polar Flow · total diário informado',value:r.kcal,source_file:url,
   confidence:'authenticated_provider_daily_report',source_payload:payload,updated_at:stamp});
 if(added.error&&added.error.code!=='23505')throw Error('save_error');
 const saved=await requireRow(db.from(metrics).select(projection).eq('user_id',userId).eq('source_record_id',sourceId));
 if(saved.metric_date!==date||saved.metric_type!==type||saved.unit!=='kcal'||saved.source_family!=='polar_flow'||
    saved.canonical_status!=='candidate'||saved.confidence!=='authenticated_provider_daily_report'||
    Number(saved.value)!==r.kcal||saved.source_payload?.report_date_closed!==closed||
    saved.source_payload.partial_day!==!closed||saved.source_payload.provider_field!=='calories'||
    saved.source_payload.components_summed!==false||saved.source_payload.local_date!==date||
    canonicalEnd(saved.source_payload.activity_end)!==coverage)return 'date_mismatch';
 return added.error?'verified':'inserted';
}

export async function syncDaily(db,userId,{read=readDaily,renew,open,seal,now=()=>new Date(),recover=0}){
 const begin=now(),today=localDay(begin),days=[addDays(today,-1),today];
 // Use the same connection lease as the regular activity sync so there can
 // never be two refreshes of a rotating token in flight for this connection.
 const lease=new Date(+begin+180000).toISOString();
 const {data:row,error}=await db.from(ownerTable).update({sync_lease_until:lease}).eq('user_id',userId)
  .lte('sync_lease_until',begin.toISOString()).select('revision,tokens_encrypted,scopes').maybeSingle();
 if(error)throw Error('lease_unavailable');
 if(!row)return 'busy';
 const owned=q=>q.eq('user_id',userId).eq('revision',row.revision).eq('sync_lease_until',lease);
 const checkOwner=async()=>{
  if(localDay(now())!==today||+now()>=Date.parse(lease))throw Error('window_changed');
  const owner=await owned(db.from(ownerTable).select('user_id')).maybeSingle();
  if(owner.error)throw Error('save_error');
  if(!owner.data)throw Error('window_changed');
 };
 let renewed=false,token,phase='authorization_error',auditFailed=false;
 const audit=async(report,outcome)=>{
  const {error}=await db.rpc('health_polar_daily_log',{p_user:userId,p_day:report.date,p_result:outcome,
    p_http:report.http??null,p_attempts:report.attempts||0,p_renewed:renewed});
  if(error)auditFailed=true;
 };
 const publish=async status=>{
  await checkOwner();
  const {error}=await db.from('health_polar_total_sync_status').upsert({user_id:userId,
   checked_at:now().toISOString(),status},{onConflict:'user_id'});
  if(error)throw Error('save_error');
  return status;
 };
 const refresh=async()=>{
  if(renewed||!token.refresh_token)throw Error('authorization_error');
  await checkOwner();
  const replacement=await renew(token.refresh_token);
  if(!replacement.access_token||!replacement.refresh_token||!(replacement.expires_at>+now()))throw Error('authorization_error');
  phase='save_error';
  const encrypted=await seal(replacement,userId);
  await requireRow(owned(db.from(ownerTable).update({tokens_encrypted:encrypted,scopes:replacement.scopes})).select('user_id'));
  token=replacement;renewed=true;
  phase='authorization_error';
  if(!hasActivityScope(token))throw Error('authorization_error');
 };
 try{
  token=await open(row.tokens_encrypted,userId);
  if(!token.access_token||!hasActivityScope(token)||!hasActivityScope(row))throw Error('authorization_error');
  if(!(token.expires_at>+begin+120000))await refresh();
  // Recover a short outage on a later pass. Do not revisit unrelated
  // historical records or request an already closed older date.
  if(recover){
   const older=[2,3].slice(0,recover).map(n=>addDays(today,-n));
   const prior=await db.from(metrics).select('metric_date,source_payload').eq('user_id',userId)
     .in('metric_date',older).eq('metric_type','total_energy_kcal').eq('source_family','polar_flow')
     .in('canonical_status',['candidate','canonical']);
   if(!prior.error&&Array.isArray(prior.data))
    days.push(...older.filter(day=>!prior.data.some(r=>r.metric_date===day&&r.source_payload?.report_date_closed===true)));
  }
  const results=[],reports=[];
  for(const date of days){
   phase='source_unavailable';
   let report=await read(token.access_token,date,{now:+now()});
   if(report.state==='unauthorized'&&!renewed){
    phase='authorization_error';
    await refresh();
    const retried=await read(token.access_token,date,{now:+now()});
    report={...retried,attempts:report.attempts+retried.attempts};
   }
   if(report.date!==date)report={date,state:'date_mismatch',attempts:report.attempts,http:report.http};
   reports.push(report);
   if(['unauthorized','forbidden'].includes(report.state))break;
  }
  phase='save_error';
  for(const report of reports){
   const laterActivity=reports.some(other=>other.state==='valid'&&other.date>report.date);
   const outcome=await reconcile(db,userId,report,today,now().toISOString(),checkOwner,laterActivity);
   await audit(report,outcome);
   results.push(outcome);
   if(outcome==='authorization_error')break;
  }
  const issue=['authorization_error','date_mismatch','source_unavailable'].find(v=>results.includes(v));
  const complete=results.map(x=>success.has(x));
  return await publish(auditFailed?'save_error':issue||(complete.every(Boolean)?'ok':complete.some(Boolean)?'partial':'no_reading'));
 }catch(e){
  if(e?.message==='window_changed')return 'busy';
  const failure=e?.message==='save_error'?'save_error':phase;
  try{return await publish(failure);}
  catch(statusError){if(statusError?.message==='window_changed')return 'busy';throw statusError;}
 }finally{
  await owned(db.from(ownerTable).update({sync_lease_until:'1970-01-01T00:00:00Z'}));
 }
}
