import {readingsForRecovery,shift} from './week-model.js';
import {isApproximateTrainingLoad} from './training-load-qualifier.js';
import {isSetExtension} from './training-session.js';

const clean=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const number=value=>/^\d+(?:[.,]\d+)?$/.test(String(value??'').trim())&&['number','string'].includes(typeof value)
  ?Number(String(value).replace(',','.')):NaN;

// Descriptive external load only. No inferred multipliers, plate conversions,
// estimates of body weight, assistance, partial repetitions or machine ratios.
function recordedKg(row,exercise){
  if(!exercise||clean(row.weight_unit)!=='kg'||isApproximateTrainingLoad(row))return null;
  const context=clean([exercise.exercise,exercise.machine,exercise.variant,exercise.variation,exercise.notes,row.technique,row.notes].join(' '));
  if(/gravit(?:r)?on|assist|contra[ _-]?peso|counter[ _-]?weight|auxilio|descarga|elastico|parcia|partial|por lado|por perna|per side/.test(context))return null;
  if([row.load_convention,row.reps_convention].some(k=>k&&!['total','total_load','total_reps'].includes(clean(k))))return null;
  if(/unilateral/.test(context)&&!['left','right'].includes(row.side)&&clean(row.reps_convention)!=='total')return null;
  const kg=number(row.weight),reps=number(row.reps_numeric??row.reps_raw);
  if(!(kg>0&&Number.isSafeInteger(reps)&&reps>0&&Number.isFinite(kg*reps)))return null;
  if(clean(row.reps_raw)&&number(row.reps_raw)!==reps)return null;
  return kg*reps;
}

function addSession(week,summary){
  if(!summary?.setsAvailable){week.partial=true;return;}
  const exercises=new Map(summary.acceptedExercises.map(ex=>[ex.source_record_id,ex]));
  if(summary.partial||summary.coverage?.exercisesWithoutSets||!summary.acceptedSets.length)week.partial=true;
  for(const row of summary.acceptedSets){
    if(isSetExtension(row)||['warmup','other'].includes(row.phase))continue;
    if(/aquec|warm[ _-]?up|ajuste|rest[ _-]?pause|drop/.test(clean(row.technique)))continue;
    const kg=row.phase==='working'?recordedKg(row,exercises.get(row.exercise_source_record_id)):null;
    if(kg==null){week.excluded++;week.partial=true;continue;}
    week.sets++;
    week.kg=(week.kg??0)+kg;
  }
}

const direction=(delta,threshold)=>delta>=threshold?'up':delta<=-threshold?'down':'flat';
function change(values){
  const half=values.length/2;
  const mean=rows=>rows.reduce((sum,v)=>sum+v,0)/rows.length;
  const before=mean(values.slice(0,half)),after=mean(values.slice(half));
  return {before,delta:after-before};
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
    start:shift(start,7*i),end:shift(start,7*i+6),kg:null,sets:0,excluded:0,partial:false,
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
  const complete=week=>week.kg>0&&!week.partial;
  const span=weeks.every(complete)?4:weeks.slice(-2).every(complete)?2:null;
  const result={
    weeks,span,comparison:span===4?'Últimas 2 semanas × 2 anteriores':span===2?'Última semana × anterior':null,
    trend:null,percent:null,sleepMinutes:null,sleepTrend:null,alert:null,
    reason:span?null:!ready?'Histórico de séries indisponível.':weeks.slice(-2).some(w=>w.partial)
      ?'Volume parcial. Faltam séries com carga e repetições confirmadas.':'Faltam duas semanas seguidas com volume registrado.',
    sleepReason:sleepComparison(data,status,today,weeks,span)
  };
  if(!span)return result;
  const sample=weeks.slice(-span);
  const volume=change(sample.map(w=>w.kg));
  result.percent=Math.round(1000*volume.delta/volume.before)/10;
  result.trend=direction(result.percent,5);
  if(!result.sleepReason){
    const sleep=change(sample.map(w=>w.sleep));
    result.sleepMinutes=Math.round(sleep.delta*60);
    result.sleepTrend=direction(result.sleepMinutes,15);
    if(result.trend==='up'&&result.sleepTrend==='down'){
      result.alert='Mais volume e menos sono. Confira a recuperação antes de progredir.';
    }
  }
  return result;
}
