import {fmtNum,norm} from './core.js';
import {validDay} from './history-tools.js';
import {documentedTrainingPlan,selectPlanRecord} from './documented-training-plan.js';
import {formatReps,isSetExtension} from './training-session.js';
import {isApproximateTrainingLoad} from './training-load-qualifier.js';
import {workingSetReader,changeInSet,exerciseKey,exerciseLabel,comparisonExerciseKey,recordedWeight,genericMachine} from './training-working-sets.js';

const number=n=>fmtNum(n,0,6);
const assistance=/assist|contra[ _-]?peso|counter[ _-]?weight|gravitron|graviton|auxilio|elastico|descarga/;
const assisted=(ex,set)=>/invers|revers/.test(norm(set?.load_convention))||assistance.test(norm([ex.exercise,ex.variation,ex.variant,ex.machine,ex.notes,
  set?.load_convention,set?.technique,set?.notes].join(' ')));
const point=(item,p)=>{
  if(!p)return null;
  const load=recordedWeight(p.set||{weight:p.weight,weight_unit:p.unit,weight_is_approximate:p.approximate});
  const rep=p.reps==null?'':formatReps(p.reps);
  if(!load&&!rep)return null;
  return {date:item.date,weight:p.weight,unit:p.unit,reps:p.reps,machine:item.ex.machine,location:item.w.location,
    text:[load,rep].filter(Boolean).join(' × ')+(rep&&!load?' reps':'')};
};

// A linked observation without a confirmed working phase can be read, but
// cannot enter a verdict, a rep range or a suggested load.
const primaryRows=item=>item.sets.filter(s=>!isSetExtension(s)&&s.phase!=='warmup'&&
  !/(aquec|warm[ _-]?up|ajuste|drop|rest[ _-]?pause)/.test(norm(s.technique)));
const ordered=rows=>rows.length<2||rows.every((s,i)=>/^\d+$/.test(String(s.set_index??''))&&
  Number.isSafeInteger(Number(s.set_index))&&(!i||Number(s.set_index)>Number(rows[i-1].set_index)));
function referenceSet(item){
  if(!item)return null;
  const candidates=primaryRows(item);
  const working=candidates.filter(s=>s.phase==='working');
  const rows=working.length?working:candidates;
  return ordered(rows)?rows.at(-1):null;
}
function reference(item){
  const s=referenceSet(item);
  if(!s)return null;
  return point(item,{set:s,weight:s.weight,unit:s.weight_unit,reps:s.reps_raw??s.reps_numeric});
}

function entries(sessions,today,groupFor){
  const list=[];
  for(const {w,summary} of sessions){
    const date=validDay(w.workout_date);
    if(!date||date>today||!summary?.exercisesAvailable||w.is_canonical!==true||w.record_status==='quarantined')continue;
    for(const ex of summary.acceptedExercises){
      const key=exerciseKey(ex.exercise);
      if(!key)continue;
      list.push({key,date,w,ex,summary,group:groupFor(ex),name:exerciseLabel(ex.exercise),
        sets:summary.acceptedSets.filter(s=>s.exercise_source_record_id===ex.source_record_id)});
    }
  }
  return list.sort((a,b)=>b.date.localeCompare(a.date));
}

// Each endpoint must pass the existing two-session reader. Keep whole dates,
// including same-day ties and every conflicting ID. Directory names only
// deduplicate the list; alias matching, effort, phases, machine and location
// are checked inside the reader with the original rows.
function comparisons(data,status,start){
  const ids=new Set(),duplicates=new Set(),cache=new Map();
  for(const w of data.workouts||[]){
    if(ids.has(w.source_record_id))duplicates.add(w.source_record_id);
    ids.add(w.source_record_id);
  }
  return (item,family)=>{
    const dates=new Set(family.filter(f=>f.date<item.date&&f.date>=start).map(f=>f.date));
    const matches=[];
    let reason='';
    if(family.filter(f=>f.date===item.date).length>1)return {matches,reason:'Mais de uma execução no mesmo dia.'};
    if(!dates.size)return {matches,reason:'Sem outro registro nestas 4 semanas.'};
    for(const prior of dates){
      const cacheKey=JSON.stringify([item.w.source_record_id,prior]);
      if(!cache.has(cacheKey)){
        const workouts=data.workouts.filter(w=>duplicates.has(w.source_record_id)||
          [item.date,prior].includes(validDay(w.workout_date)));
        const read=workingSetReader(item.w,{...data,workouts},status);
        // Retain small results, not the reader's complete ID indices per pair.
        cache.set(cacheKey,new Map(item.summary.acceptedExercises.map(ex=>[ex.source_record_id,read(ex)])));
      }
      const pair=cache.get(cacheKey).get(item.ex.source_record_id);
      if(pair.kind!=='matched'){reason||=pair.reason;continue;}
      const {current,previous}=pair;
      const before=family.find(f=>f.ex.source_record_id===previous.set.exercise_source_record_id);
      if(!before||before.date!==prior)continue;
      if(assisted(item.ex,current.set)||assisted(before.ex,previous.set)||
        current.unit==='plate_index'||!(current.weight>0&&previous.weight>0)){
        reason||='Carga sem direção de progressão confirmada.';
        continue;
      }
      matches.push(pair);
    }
    return {matches,reason};
  };
}

