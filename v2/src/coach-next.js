import {fmtNum,norm} from './core.js';
import {getDisplayGroup} from './coach-balance.js';
import {exerciseKey,exerciseLabel} from './training-working-sets.js';
import {isApproximateTrainingLoad} from './training-load-qualifier.js';
import {isSetExtension} from './training-session.js';

// A single movement observation can anchor a repeat, never a gain. Only
// coachProgress can supply a higher target from a strict comparison.
const programs=[
  ['Inferiores',['Pernas','Panturrilhas','Glúteos']],
  ['Puxadas',['Costas','Bíceps','Trapézio','Antebraços']],
  ['Empurradas',['Peito','Ombros','Tríceps']]
];
const decimal=x=>/^\d+(?:[.,]\d+)?$/.test(String(x??'').trim())?Number(String(x).replace(',','.')):NaN;
const kgText=(kg,reps)=>fmtNum(kg,0,4)+' kg × '+reps;
const difficult=set=>set.failure||set.near_failure||Number(set.rir??set.rir_min??2)<1||/falha|failure/.test(norm(set.technique));

function repeatPoint(ex,sets){
  const rows=sets.filter(s=>s.exercise_source_record_id===ex.source_record_id&&!isSetExtension(s)&&
    (!s.phase||['working','unknown'].includes(norm(s.phase)))&&
    !/aquec|warm[ _-]?up|ajuste|drop|rest[ _-]?pause/.test(norm([s.technique,s.notes].join(' '))));
  const active=rows.filter(s=>s.phase==='working');
  const eligible=active.length?active:rows;
  const indexes=eligible.map(r=>decimal(r.set_index));
  if(!eligible.length||eligible.length>1&&(indexes.some(i=>!Number.isInteger(i))||new Set(indexes).size!==indexes.length))return null;
  const s=eligible.at(-1),kg=decimal(s.weight),reps=decimal(s.reps_numeric??s.reps_raw);
  if(!Number.isFinite(kg)||kg<=0||norm(s.weight_unit)!=='kg'||isApproximateTrainingLoad(s)||
    !Number.isSafeInteger(reps)||reps<1||norm(s.reps_raw)&&decimal(s.reps_raw)!==reps)return null;
  if(!['','total','total_load','user_reported_kg_no_total_inference'].includes(norm(s.load_convention))||
    !['','total','total_reps'].includes(norm(s.reps_convention))||s.side||s.both_sides)return null;
  const context=norm([ex.exercise,ex.machine,ex.variant,ex.variation,ex.notes,s.technique,s.notes].join(' '));
  if(/assist|gravit(?:r)?on|contra[ _-]?peso|auxilio|parcia|partial|elastico|por lado|unilateral|per side|por perna|por braco|cada lado|dor aguda|lesao/.test(context))return null;
  const limit=difficult(s);
  if(limit&&reps<=2)return null;
  return {kg,reps,limit,typed:s.phase==='working',text:kgText(kg,reps),target:kgText(kg,reps-Number(limit))};
}

function recentMovements({sessions,start,end},strict,alert){
  const seen=new Set(),byGroup=new Map();
  for(const {w,summary:s} of [...sessions].sort((a,b)=>String(b.w.workout_date).localeCompare(a.w.workout_date))){
    const date=s.date||w.workout_date;
    if(date<start||date>end||!s.sessionAvailable||!s.exercisesAvailable||!s.setsAvailable||s.partial)continue;
    for(const ex of s.acceptedExercises){
      const name=exerciseLabel(ex.exercise),id=exerciseKey(name);
      if(!id||seen.has(id))continue;
      seen.add(id);
      const group=getDisplayGroup(ex);
      if(!group||s.acceptedExercises.filter(e=>exerciseKey(e.exercise)===id).length!==1)continue;
      const point=repeatPoint(ex,s.acceptedSets);
      if(!point)continue;
      const safe=strict?.group===group&&strict.rows.find(r=>r.name===name&&r.current?.date===date&&r.current?.weight===point.kg&&r.current?.reps===point.reps);
      const increase=!alert&&!point.limit&&safe?.action==='increase'&&safe.target?.includes('kg × ');
      const target=increase?safe.target:point.target;
      const reason=increase?safe.reason:point.limit?'Uma repetição abaixo da série no limite.':
        safe?.action==='maintain'?safe.reason:'Repetir a última combinação registrada.';
      if(!byGroup.has(group))byGroup.set(group,[]);
      byGroup.get(group).push({name,group,date,machine:ex.machine||'',location:w.location||'',target,reason,
        current:point.text,typed:point.typed,limit:!!point.limit,increase:!!increase,order:Number(ex.order_index)||0});
    }
  }
  for(const list of byGroup.values())list.sort((a,b)=>Number(b.increase)-Number(a.increase)||
    Number(a.limit)-Number(b.limit)||b.date.localeCompare(a.date)||a.order-b.order);
  return byGroup;
}

export function nextWorkout(input,balance,strict,alert){
  const {status}=input;
  if(!['workouts','exercises','sets'].every(k=>status[k]==='ready'))return null;
  const byGroup=recentMovements(input,strict,alert);
  const upper=g=>(g.sets||0)+(g.possible||0);
  const groups=balance.groups.filter(g=>g.days>=2&&g.recentDays&&g.min&&upper(g)<=g.max&&byGroup.has(g.name))
    .sort((a,b)=>Number(upper(b)<b.min)-Number(upper(a)<a.min)||Number(b.recentDays>=2)-Number(a.recentDays>=2)||
      b.days-a.days||upper(a)/a.min-upper(b)/b.min);
  let fallback=null;
  for(const focus of groups){
    const own=byGroup.get(focus.name);
    const region=programs.find(([,members])=>members.includes(focus.name));
    const companions=region&&own.length<3?groups.filter(g=>g!==focus&&region[1].includes(g.name)&&upper(g)<g.min):[];
    const pool=[focus,...companions].map(g=>byGroup.get(g.name));
    // Cover each related group before adding a second movement to any one.
    const rows=[];
    for(let i=0;i<4&&rows.length<4;i++)for(const list of pool)if(list[i]&&rows.length<4)rows.push(list[i]);
    if(rows.length>=3&&pool.length>1)rows.length=3;
    const chosen={focus,title:companions.length?region[0]:focus.name,rows};
    if(rows.length>=3)return chosen;
    if(!fallback||rows.length>fallback.rows.length)fallback=chosen;
  }
  return fallback;
}
