import {esc,fmtDate,fmtNum,norm} from './core.js';
import {validDay} from './history-tools.js';
import {recordedLoadUnits} from './training-comparability.js';
import {isApproximateTrainingLoad} from './training-load-qualifier.js';

// Compare the last primary working set in each session, never a peak, an
// extension or an estimated load. This describes changes in recorded load
// and reps only. The separate equal-rep analysis remains unchanged.
const key=value=>norm(value).replace(/\s+/g,' ');
const id=value=>typeof value==='string'&&!!value.trim();
const number=value=>typeof value==='number'||typeof value==='string'&&/^\d+(?:[.,]\d+)?$/.test(value.trim())
  ? Number(String(value).replace(',','.')) : NaN;
const units={...recordedLoadUnits,plate_index:'placas'};
const generic=/^(?:maquina|machine|equipamento|aparelho)$/;
const known=value=>id(value)&&!/^(-|—|n\/?a|null|none|unknown|unspecified|desconhecid[oa]|sem (?:registro|informacao)|(?:(?:maquina|equipamento|local|modelo) )?nao (?:informad|identificad|registrad|especificad)[oa])$/.test(key(value));
const variant=exercise=>JSON.stringify([exercise.exercise,exercise.variation,exercise.variant].map(key));
const conditions=set=>JSON.stringify([set.technique,set.side,set.both_sides,set.reps_convention,set.load_convention].map(key));

// The short sheet and the full exercise list share units, flags and deltas.
export function recordedWeight(set){
  const value=number(set.weight);
  if(!Number.isFinite(value))return '';
  const unit=Object.hasOwn(units,set.weight_unit)?units[set.weight_unit]:set.weight_unit||'unidade não informada';
  return `${isApproximateTrainingLoad(set)?'≈ ':''}${fmtNum(value,0,20)} ${unit}`;
}

export function setFlags(set){
  const phase=({working:'Trabalho',warmup:'Aquecimento',other:'Outra fase',rest_pause:'',drop:''})[set.phase]??'Fase não registrada';
  const technique=key(set.technique).replace(/[ -]+/g,'_');
  const labels={straight_set:'Série contínua',drop_set:'Drop',dropset:'Drop',near_failure:'Quase falha',to_failure:'Falha',rest_pause:'',drop:''};
  const mode=Object.hasOwn(labels,technique)?labels[technique]:String(set.technique||'').includes('_')?'Técnica descrita na ficha':set.technique;
  const rir=set.rir!=null?'RIR '+set.rir:set.rir_min!=null&&set.rir_max!=null?'RIR '+set.rir_min+'–'+set.rir_max:'';
  const side=({left:'esquerdo',right:'direito',both:'ambos'})[set.side]||set.side;
  const pause=set.rest_pause_seconds??set.rest_seconds;
  const approximate=Number.isFinite(number(set.weight))&&isApproximateTrainingLoad(set);
  return [...new Set([phase,side?'Lado '+side:set.both_sides?'Ambos os lados':'',
    set.reps_convention==='per_leg'?'por perna':'',set.failure===true?'Falha':set.near_failure===true?'Quase falha':'',
    rir,mode,pause!=null?pause+' s de pausa':'',approximate?'carga aproximada':''].filter(Boolean))];
}

// Only compare explicitly recorded effort. Missing/contradictory values
// never become 'no failure' or an inferred number of repetitions in reserve.
function effort(set){
  const {failure,near_failure:near,rir,rir_min:min,rir_max:max}=set;
  if([failure,near].some(v=>v!=null&&typeof v!=='boolean')||failure&&near)return null;
  const range=min!=null||max!=null;
  if(range&&(min==null||max==null||rir!=null))return null;
  const reserve=range?[number(min),number(max)]:rir!=null?[number(rir),number(rir)]:null;
  if(reserve&&(reserve.some(v=>!Number.isFinite(v)||v<0)||reserve[0]>reserve[1]||failure&&reserve[1]>0))return null;
  const known=Boolean(reserve||failure||near||failure===false&&near===false);
  return {known,value:JSON.stringify([failure,near,reserve])};
}