// Prefer the same recorded variation and station when only a reference
// is available. Equal scores keep the most recent linked observation.
const variant=ex=>JSON.stringify([comparisonExerciseKey(ex.exercise),norm(ex.variation),norm(ex.variant)]);
function bestReference(item,family){
  const current=variant(item.ex);
  let best=null,score=-1;
  for(const row of family){
    if(row.date>=item.date)continue;
    const sameStation=norm(item.ex.machine)&&norm(item.ex.machine)===norm(row.ex.machine);
    const sameLocation=norm(item.w.location)&&norm(item.w.location)===norm(row.w.location);
    const rank=(current===variant(row.ex)?4:0)+(sameStation?2:0)+(sameLocation?1:0);
    if(rank>score&&reference(row)){best=row;score=rank;}
    if(score===7)break;
  }
  return best;
}

const shortDate=day=>day.slice(5).split('-').reverse().join('/');
const fullDate=day=>day.split('-').reverse().join('/');
// Explain the displayed pair, even when the strict reader rejected a
// different, more recent candidate before looking at the rest of history.
function referenceReason(item,before,start,reason,family){
  if(!item.summary.setsAvailable)return 'Séries indisponíveis nesta leitura.';
  if(item.date<start)return 'Registro de '+fullDate(item.date)+', anterior às 4 semanas.';
  if(reason.startsWith('Mais de uma'))return 'Ordem das execuções incerta em '+shortDate(item.date)+'.';
  if(before?.date<start)return 'Referência de '+fullDate(before.date)+', anterior às 4 semanas.';
  if(!before){
    if(family.length===1)return 'Único registro da variação em '+shortDate(item.date)+'.';
    const prior=family.find(x=>x.date<item.date);
    return prior?'Sem série anterior legível em '+fullDate(prior.date)+'.':'Primeiro registro em '+shortDate(item.date)+'.';
  }
  const a=referenceSet(item),b=referenceSet(before);
  if(!a)return (primaryRows(item).length?'Ordem incompleta em ':'Sem série identificada em ')+shortDate(item.date)+'.';
  if(variant(item.ex)!==variant(before.ex))return 'Variações diferentes.';
  if(norm(a.weight_unit)!==norm(b.weight_unit))return 'Unidades diferentes.';
  if(isApproximateTrainingLoad(a)||isApproximateTrainingLoad(b))return 'Carga aproximada.';
  if(!norm(item.ex.machine)||!norm(before.ex.machine))return 'Máquina não informada.';
  if(norm(item.ex.machine)!==norm(before.ex.machine))return 'Máquinas diferentes.';
  if(!norm(item.w.location)||!norm(before.w.location))return 'Local não informado.';
  if(norm(item.w.location)!==norm(before.w.location))return 'Locais diferentes.';
  const missing=[before,item].filter(x=>referenceSet(x).phase!=='working');
  if(missing.length)return 'Trabalho não identificado em '+missing.map(x=>shortDate(x.date)).join(' e ')+'.';
  if(genericMachine(item.ex.machine))return 'Modelo da máquina não informado.';
  if(['side','both_sides','load_convention','reps_convention'].some(k=>norm(a[k])!==norm(b[k])))return 'Lado ou contagem diferentes.';
  if(norm(a.technique)!==norm(b.technique))return 'Técnicas diferentes.';
  if(/esforço/i.test(reason))return /técnica/i.test(reason)?'Técnica e esforço sem confirmação.':'Esforço diferente ou incompleto.';
  return reason||'Sem par de séries identificado.';
}

