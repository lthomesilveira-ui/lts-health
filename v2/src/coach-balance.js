// Read only the caller's canonical, validated session summaries. The bands
// describe working sets assigned to one recorded group, not secondary load.
import {planDay,selectPlanRecord,documentedTrainingPlan} from './documented-training-plan.js';
import {shift} from './week-model.js';
import {isSetExtension} from './training-session.js';

const large=Object.freeze([10,16]),small=Object.freeze([6,10]);
export const initialBands=Object.freeze({
  Peito:large,Costas:large,Pernas:large,Quadríceps:large,'Posteriores da coxa':large,Glúteos:large,
  Ombros:small,Bíceps:small,Tríceps:small,Panturrilhas:small,Abdômen:small,Antebraços:small,
  Trapézio:small,Adutores:small,Abdutores:small
});
const key=s=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLowerCase();
const names=new Map(Object.keys(initialBands).map(name=>[key(name),name]));
for(const [canonical,variants] of [
  ['Peito',['peitoral','peitorais','chest']],['Costas',['dorsais','dorso','back']],
  ['Pernas',['perna','membros inferiores','legs']],['Quadríceps',['quadriceps femoral','quads']],
  ['Posteriores da coxa',['posterior de coxa','posterior da coxa','posteriores de coxa','isquiotibiais','hamstrings']],
  ['Glúteos',['gluteo','glutes']],['Ombros',['ombro','deltoides','deltoide','shoulders']],
  ['Panturrilhas',['panturrilha','calves']],['Abdômen',['abdome','abdominais','abdominal','abs']],
  ['Antebraços',['antebraco']],['Adutores',['adutor']],['Abdutores',['abdutor']]
])for(const alias of variants)names.set(alias,canonical);
const missing=/^(?:-|—|n\/?a|unknown|desconhecid[oa]|sem grupo|nao (?:informad|especificad|identificad)[oa]|grupo nao informado|null)$/;
export function groupFor(ex){
  for(const label of [ex?.primary_group,ex?.muscle_group]){
    if(typeof label!=='string')continue;
    const id=key(label);
    // A compound description remains a single, unrated bucket. Do not
    // infer a primary muscle from the exercise name or secondary groups.
    if(id&&!missing.test(id))return names.get(id)||label.trim().replace(/\s+/g,' ');
  }
  return null;
}
const elapsed=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000;
function monthPlan(rows,status,first,last){
  if(status!=='ready')return {planState:status==='error'?'error':'loading',monthlyPlan:null};
  if(!Array.isArray(rows))return {planState:'invalid',monthlyPlan:null};
  // A saved dated session is not evidence of attendance. Never multiply a
  // weekly frequency by a rounded number of weeks to fill the month.
  const unique=new Map(),conflict=new Set();
  for(const row of rows){
    const id=row?.source_record_id;
    if(!id)continue;
    const prior=unique.get(id);
    if(prior&&(prior.status!==row.status||prior.plan_date!==row.plan_date))conflict.add(id);
    unique.set(id,row);
  }
  const monthly=rows.filter(r=>r?.status==='planned'&&planDay(r.plan_date)&&r.plan_date>=first&&r.plan_date<=last);
  if(monthly.some(r=>!r.source_record_id||conflict.has(r.source_record_id)))return {planState:'invalid',monthlyPlan:null};
  return {planState:monthly.length?'ready':'empty',monthlyPlan:new Set(monthly.map(r=>r.source_record_id)).size||null};
}