function comparisonIssue(current,previous,machine){
  if(previous.unit!==current.unit)return {reason:'Unidades de carga diferentes entre as fichas.'};
  if(conditions(current.set)!==conditions(previous.set))return {reason:'Técnica, lado ou forma de contar diferentes entre as fichas.'};
  if(generic.test(key(machine)))return {reason:'Só referência · modelo da máquina não informado.',descriptive:true};
  if(current.approximate||previous.approximate)return {reason:'Só referência · há carga aproximada.',descriptive:true};
  const a=effort(current.set),b=effort(previous.set);
  if(!a||!b)return {reason:'Dados de esforço inconsistentes.'};
  if(a.value!==b.value)return {reason:'Esforço diferente ou incompleto entre as séries.'};
  // A symmetric gap supports a literal number-to-number change only. Never
  // imply equivalent effort or execution, and never accept a one-sided gap.
  const missing=[!known(current.set.technique)&&'técnica',!a.known&&'esforço'].filter(Boolean);
  return missing.length?{missing}:null;
}
const isWorking=set=>set.phase==='working'&&!/(?:aquec|warm[ _-]?up|ajuste|rest[ _-]?pause|drop)/.test(key(set.technique));
const unavailable=(reason,current=null)=>({kind:'unavailable',reason,current});
const sameDay=(record,date)=>!record.workout_date||validDay(record.workout_date)===date;

function group(rows,field){
  const groups=new Map();
  for(const row of rows){
    if(!row||!id(row[field]))continue;
    if(!groups.has(row[field]))groups.set(row[field],[]);
    groups.get(row[field]).push(row);
  }
  return groups;
}