const decimal=value=>/^\d+(?:[.,]\d+)?$/.test(String(value??'').trim())?Number(String(value).replace(',','.')):NaN;
// Only a literal, unambiguous recorded kg × whole reps observation can
// illustrate a change. An unknown phase never becomes a working set.
function observed(item){
  const s=referenceSet(item);
  if(!s||!item.summary.setsAvailable||item.summary.partial||norm(s.weight_unit)!=='kg'||isApproximateTrainingLoad(s)||assisted(item.ex,s))return null;
  // Do not promote an older typed row past an incomplete final row, or
  // resolve a tie merely because one of its entries has a known phase.
  const rows=primaryRows(item);
  if(!ordered(rows)||s!==rows.at(-1))return null;
  if(s.phase&&!['working','unknown'].includes(s.phase))return null;
  if(/parcia|partial|aquec|warm[ _-]?up|ajuste|drop|rest[ _-]?pause|por lado|por perna|per side/.test(norm([s.technique,s.notes,item.ex.variation,item.ex.variant].join(' '))))return null;
  if(!['','total','total_load','user_reported_kg_no_total_inference'].includes(norm(s.load_convention))||
    !['','total','total_reps'].includes(norm(s.reps_convention)))return null;
  if(/unilateral/.test(norm([item.ex.exercise,item.ex.variation,item.ex.variant].join(' ')))&&
    !['left','right'].includes(norm(s.side))&&s.both_sides!==true)return null;
  const weight=decimal(s.weight),reps=decimal(s.reps_numeric??s.reps_raw);
  if(!(Number.isFinite(weight)&&weight>0&&Number.isSafeInteger(reps)&&reps>0))return null;
  if(norm(s.reps_raw)&&decimal(s.reps_raw)!==reps)return null;
  return {set:s,p:point(item,{set:s,weight,reps,unit:'kg'})};
}

// One observation per exercise. Pair the latest dated record with a prior
// record at the same load, without promoting the pair into a strict result.
function signal(item,family,start){
  const counts=new Map();
  for(const x of family)counts.set(x.date,(counts.get(x.date)||0)+1);
  if(counts.get(item.date)!==1)return null;
  const a=observed(item);
  if(!a)return null;
  const machine=norm(item.ex.machine),gym=x=>norm(x.w.location).replace(/\s+/g,''),location=gym(item);
  if(!machine&&!location)return null;
  for(const other of family){
    if(other.date<start)break;
    if(other.date>=item.date||counts.get(other.date)!==1||variant(item.ex)!==variant(other.ex))continue;
    if(machine!==norm(other.ex.machine)||location!==gym(other))continue;
    const b=observed(other);
    if(!b||a.p.weight!==b.p.weight)continue;
    if(['side','both_sides','load_convention','reps_convention'].some(k=>norm(a.set[k])!==norm(b.set[k])))continue;
    if(a.p.reps===b.p.reps)return null;
    const quality=Number(!!machine&&!genericMachine(machine))*2+Number(!!location);
    return {quality,diff:a.p.reps-b.p.reps,value:{name:item.name,current:a.p,previous:b.p}};
  }
  return null;
}

function highlights(candidates){
  candidates.sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff)||b.quality-a.quality||b.value.current.date.localeCompare(a.value.current.date));
  const more=candidates.find(s=>s.diff>0),less=candidates.find(s=>s.diff<0);
  return (more&&less?[more,less]:candidates.slice(0,2)).map(s=>s.value);
}

function describe(item,history,compare,start){
  const family=history.get(item.key);
  const {matches,reason}=compare(item,family);
  const pair=matches.at(-1); // latest occurrence vs earliest eligible date in the window
  const change=pair&&changeInSet(pair);
  const current=pair?point(item,pair.current):reference(item);
  const before=pair?family.find(f=>f.ex.source_record_id===pair.previous.set.exercise_source_record_id):bestReference(item,family);
  const previous=pair?point(before,pair.previous):reference(before);
  const row={name:item.name,group:item.group,current,previous,date:item.date,direction:change?.direction||'reference',
    label:change?.label||'Referência',reason:change?'':referenceReason(item,before,start,reason,family)};
  return {row,matches};
}

function repRange(plan,item,matches){
  const exact=plan?.sessions.flatMap(s=>s.exercises).filter(e=>norm(e.name)===norm(item.ex.exercise))||[];
  if(exact.length===1&&!exact[0].per_side){
    const [lo,hi]=exact[0].reps;
    return {lo,hi,source:'plano recebido'};
  }
  const reps=[matches[0].current.reps,...matches.map(p=>p.previous.reps)];
  return {lo:Math.min(...reps),hi:Math.max(...reps),source:'histórico'};
}

