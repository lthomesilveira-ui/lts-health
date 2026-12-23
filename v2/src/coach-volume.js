import {readingsForRecovery,shift} from './week-model.js';
import {isApproximateTrainingLoad} from './training-load-qualifier.js';
import {isSetExtension} from './training-session.js';

const clean=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const number=value=>/^\d+(?:[.,]\d+)?$/.test(String(value??'').trim())&&['number','string'].includes(typeof value)
  ?Number(String(value).replace(',','.')):NaN;

// Descriptive external load only. No inferred multipliers, plate conversions,
// estimates of body weight, assistance, partial repetitions or machine ratios.
const reported='user_reported_kg_no_total_inference';
const totals=new Set(['total','total_load','total_reps']);
function recordedKg(row,exercise){
  if(!exercise||clean(row.weight_unit)!=='kg'||isApproximateTrainingLoad(row))return null;
  const context=clean([exercise.exercise,exercise.machine,exercise.variant,exercise.variation,exercise.notes,row.technique,row.notes].join(' '));
  if(/gravit(?:r)?on|assist|contra[ _-]?peso|counter[ _-]?weight|auxilio|descarga|elastico|parcia|partial|por lado|por perna|per side/.test(context))return null;
  const load=clean(row.load_convention),repsMode=clean(row.reps_convention);
  if((load&&load!==reported&&!totals.has(load))||(repsMode&&!totals.has(repsMode)))return null;
  const unilateral=/unilateral/.test(context);
  if(unilateral&&!['left','right'].includes(row.side)&&repsMode!=='total')return null;
  if(load===reported&&(unilateral||row.both_sides===true||['left','right','both'].includes(row.side)))return null;
  const kg=number(row.weight),reps=number(row.reps_numeric??row.reps_raw);
  if(!(kg>0&&Number.isSafeInteger(reps)&&reps>0&&Number.isFinite(kg*reps)))return null;
  if(clean(row.reps_raw)&&number(row.reps_raw)!==reps)return null;
  return kg*reps;
}

function addSession(week,summary){
  // Missing links leave an unknown denominator. A high apparent coverage
  // among the remaining rows cannot restore that session's comparability.
  if(!summary?.setsAvailable||summary.partial||summary.coverage?.exercisesWithoutSets||!summary.acceptedSets.length){
    week.partial=week.recordedPartial=week.lowCoverage=true;
  }
  if(!summary?.setsAvailable)return;
  const exercises=new Map(summary.acceptedExercises.map(ex=>[ex.source_record_id,ex]));
  const {sets,recordedSets}=week;
  for(const row of summary.acceptedSets){
    if(isSetExtension(row)||/aquec|warm[ _-]?up|ajuste|rest[ _-]?pause|drop/.test(clean([row.phase,row.technique].join(' '))))continue;
    if(/^(?:aquecimento|warm[ _-]?up|ajuste)\b/.test(clean(row.notes)))continue;
    const kg=recordedKg(row,exercises.get(row.exercise_source_record_id));
    // All primary observations are kept in one parallel series, even when
    // their phase is unknown. The bar is a literal weight × rep count.
    week.primary++;
    if(kg!=null){
      week.recordedSets++;
      week.recordedKg=(week.recordedKg??0)+kg;
    }else week.recordedPartial=true;
    // Neither an unspecified phase nor a no-total-inference load can enter
    // the working series or drive the recovery signal.
    if(row.phase==='other')continue;
    if(row.phase!=='working'||kg==null||clean(row.load_convention)===reported){
      week.excluded++;week.partial=true;continue;
    }
    week.sets++;
    week.kg=(week.kg??0)+kg;
  }
  // Count each session once, and only if it contributed to the numerator.
  if(week.sets>sets)week.sessions++;
  if(week.recordedSets>recordedSets)week.recordedSessions++;
}

const direction=(delta,threshold)=>delta>=threshold?'up':delta<=-threshold?'down':'flat';
function change(values){
  const half=values.length/2;
  const mean=rows=>rows.reduce((sum,v)=>sum+v,0)/rows.length;
  const before=mean(values.slice(0,half)),after=mean(values.slice(half));
  return {before,delta:after-before};
}

// Pool each half-window before dividing. A week with fewer eligible sets
// should not receive the same weight as a week with many more observations.
function perSetComparison(sample,reference){
  const block=weeks=>{
    const sum=key=>weeks.reduce((total,w)=>total+w[key],0);
    const kg=sum(reference?'recordedKg':'kg'),sets=sum(reference?'recordedSets':'sets');
    const sessions=sum(reference?'recordedSessions':'sessions');
    return {kg,sets,sessions,perSet:kg/sets};
  };
  const half=sample.length/2;
  const before=block(sample.slice(0,half)),after=block(sample.slice(half));
  const percent=Math.round(1000*(after.perSet-before.perSet)/before.perSet)/10;
  return {before,after,percent,trend:direction(percent,5)};
}