// Index once per open session. Never sort the source rows, join on missing IDs,
// or let a future session, a high earlier load or an extension win by accident.
export function workingSetReader(workout,data,status){
  if(!['workouts','exercises','sets'].every(k=>status[k]==='ready'&&Array.isArray(data[k]))){
    return ()=>unavailable('Histórico de séries indisponível nesta atualização.');
  }
  const parents=group(data.workouts,'source_record_id'),exercises=group(data.exercises,'source_record_id');
  const byExercise=group(data.sets,'exercise_source_record_id'),sets=group(data.sets,'source_record_id');
  const sessionDate=validDay(workout.workout_date);
  const history=[];
  for(const ex of data.exercises){
    const parent=parents.get(ex?.workout_source_record_id);
    if(parent?.length!==1||parent[0].is_canonical!==true||parent[0].record_status==='quarantined')continue;
    const date=validDay(parent[0].workout_date);
    if(!date||date>sessionDate||parent[0].source_record_id===workout.source_record_id)continue;
    history.push({ex,date,location:key(parent[0].location)});
  }
  history.sort((a,b)=>b.date.localeCompare(a.date));

  function lastWorking(ex,date){
    if(exercises.get(ex.source_record_id)?.length!==1||!sameDay(ex,date))return unavailable('Exercício sem vínculo único com a sessão.');
    const rows=(byExercise.get(ex.source_record_id)||[]).filter(isWorking);
    if(!rows.length)return null;
    if(rows.some(s=>sets.get(s.source_record_id)?.length!==1||s.workout_source_record_id!==ex.workout_source_record_id||!sameDay(s,date))){
      return unavailable('Há uma série com vínculo ou data inconsistente.');
    }
    if(rows.length>1){
      if(rows.some(s=>!Number.isInteger(number(s.set_index))||number(s.set_index)<0))return unavailable('Ordem das séries de trabalho não informada.');
      rows.sort((a,b)=>number(b.set_index)-number(a.set_index));
      if(number(rows[0].set_index)===number(rows[1].set_index))return unavailable('Duas séries têm a mesma posição final.');
    }
    const set=rows[0],weight=number(set.weight),reps=number(set.reps_numeric??set.reps_raw),unit=key(set.weight_unit);
    if(!Number.isFinite(weight)||weight<0||!Object.hasOwn(units,unit))return unavailable('Carga ou unidade ausente na última série de trabalho.');
    if(/parcia|partial/.test(key([set.technique,set.reps_raw].join(' ')))||Number.isFinite(reps)&&!Number.isInteger(reps)){
      return unavailable('Repetições parciais na última série de trabalho.');
    }
    if(!Number.isInteger(reps)||reps<=0)return unavailable('Repetições incompletas na última série de trabalho.');
    if(set.reps_raw!=null&&String(set.reps_raw).trim()&&number(set.reps_raw)!==reps)return unavailable('A contagem das repetições exige revisão.');
    if(/unilateral/.test(key([ex.exercise,ex.variation,ex.variant,set.technique].join(' ')))&&!known(set.side)&&set.both_sides!==true)return unavailable('Lado da execução unilateral não informado.');
    return {set,date,weight,unit,reps,approximate:isApproximateTrainingLoad(set)};
  }

  return ex=>{
    if(!sessionDate||workout.is_canonical!==true||workout.record_status==='quarantined'||parents.get(workout.source_record_id)?.length!==1||ex.workout_source_record_id!==workout.source_record_id){
      return unavailable('Sessão sem identificação ou data única.');
    }
    const current=lastWorking(ex,sessionDate);
    if(!current)return unavailable('Sem série marcada como trabalho nesta ficha.');
    if(current.reason)return current;
    const missing=reason=>unavailable(reason,current);
    if(!known(ex.exercise))return missing('Variação não identificada.');
    if(data.exercises.some(item=>item?.workout_source_record_id===workout.source_record_id&&item.source_record_id!==ex.source_record_id&&variant(item)===variant(ex)&&key(item.machine)===key(ex.machine))){
      return missing('Mais de uma execução nesta sessão, sem referência única.');
    }
    if(!known(ex.machine))return missing('Máquina não informada.');
    if(!known(workout.location))return missing('Local não informado.');
    const named=history.filter(item=>variant(item.ex)===variant(ex));
    if(!named.length)return missing('Sem registro anterior desta variação.');
    const local=named.filter(item=>item.location===key(workout.location));
    if(!local.length)return missing('Sem registro anterior desta variação neste local.');
    const matching=local.filter(item=>key(item.ex.machine)===key(ex.machine));
    if(!matching.length)return missing('Máquina anterior diferente ou não identificada.');

    const candidates=matching.map(({ex,date})=>{
      const point=lastWorking(ex,date);
      return point&&{...point,date};
    }).filter(Boolean);
    if(!candidates.length)return missing('Sem série anterior marcada como trabalho nesta máquina.');
    if(candidates[0].date===sessionDate)return missing('Mais de uma ficha ou execução na mesma data, sem ordem segura.');
    // A non-comparable recent visit must not displace a comparable older one.
    // Keep the original date visible, and skip every ambiguous date in full.
    let fallback;
    for(const [index,previous] of candidates.entries()){
      const ambiguous=previous.date===candidates[index-1]?.date||previous.date===candidates[index+1]?.date;
      if(ambiguous||previous.reason){
        fallback??=missing(ambiguous?'Mais de uma ficha ou execução na mesma data, sem ordem segura.':'Ficha anterior · '+previous.reason);
        continue;
      }
      const issue=comparisonIssue(current,previous,ex.machine);
      if(!issue)return {current,previous,reason:'',kind:'matched'};
      if(issue.missing)return {current,previous,missing:issue.missing,kind:'recorded'};
      fallback??=issue.descriptive?{current,previous,reason:issue.reason,kind:'descriptive'}:missing(issue.reason);
    }
    return fallback;
  };
}