function suggestion(item,analysis,plan){
  const {row:{name,current,previous,reason},matches}=analysis;
  const result={name,current:current||previous,action:'reference',reason,target:null,range:''};
  if(!matches.length)return result;
  const {current:p,previous:last}=matches[0];
  if(p.unit!=='kg'||p.skipped){
    result.reason=p.skipped?'Última série com repetição parcial.':'Carga registrada em outra unidade.';
    return result;
  }
  const {lo,hi,source}=repRange(plan,item,matches);
  const range=(lo===hi?String(hi):lo+'–'+hi)+' reps · '+source;
  const hold=reason=>({...result,range,action:'maintain',target:current.text,reason});
  if(p.reps<hi)return hold('Mantenha a carga até atingir '+hi+' reps.');
  if(p.set.failure||p.set.near_failure||Number(p.set.rir??p.set.rir_min??1)<=0||
     /falha|failure/.test(norm(p.set.technique)))return hold('Última série no limite.');
  if(p.weight<last.weight)return hold('Carga menor na última sessão.');
  // Infer a possible increment only from comparable, recent loads of this
  // variation. No universal plate size and no conversion between machines.
  const steps=matches.map(({previous})=>Math.abs(previous.weight-p.weight)).filter(n=>n>0);
  const step=Math.min(...steps);
  if(!steps.length&&hi>lo)return {...result,range,action:'increase',target:'Menor incremento',
    reason:'Topo atingido. Confira o menor aumento na máquina. Sem passo em kg no histórico.'};
  if(!(step<=p.weight*.10))return hold(lo===hi?'Sem faixa de repetições ou incremento confirmado.':'Topo atingido. Confirme um passo menor na máquina antes de subir.');
  return {...result,range,action:'increase',target:number(p.weight+step)+' kg × '+hi,
    reason:'Topo atingido · passo observado de '+number(step)+' kg.'};
}

function gain({current:c,previous:p}){
  return c.weight===p.weight?(c.reps-p.reps)/p.reps:(c.weight-p.weight)/p.weight;
}

export function coachProgress({sessions=[],data={},status={},today,start,end,preferredGroup,groupFor=ex=>ex.muscle_group}){
  const out={total:0,compared:0,withHistory:0,withoutHistory:0,up:0,same:0,down:0,mixed:0,references:0,rows:[],signals:[],top:[],fallback:[],next:{group:null,rows:[]}};
  if(!validDay(start)||!validDay(end)||!validDay(today)||start>end||end>=today||
    !['workouts','exercises'].every(k=>status[k]==='ready'&&Array.isArray(data[k])))return out;
  const all=entries(sessions,today,groupFor);
  const history=new Map();
  for(const item of all){
    if(!history.has(item.key))history.set(item.key,[]);
    history.get(item.key).push(item);
  }
  const compare=comparisons(data,status,start),memo=new Map();
  const read=item=>{
    if(!memo.has(item))memo.set(item,describe(item,history,compare,start));
    return memo.get(item);
  };
  const candidates=[];
  for(const family of history.values()){
    const item=family.find(f=>f.date<=end);
    if(!item||item.date<start)continue;
    const {row}=read(item);
    out.total++;
    out.rows.push(row);
    if(row.previous)out.withHistory++;
    else out.withoutHistory++;
    if(row.direction==='reference'){
      out.references++;
      const candidate=signal(item,family,start);
      if(candidate)candidates.push(candidate);
    }
    else{out.compared++;out[row.direction]++;}
  }
  out.signals=highlights(candidates);
  out.top=out.rows.filter(r=>r.direction==='up').sort((a,b)=>gain(b)-gain(a)).slice(0,3);
  if(!out.total){
    const lastDay=all.find(f=>f.date<=end)?.date;
    if(lastDay)out.fallback=all.filter(f=>f.date===lastDay).map(f=>read(f).row);
  }
  const groups=new Map();
  for(const item of all)if(item.group&&!groups.has(item.group))groups.set(item.group,item.date);
  const group=groups.has(preferredGroup)?preferredGroup:[...groups.keys()].sort((a,b)=>groups.get(a).localeCompare(groups.get(b))).find(g=>groups.get(g)>=start)||groups.keys().next().value;
  if(group){
    // A session can omit movements that were trained earlier in the cycle.
    // Use the latest observation per exercise, never an older favorable set.
    const selected=[...history.values()].map(family=>family[0]).filter(f=>f.group===group&&
      (f.date>=start||f.date===groups.get(group)));
    const plan=selectPlanRecord(data.trainingPlans,status.trainingPlans,today,'training_plan',documentedTrainingPlan).value;
    out.next={group,rows:selected.map(item=>{
      const row=suggestion(item,read(item),plan);
      if(preferredGroup!==null||!row.target)return row;
      return {...row,action:'reference',target:null,reason:'Sem grupo elegível para progressão hoje.'};
    })};
  }
  return out;
}