function interpret({trend,reference,referenceTrend,normalized,sleepTrend}){
  const {before,after}=normalized;
  const key=before.sets===after.sets&&before.sessions!==after.sessions?'sessions':'sets';
  const unit=key==='sets'?'séries':'sessões';
  const count=before[key]===after[key]?'o mesmo número de séries':
    (after[key]>before[key]?'mais ':'menos ')+unit+' ('+before[key]+' → '+after[key]+')';
  const verb={up:'subiu',down:'caiu',flat:'ficou estável'};
  const rest={flat:'sono estável',down:'menos sono',up:'mais sono'};
  const total=trend||referenceTrend;
  const context='Com '+(sleepTrend?rest[sleepTrend]+' e ':'')+count;
  const reading=context+', o volume '+(reference?'registrado ':'')+verb[total];
  return total===normalized.trend?reading+' no total e por série.':
    reading+', mas a média por série '+verb[normalized.trend]+'.';
}

// Use the same daily resolution, coverage and relative positions as Hoje.
// No comparison across devices, source changes or shuffled missing nights.
function sleepComparison(data,status,today,weeks,span){
  if(status.sourceMetrics!=='ready'||!Array.isArray(data.sourceMetrics))return 'Sono indisponível nesta leitura.';
  const store={data:{sleep:data.sourceMetrics},status:{sleep:'ready'}};
  const positions=[],cohorts=[];
  for(const week of weeks){
    const nights=readingsForRecovery(store,{start:week.start,days:7},today);
    week.sleep=nights.value;
    week.nights=nights.count;
    const sources=new Set(nights.used.map(p=>p.source));
    week.source=sources.size===1?nights.used[0].source:null;
    positions.push(nights.used.map(p=>(Date.parse(p.date)-Date.parse(week.start))/86400000).join(','));
    cohorts.push(nights.used.map(p=>p.cohort));
  }
  if(!span)return null;
  if(weeks.slice(-span).some(w=>w.nights<5))return 'Sono com menos de 5 noites em uma das semanas.';
  if(new Set(cohorts.slice(-span).flat()).size!==1)return 'Fontes de sono diferentes.';
  if(new Set(positions.slice(-span)).size!==1)return 'Sono registrado em dias diferentes da semana.';
  return null;
}

export function coachVolume({sessions=[],data={},status={},today,start,end}){
  const weeks=Array.from({length:4},(_,i)=>({
    start:shift(start,7*i),end:shift(start,7*i+6),kg:null,sets:0,sessions:0,excluded:0,partial:false,
    recordedKg:null,recordedSets:0,recordedSessions:0,primary:0,recordedPartial:false,lowCoverage:false,
    sleep:null,nights:0,source:null
  }));
  const ready=['workouts','exercises','sets'].every(key=>status[key]==='ready');
  const seen=new Set();
  if(ready)for(const {w,summary} of sessions){
    if(!w?.source_record_id||seen.has(w.source_record_id)||w.is_canonical!==true||w.record_status==='quarantined')continue;
    const date=String(w.workout_date??'').slice(0,10);
    if(!date||date>end||date>=today)continue;
    const week=weeks.find(b=>date>=b.start&&date<=b.end);
    if(!week)continue;
    seen.add(w.source_record_id);
    addSession(week,summary);
  }
  // Prefer two adjacent fortnights. Never silently bridge a gap or label
  // a two-week change as a four-week trend.
  const scope=ok=>weeks.every(ok)?4:weeks.slice(-2).every(ok)?2:null;
  const span=scope(w=>w.kg>0&&!w.partial);
  const reference=!span&&weeks.some(w=>w.recordedKg>0);
  for(const w of weeks)if(w.primary&&w.recordedSets*10<w.primary*7)w.lowCoverage=true;
  const referenceSpan=reference?scope(w=>w.recordedKg>0&&!w.lowCoverage):null;
  const window=span||referenceSpan;
  const result={
    weeks,span,reference,referenceSpan,referenceTrend:null,referencePercent:null,
    comparison:window===4?'Últimas 2 semanas × 2 anteriores':window===2?'Última semana × anterior':null,
    trend:null,percent:null,normalized:null,interpretation:null,sleepMinutes:null,sleepTrend:null,alert:null,
    reason:span?null:!ready?'Histórico de séries indisponível.':
      referenceSpan?'Referência com as cargas registradas. Nem todas as séries permitem comparar o trabalho.':
      weeks.slice(-2).some(w=>w.lowCoverage)?'Cobertura insuficiente para comparar o volume.':
      reference?'Faltam duas semanas seguidas com volume registrado.':'Sem séries com carga em kg e repetições completas.',
    sleepReason:sleepComparison(data,status,today,weeks,window)
  };
  if(!window)return result;
  const sample=weeks.slice(-window);
  result.normalized=perSetComparison(sample,reference);
  const {before,after}=result.normalized;
  const percent=Math.round(1000*(after.kg-before.kg)/before.kg)/10;
  if(reference){
    result.referencePercent=percent;
    result.referenceTrend=direction(percent,5);
  }else{
    result.percent=percent;
    result.trend=direction(percent,5);
  }
  if(!result.sleepReason){
    const sleep=change(sample.map(w=>w.sleep));
    result.sleepMinutes=Math.round(sleep.delta*60);
    result.sleepTrend=direction(result.sleepMinutes,15);
    if(result.trend==='up'&&result.sleepTrend==='down'){
      result.alert='Mais volume e menos sono. Confira a recuperação antes de progredir.';
    }
  }
  result.interpretation=interpret(result);
  return result;
}