function changeInSet({kind,current,previous}){
  if(!['matched','recorded'].includes(kind)||!current||!previous)return null;
  const weight=current.weight-previous.weight,reps=current.reps-previous.reps;
  const change=n=>(n>0?'+':'−')+fmtNum(Math.abs(n),0,6);
  const direction=weight*reps<0?'mixed':weight>0||reps>0?'up':weight<0||reps<0?'down':'same';
  const parts=[weight?change(weight)+' '+units[current.unit]:'',reps?change(reps)+(Math.abs(reps)===1?' rep':' reps'):''];
  return {direction,label:parts.filter(Boolean).join(' · ')||'='};
}

function missingNote(missing){
  if(!missing?.length)return '';
  const fields=['técnica','esforço'].filter(key=>missing.includes(key));
  return `Só os registros · ${fields.join(' e ')} sem confirmação.`;
}

export function trainingVerdict(rows){
  if(!rows.length)return '';
  const counts={up:0,same:0,down:0,mixed:0},reasons=new Map(),missing=[];
  const label=(n,one,many)=>n+' '+(n===1?one:many);
  const total=label(rows.length,'exercício','exercícios');
  let compared=0,recorded=0;
  for(const {result} of rows){
    const change=changeInSet(result);
    if(change){
      counts[change.direction]++;compared++;
      if(result.kind==='recorded'){recorded++;missing.push(...result.missing);}
    }else if(result.reason)reasons.set(result.reason,(reasons.get(result.reason)||0)+1);
  }
  if(!compared){
    const [reason,n]=[...reasons].sort((a,b)=>b[1]-a[1])[0]||[];
    const context=n&&n!==rows.length?'Em '+n+' de '+rows.length+' · ':'';
    return `<section class="trainingVerdict" data-training-verdict><b>${total} sem base para comparação.</b><small>${context}${esc(reason||'Não há duas séries de trabalho compatíveis.')}</small></section>`;
  }
  const changes=[label(counts.up,'subiu','subiram'),label(counts.same,'se manteve','se mantiveram'),label(counts.down,'caiu','caíram')];
  if(counts.mixed)changes.push(label(counts.mixed,'misto','mistos'));
  return `<section class="trainingVerdict" data-training-verdict>
    <b>${recorded?'Registros · ':''}${changes.join(' · ')}</b>
    <small>Carga e repetições na última série de trabalho · ${compared} de ${total} com comparação</small>
    ${recorded?`<small data-work-set-note>${recorded!==compared?'Em '+recorded+' de '+compared+' · ':''}${missingNote(missing)}</small>`:''}
    ${counts.mixed?'<small>Nos mistos, carga e repetições mudaram em sentidos opostos.</small>':''}
  </section>`;
}

export function featuredWorkSet(rows){
  return rows.find(row=>row.result.kind==='matched')||rows.find(row=>row.result.kind==='recorded')||rows.find(row=>row.result.previous)||rows[0];
}

export function workSetComparison(result){
  const {current,previous,kind,reason}=result;
  const change=changeInSet(result);
  const item=(point,which)=>`<div data-work-set-${which}><time datetime="${point.date}">${fmtDate(point.date)}</time><strong>${point.approximate?'≈ ':''}${fmtNum(point.weight,0,20)} ${units[point.unit]} × ${point.reps}</strong></div>`;
  return `<div data-work-set-comparison="${kind}">
    ${change?`<span data-work-set-change="${change.direction}">vs. anterior: ${esc(change.label)}${change.direction==='same'?' · mesma carga e repetições':''}</span>`:''}
    ${kind==='recorded'?`<span data-work-set-note>${missingNote(result.missing)}</span>`:''}
    ${current?'<span>Última série de trabalho</span>'+item(current,'current'):''}
    ${previous?item(previous,'previous'):''}
    ${reason?`<span data-work-set-reason>${esc(reason)}</span>`:''}
  </div>`;
}