export function coachBalance({sessions=[],data={},status={},today,start,end,bands=initialBands}){
  const weekStart=shift(end,-6),monthStart=today.slice(0,7)+'-01';
  const monthEnd=shift(shift(monthStart,31).slice(0,7)+'-01',-1);
  const {value:plan}=selectPlanRecord(data.trainingPlans,status.trainingPlans,today,'training_plan',documentedTrainingPlan);
  const weeklyPlan=plan&&plan.received_on<=weekStart&&plan.documented_on<=weekStart?plan.sessions_per_week:null;
  const result={weekStart,end,weekSessions:null,monthStart,monthEnd,monthSessions:null,weeklyPlan,
    ...monthPlan(data.workoutPlans,status.workoutPlans,monthStart,monthEnd),
    streak:null,streakStart:null,groups:[],preferredGroup:null,partial:false,unknownSets:null,unassignedSets:null};
  if(status.workouts!=='ready')return {...result,partial:true};

  const seen=new Set(),weeks=new Set(),buckets=new Map();
  let month=0,week=0,unknown=0,unassigned=0,missingLinks=false;
  const hasGroups=status.exercises==='ready',hasSets=hasGroups&&status.sets==='ready';
  for(const {w,summary:s} of sessions){
    const day=planDay(s?.date||w?.workout_date),id=w?.source_record_id;
    if(!id||!day||day>today||seen.has(id)||!s?.sessionAvailable||w.is_canonical!==true||w.record_status==='quarantined')continue;
    seen.add(id);
    if(day>=monthStart)month++;
    if(day<=end)weeks.add(Math.floor(elapsed(day,end)/7));
    const inWeek=day>=weekStart&&day<=end;
    if(inWeek){
      week++;
      if(s.partial||!s.acceptedExercises.length)missingLinks=true;
    }
    if(!hasGroups||!s.exercisesAvailable)continue;
    const byExercise=new Map();
    if(hasSets&&s.setsAvailable)for(const set of s.acceptedSets){
      if(isSetExtension(set))continue;
      const eid=set.exercise_source_record_id;
      if(!byExercise.has(eid))byExercise.set(eid,[]);
      byExercise.get(eid).push(set);
    }
    for(const ex of s.acceptedExercises){
      const name=groupFor(ex),rows=byExercise.get(ex.source_record_id)||[];
      let working=0,unclassified=0;
      for(const row of rows){
        if(row.phase==='working'&&!/(?:aquec|warm[ _-]?up|ajuste|rest[ _-]?pause|drop)/.test(key(String(row.technique||''))))working++;
        else if(!['warmup','other'].includes(row.phase))unclassified++;
      }
      if(inWeek){
        unknown+=unclassified;
        if(!name)unassigned+=working;
        if(!rows.length||unclassified||!name&&working)result.partial=true;
      }
      if(!name)continue;
      const k=key(name);
      if(!buckets.has(k))buckets.set(k,{name,last:day,sets:null,partial:false,hasWork:false});
      const group=buckets.get(k);
      if(day>group.last)group.last=day;
      if(working&&day>=start)group.hasWork=true;
      if(!inWeek)continue;
      if(working)group.sets=(group.sets||0)+working;
      if(unclassified||!rows.length)group.partial=true;
    }
  }
  result.monthSessions=month||null;
  result.weekSessions=week||null;
  // Count uninterrupted blocks of 7 closed days, anchored at yesterday.
  let streak=0;
  while(weeks.has(streak))streak++;
  if(streak){result.streak=streak;result.streakStart=shift(end,1-7*streak);}
  result.partial=result.partial||!hasSets||missingLinks;
  if(hasSets&&week){result.unknownSets=unknown;result.unassignedSets=unassigned;}
  const candidates=[];
  for(const g of buckets.values()){
    const {name,last,sets}=g,days=elapsed(last,today);
    const [min,max]=Object.hasOwn(bands,name)?bands[name]:[null,null];
    const partial=g.partial||!hasSets||missingLinks;
    const zone=sets===null?'missing':!min?'unrated':partial?'partial':sets<min?'below':sets>max?'above':'within';
    const row={name,last,days,sets,min,max,partial,zone};
    result.groups.push(row);
    if(g.hasWork&&min&&days>0&&zone!=='above')candidates.push(row);
  }
  result.groups.sort((a,b)=>Number(b.sets!==null)-Number(a.sets!==null)||b.days-a.days||a.name.localeCompare(b.name,'pt-BR'));
  candidates.sort((a,b)=>b.days-a.days||(a.sets||0)/a.min-(b.sets||0)/b.min||a.name.localeCompare(b.name,'pt-BR'));
  result.preferredGroup=candidates[0]?.name||null;
  return result;
}
