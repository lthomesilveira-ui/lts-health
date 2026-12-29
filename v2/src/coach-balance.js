// Read only the caller's canonical, validated session summaries. The bands
// describe working sets assigned to a single group, not secondary load.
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
  ['Glúteos',['gluteo','glutes','gluteo maximo','gluteo medio']],['Ombros',['ombro','deltoides','deltoide','shoulders']],
  ['Trapézio',['trapezios','traps','trapezius']],['Panturrilhas',['panturrilha','calves','gemeos']],['Abdômen',['abdome','abdominais','abdominal','abs']],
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
// A display hint only. Match the named movement, never the equipment,
// comments, aliases used for progression or the secondary muscle list.
const movementGroups=[
  ['Abdômen',/^abdominal (?:sentado|(?:na )?maquina|(?:na )?bola|oblique crunch)\b/],
  ['Bíceps',/^(?:biceps (?:rosca )?scott|scott biceps|rosca (?:scott|direta|biceps|martelo)|flexao (?:de |do )?biceps|biceps (?:na )?polia)\b/],
  ['Tríceps',/^(?:(?:extensao|flexao) (?:de |do )?triceps|triceps (?:(?:na )?polia|(?:com )?(?:corda|barra)|push ?down|frances|testa))\b/],
  ['Ombros',/^(?:deltoide (?:maquina )?voador ao contrario|deltoide posterior|voador (?:inverso|ao contrario)|crucifixo invertido|shoulder press|elevacao lateral|desenvolvimento (?:de )?ombros?)\b/],
  ['Costas',/^(?:(?:lat )?pulldown (?:(?:na )?polia )?(?:com )?(?:corda|barra reta)|puxada alta|remada (?:baixa|unilateral|(?:na )?maquina)|low row|super high row|iso lateral cross lat pulldown|lat pulldown)\b/],
  ['Peito',/^(?:supino (?:inclinado|reto|declinado|sentado|(?:na )?maquina)|voador (?:de )?peito(?:ral)?|chest (?:incline|press)|(?:super )?(?:(?:upper|low|lower) )?chest (?:flight|fly)|iso lateral bench press|pec fly|peck deck peitoral|peitoral fly)\b/],
  ['Quadríceps',/^(?:cadeira extensora|extensora (?:unilateral|bilateral)|leg extension)\b/],
  ['Posteriores da coxa',/^(?:cadeira|mesa) flexora\b/],
  ['Trapézio',/^(?:encolhimento (?:de |dos )?ombros?|(?:dumbbell |barbell )?shrugs?|trapezio (?:com halteres|na maquina))\b/],
  ['Panturrilhas',/^(?:panturrilhas?(?:$| (?:(?:bi|uni)lateral|sentad[oa]|em pe|(?:no )?leg press|(?:na )?maquina))|(?:standing |seated )?calf raises?|elevacao (?:de )?panturrilhas?)\b/],
  ['Pernas',/^(?:leg press|agachamento (?:no )?smith)\b/],
  ['Glúteos',/^(?:elevacao pelvica|gluteos? (?:(?:na )?maquina )?(?:unilateral|kick ?back)|glute kick ?back|hip thrust)\b/],
  ['Adutores',/^(?:cadeira )?adutora\b/],
  ['Abdutores',/^(?:cadeira )?abdutora\b/]
];
function movementGroup(ex){
  if(typeof ex?.exercise!=='string')return null;
  const movement=key(ex.exercise);
  if(/[+&/;]|\b(?:e|ou|alternado com|bi[- ]?set|super[- ]?set)\b/.test(movement))return null;
  if(/^leg press.*panturrilha|^supino.*(?:fechad|triceps)|^(?:puxada|pulldown).*triceps/.test(movement))return null;
  return movementGroups.find(([,pattern])=>pattern.test(movement))?.[0]||null;
}
// One mutually exclusive taxonomy for this dashboard only. Keep the source
// labels intact in the session and do not turn a mixed label into two groups.
const legs=new Set(['Quadríceps','Posteriores da coxa','Adutores','Abdutores']);
function standardGroup(label){
  if(legs.has(label))return 'Pernas';
  return Object.hasOwn(initialBands,label)?label:null;
}
function storedGroup(ex){
  return standardGroup(groupFor(ex))||standardGroup(groupFor({muscle_group:ex?.muscle_group}));
}
export function getDisplayGroup(ex){
  const stored=storedGroup(ex);
  if(stored&&stored!=='Pernas')return stored;
  const movement=standardGroup(movementGroup(ex));
  // The broad lower-body tag also appears on specific glute and calf work.
  if(stored==='Pernas'&&movement!=='Glúteos'&&movement!=='Panturrilhas')return stored;
  return movement;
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
  // Reference at today's documented frequency, not a claim about when the
  // plan started. Prorate through today, never count future days or entries.
  const weeklyPlan=plan?.sessions_per_week??null;
  const monthExpected=weeklyPlan==null?null:Math.round(weeklyPlan*(elapsed(monthStart,today)+1)/7);
  const result={weekStart,end,weekSessions:null,monthStart,monthEnd,monthSessions:null,weeklyPlan,monthExpected,weeklyGap:null,
    ...monthPlan(data.workoutPlans,status.workoutPlans,monthStart,monthEnd),
    streak:null,streakStart:null,groups:[],preferredGroup:null,partial:false,unknownSets:null,unassignedSets:null,inferredSets:null};
  if(status.workouts!=='ready')return {...result,partial:true};

  const seen=new Set(),weeks=new Set(),buckets=new Map();
  let month=0,week=0,unknown=0,unassigned=0,inferred=0,missingLinks=false;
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
    if(day<start||!hasGroups||!s.exercisesAvailable)continue;
    const byExercise=new Map();
    if(hasSets&&s.setsAvailable)for(const set of s.acceptedSets){
      if(isSetExtension(set))continue;
      const eid=set.exercise_source_record_id;
      if(!byExercise.has(eid))byExercise.set(eid,[]);
      byExercise.get(eid).push(set);
    }
    for(const ex of s.acceptedExercises){
      const name=getDisplayGroup(ex),recorded=name&&name===storedGroup(ex),rows=byExercise.get(ex.source_record_id)||[];
      let working=0,unclassified=0;
      for(const row of rows){
        if(/(?:aquec|warm[ _-]?up|ajuste|rest[ _-]?pause|drop)/.test(key([row.phase,row.technique].join(' '))))continue;
        if(/^(?:aquecimento|warm[ _-]?up|ajuste)\b/.test(key(String(row.notes||''))))continue;
        if(row.phase==='working')working++;
        else if(!['warmup','other'].includes(row.phase))unclassified++;
      }
      const fromName=name&&!recorded?working+unclassified:0;
      if(inWeek){
        unknown+=unclassified;
        inferred+=fromName;
        if(!name)unassigned+=working+unclassified;
        if(!rows.length)missingLinks=true;
        if(!rows.length||unclassified||!recorded&&working)result.partial=true;
      }
      if(!name)continue;
      const k=key(name);
      if(!buckets.has(k))buckets.set(k,{name,last:day,lastInferred:!recorded,sets:null,possible:0,inferred:0,
        partial:false,weekRecorded:false,inWindow:false,recent:new Set()});
      const group=buckets.get(k);
      if(day>group.last){group.last=day;group.lastInferred=!recorded;}
      else if(day===group.last&&recorded)group.lastInferred=false;
      if(day<=end){
        group.inWindow=true;
        if(working||unclassified)group.recent.add(day);
      }
      if(!inWeek)continue;
      group.weekRecorded=true;
      if(working)group.sets=(group.sets||0)+working;
      group.possible+=unclassified;
      group.inferred+=fromName;
      if(unclassified||fromName||!rows.length)group.partial=true;
    }
  }
  result.monthSessions=month||null;
  result.weekSessions=week||null;
  if(weeklyPlan&&week)result.weeklyGap=Math.max(0,weeklyPlan-week);
  // Count uninterrupted blocks of 7 closed days, anchored at yesterday.
  let streak=0;
  while(weeks.has(streak))streak++;
  if(streak){result.streak=streak;result.streakStart=shift(end,1-7*streak);}
  result.incomplete=!hasSets||missingLinks;
  result.partial=result.partial||result.incomplete;
  if(hasSets&&week){result.unknownSets=unknown;result.unassignedSets=unassigned;result.inferredSets=inferred;}
  const candidates=[];
  for(const g of buckets.values()){
    const {name,last,possible,inferred,lastInferred,weekRecorded,inWindow}=g,days=elapsed(last,today);
    const [min,max]=Object.hasOwn(bands,name)?bands[name]:[null,null];
    const partial=g.partial||!hasSets||missingLinks;
    // Only a fully typed week of explicitly non-working sets can establish
    // zero identified working sets. No recorded exercise remains null.
    const sets=g.sets??(weekRecorded&&!possible&&!partial?0:null);
    const zone=sets===null&&!possible?'missing':!min?'unrated':partial?'partial':sets<min?'below':sets>max?'above':'within';
    // The summary counts eligible records, including untyped primary sets.
    // Zero means none logged for this recent group in an observable week.
    const displaySets=week&&inWindow&&!result.incomplete?(sets??0)+possible:null;
    const light=displaySets===null||!Number.isFinite(min)||!Number.isFinite(max)||min<=0||max<min?'unknown':
      displaySets===0?'none':displaySets<min?'low':displaySets>max?'high':'ok';
    const row={name,last,days,sets,possible,inferred,lastInferred,min,max,partial,zone,displaySets,light,weekRecorded,inWindow,recentDays:g.recent.size};
    result.groups.push(row);
    if(row.recentDays&&min&&days>0&&!(sets>max))candidates.push(row);
  }
  result.groups.sort((a,b)=>Number(b.sets!==null)-Number(a.sets!==null)||b.days-a.days||a.name.localeCompare(b.name,'pt-BR'));
  candidates.sort((a,b)=>Number(b.recentDays>=2)-Number(a.recentDays>=2)||
    b.days-a.days||(a.sets||0)/a.min-(b.sets||0)/b.min||a.name.localeCompare(b.name,'pt-BR'));
  result.preferredGroup=candidates[0]?.name||null;
  return result;
}
