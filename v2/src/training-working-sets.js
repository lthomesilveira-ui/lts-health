import {formatReps} from './training-session.js';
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
const generic=/^(?:maquina|maq\.?|machine|equipamento|aparelho)$/;
export const genericMachine=value=>generic.test(key(value));
const known=value=>id(value)&&!/^(-|—|n\/?a|null|none|unknown|unspecified|desconhecid[oa]|sem (?:registro|informacao)|(?:(?:maquina|equipamento|local|modelo) )?nao (?:informad|identificad|registrad|especificad)[oa])$/.test(key(value));
// Only registered spelling equivalents. Do not strip angles, grip, machine
// models, side, exercise families or other phrases that may identify a variant.
export const displayEquipment=value=>known(value)&&!genericMachine(value)?value:'';
const spelling=value=>key(value).replace(/\bmaq\.?\s*(?= |$)/g,'maquina').replace(/(?:\s*[—–,]\s*)/g,' ').trim();
const aliases=new Map();
for(const names of [
  ['Abdominal na bola','Abdominal bola'],
  ['Abdominal na máquina','Abdominal máquina'],
  ['Abdominal sentado na máquina','Abdominal máquina sentado','Abdominal sentado máquina'],
  ['Abdominal sentado na máquina com flexão de tronco','Abdominal dobrando tronco máquina sentado','Abdominal máquina dobrando tronco sentado','Abdominal máquina, flexão de tronco sentado'],
  ['Agachamento no Smith','Agachamento Smith'],
  ['Bíceps na polia','Bíceps polia'],
  ['Bíceps na polia com barra reta','Bíceps barra reta polia'],
  ['Bíceps Scott','Scott bíceps','Scott'],
  ['Bíceps Scott bilateral','Rosca Scott bilateral'],
  ['Bíceps Scott unilateral','Scott unilateral','Bíceps rosca Scott unilateral'],
  ['Bíceps Scott na máquina','Bíceps Scott máquina'],
  ['Bíceps Scott bilateral na máquina','Bíceps Scott na máquina bilateral','Bíceps Scott máquina bilateral'],
  ['Cadeira abdutora','Abdutora'],
  ['Cadeira adutora','Adutora'],
  ['Cadeira extensora','Extensora','Leg extension'],
  ['Cadeira extensora unilateral','Extensora unilateral'],
  ['Cadeira flexora bilateral','Cadeira flexora sentada bilateral'],
  ['Elevação lateral com halteres','Elevação lateral halter'],
  ['Elevação lateral na máquina','Elevação lateral máquina','Elevação lateral ombro máquina'],
  ['Extensão de tríceps','Extensão tríceps'],
  ['Extensão de tríceps na máquina','Extensão tríceps máquina','Extensão de tríceps máquina'],
  ['Flexão de bíceps na máquina','Flexão bíceps máquina','Flexão de bíceps máquina','Flexão do bíceps na máquina','Rosca bíceps na máquina'],
  ['Flexão de tríceps','Flexão tríceps','Tríceps flexão'],
  ['Flexão de tríceps na máquina','Flexão tríceps máquina','Tríceps flexão máquina'],
  ['Glúteo unilateral na máquina','Glúteo na máquina unilateral'],
  ['Leg press linear','Linear leg press'],
  ['Panturrilha no leg press','Panturrilha leg press'],
  ['Panturrilha na máquina','Panturrilha máquina'],
  ['Panturrilha bilateral na máquina','Panturrilha máquina bilateral'],
  ['Pulldown com barra reta na polia','Pulldown barra reta na polia','Pulldown na polia com barra reta'],
  ['Pulldown com corda na polia','Pulldown corda na polia','Pulldown corda polia','Pulldown na polia com corda','Pulldown polia com corda'],
  ['Pullover com corda na polia','Pullover polia corda'],
  ['Puxada alta na máquina','Puxada alta máquina'],
  ['Puxada alta com pegada aberta','Puxada alta aberta','Puxada alta pegada aberta'],
  ['Puxada alta com pegada neutra','Puxada alta pegada neutra'],
  ['Puxada alta na máquina com pegada neutra','Puxada alta máquina — pegada neutra','Puxada alta pegada neutra máquina','Puxada alta pegada neutra na máquina'],
  ['Remada na máquina','Remada máquina'],
  ['Remada baixa na máquina','Remada baixa máquina'],
  ['Rosca martelo na polia com corda','Rosca bíceps martelo na polia com corda'],
  ['Shoulder press na máquina','Shoulder press máquina'],
  ['Stiff no Smith','Stiff Smith'],
  ['Supino na máquina','Supino máquina'],
  ['Supino reto no Smith','Supino reto Smith','Supino reto no banco Smith'],
  ['Tríceps com barra reta na polia','Tríceps barra reta na polia','Tríceps na polia com barra reta','Tríceps polia barra reta'],
  ['Tríceps com corda na polia','Tríceps corda na polia','Tríceps push down com corda na polia','Tríceps pushdown com corda na polia','Tríceps pushdown corda na polia','Tríceps pushdown na polia com corda'],
  ['Tríceps com corda','Tríceps corda','Tríceps push down corda','Tríceps pushdown com corda','Tríceps push down com corda'],
  ['Voador peitoral','Voador peito','Voador de peito','Voador (Peitoral Fly)'],
  ['Voador inverso (deltoide posterior)','Deltoide voador ao contrário','Deltoide posterior (voador inverso)','Deltoide posterior no voador','Rear deltoid / voador ao contrário','Voador inverso (deltoide)','Voador inverso / deltoide posterior','Voador inverso de deltoide'],
])for(const name of names)aliases.set(spelling(name),names[0]);
// Additional names can share a directory entry without becoming comparable.
// Keep the original machine/brand, technique and variant on each occurrence.
const exactLabel=value=>aliases.get(spelling(value))||String(value||'').trim();
export const comparisonExerciseKey=value=>spelling(exactLabel(value));
const directoryNames=new Map();
for(const names of [
  ['Voador peitoral','Voador','Voador máquina','Voador peito máquina','Voador peitoral na máquina','Voador peitoral máquina','Voador na máquina','Pec fly na máquina','Peck deck','Peck deck peitoral'],
  ['Voador inverso (deltoide posterior)','Voador inverso','Crucifixo invertido','Crucifixo invertido máquina','Deltoide máquina voador ao contrário máquina boost','Rear delt na máquina'],
  ['Abdominal extension','Abdominal extension máquina boost'],
  ['Abdominal oblique crunch','Abdominal oblique crunch na máquina'],
  ['Abdominal sentado na máquina','Abdominal sentado máquina Life Fitness'],
  ['Abdominal sentado com flexão de tronco','Abdominal sentado na máquina com flexão de tronco'],
  ['Bíceps Scott','Bíceps Scott na máquina','Bíceps rosca Scott máquina boost','Rosca Scott máquina articulada','Rosca Scott'],
  ['Bíceps Scott bilateral','Bíceps Scott bilateral na máquina'],
  ['Bíceps Scott unilateral','Bíceps Scott máquina unilateral'],
  ['Cadeira extensora bilateral','Cadeia extensora bilateral (rótulo do usuário)','Cadeira extensora máquina Shua - bilateral'],
  ['Cadeira flexora bilateral','Cadeira flexora máquina boost bilateral'],
  ['Chest press','Chest press na máquina','Supino na máquina','Supino máquina Life Fitness'],
  ['Supino reto','Supino reto máquina','Chest Press reto'],
  ['Supino inclinado','Supino inclinado máquina','Supino inclinado máquina Boost','Chest Incline','Chest incline máquina Technogym','Incline Press'],
  ['Elevação pélvica','Elevação pélvica na máquina'],
  ['Extensão de tríceps na máquina','Extensão de tríceps máquina Life Fitness'],
  ['Flexão de bíceps na máquina','Flexão bíceps'],
  ['Flexão de tríceps','Flexão de tríceps na máquina'],
  ['Glúteo unilateral','Glúteo unilateral na máquina','Glúteo máquina unilateral (coice)'],
  ['ISO lateral bench press','ISO lateral bench press máquina articulada'],
  ['ISO lateral cross lat pulldown','ISO lateral cross lay pulldown'],
  ['Low row — remada baixa bilateral','Low row máquina bilateral'],
  ['Pulldown com barra reta na polia','Pulldown com barra reta'],
  ['Pullover com corda na polia','Pullover corda'],
  ['Puxada alta','Puxada alta na máquina'],
  ['Puxada alta com pegada aberta','Puxada alta máquina — pegada aberta','Puxada alta pegada aberta máquina boost'],
  ['Puxada alta com pegada neutra','Puxada alta na máquina com pegada neutra','Puxada máquina pegada neutra'],
  ['Remada alta sentada','Remada alta sentado','Remada alta sentado máq.'],
  ['Remada baixa','Remada baixa máquina boost','Remada baixa na máquina'],
  ['Remada baixa sentada','Remada baixa sentado na máquina'],
  ['Remada unilateral','Remada unilateral máquina boost'],
  ['Rosca martelo com corda','Rosca martelo na polia com corda','Bíceps corda martelo'],
  ['Shoulder press','Shoulder press máquina Technogym','Shoulder press na máquina','Desenvolvimento máquina','Desenvolvimento ombro'],
  ['Super high row','Super high row — remada articulada','Super high row máquina boost'],
  ['Super lower chest flight machine','Super Low chest flight machine','Super Lower chest flight machine - voador inclinado máquina boost','Super lower chest flight máquina'],
  ['Super vertical multi press — supino sentado','Super vertical multi press supino sentado máquina panatta'],
  ['Tríceps com barra reta na polia','Tríceps pushdown com barra reta'],
  ['Tríceps com corda','Tríceps com corda na polia']
])for(const name of names)directoryNames.set(comparisonExerciseKey(name),names[0]);
export const exerciseLabel=value=>directoryNames.get(comparisonExerciseKey(value))||exactLabel(value);
export const exerciseKey=value=>spelling(exerciseLabel(value));
const variant=exercise=>JSON.stringify([comparisonExerciseKey(exercise.exercise),key(exercise.variation),key(exercise.variant)]);
const conditions=set=>JSON.stringify([set.technique,set.side,set.both_sides,set.reps_convention,set.load_convention].map(key));

// The short sheet and the full exercise list share units, flags and deltas.
export function recordedWeight(set){
  const value=number(set.weight);
  if(!Number.isFinite(value))return '';
  const unit=Object.hasOwn(units,set.weight_unit)?units[set.weight_unit]:set.weight_unit||'unidade não informada';
  return `${isApproximateTrainingLoad(set)?'≈ ':''}${fmtNum(value,0,20)} ${unit}`;
}

// Keep stored set codes unchanged, but identify every step on the sheet.
export function setOrdinal(step){
  return step==='Rest-pause'?'Pausa':step==='Drop'?'Redução':step.replace(/^S(\d+)$/,'$1ª');
}

export function setFlags(set){
  const phase=({working:'Trabalho',warmup:'Aquecimento',other:'Outra fase',rest_pause:'Continuação após pausa',drop:'Redução de carga'})[set.phase]??'Fase não registrada';
  const technique=key(set.technique).replace(/[ -]+/g,'_');
  const labels={straight_set:'Série contínua',drop_set:'Redução de carga',dropset:'Redução de carga',near_failure:'Quase falha',to_failure:'Falha',rest_pause:'',drop:''};
  const mode=Object.hasOwn(labels,technique)?labels[technique]:String(set.technique||'').includes('_')?'Técnica descrita na ficha':set.technique;
  const rir=set.rir!=null?set.rir+(Number(set.rir)===1?' repetição':' repetições')+' em reserva':
    set.rir_min!=null&&set.rir_max!=null?set.rir_min+' a '+set.rir_max+' repetições em reserva':'';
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
  if(current.approximate||previous.approximate)return {reason:'Há carga aproximada.',descriptive:true};
  const a=effort(current.set),b=effort(previous.set);
  if(!a||!b)return {reason:'Dados de esforço inconsistentes.'};
  if(a.value!==b.value)return {reason:'Esforço diferente ou incompleto entre as séries.'};
  if(genericMachine(machine))return {reason:'Modelo da máquina não informado.',descriptive:true};
  // Matching blanks do not imply the same technique or effort.
  const missing=[!known(current.set.technique)&&'técnica',!a.known&&'esforço'].filter(Boolean);
  return missing.length?{reason:missing.join(' e ')+' sem confirmação.',descriptive:true}:null;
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
    // A partial repetition cannot be rounded to a whole one. Look back
    // only through explicitly marked working sets, preserving the last row
    // for display if no comparable complete set is found.
    if(rows.some((row,i)=>i&&number(row.set_index)===number(rows[i-1].set_index)))return unavailable('Duas séries têm a mesma posição.');
    let skipped=null;
    for(const set of rows){
      const point=readSet(ex,set,date);
      if(!point.partial)return point.reason?point:{...point,skipped};
      skipped??=point;
    }
    return skipped;
  }

  function readSet(ex,set,date){
    const weight=number(set.weight),reps=number(set.reps_numeric??set.reps_raw),unit=key(set.weight_unit);
    if(!Number.isFinite(weight)||weight<0||!Object.hasOwn(units,unit))return unavailable('Carga ou unidade ausente na última série de trabalho.');
    if(/parcia|partial/.test(key([set.technique,set.reps_raw].join(' ')))||Number.isFinite(reps)&&!Number.isInteger(reps)){
      const value=String(set.reps_raw??set.reps_numeric??'');
      const current=value?{date,weight,unit,reps:value,approximate:isApproximateTrainingLoad(set)}:null;
      return {...unavailable('Repetições parciais na última série de trabalho.',current),partial:true};
    }
    if(!Number.isInteger(reps)||reps<=0)return unavailable('Repetições incompletas na última série de trabalho.');
    if(set.reps_raw!=null&&String(set.reps_raw).trim()&&number(set.reps_raw)!==reps)return unavailable('A contagem das repetições exige revisão.');
    if(/unilateral/.test(key([ex.exercise,ex.variation,ex.variant,set.technique].join(' ')))&&!known(set.side)&&set.both_sides!==true)return unavailable('Lado da execução unilateral não informado.');
    return {set,date,weight,unit,reps,approximate:isApproximateTrainingLoad(set)};
  }

  const compare=ex=>{
    if(!sessionDate||workout.is_canonical!==true||workout.record_status==='quarantined'||parents.get(workout.source_record_id)?.length!==1||ex.workout_source_record_id!==workout.source_record_id){
      return unavailable('Sessão sem identificação ou data única.');
    }
    const current=lastWorking(ex,sessionDate);
    if(!current)return unavailable('Sem série marcada como trabalho nesta ficha.');
    if(current.reason)return current;
    const missing=reason=>current.skipped||unavailable(reason,current);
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
      fallback??=issue.descriptive?{current,previous,reason:issue.reason,kind:'descriptive'}:missing(issue.reason);
    }
    return fallback;
  };
  return ex=>({...compare(ex),sessionDate});
}

export function changeInSet({kind,current,previous}){
  if(kind!=='matched'||!current||!previous)return null;
  const weight=current.weight-previous.weight,reps=current.reps-previous.reps;
  const change=n=>(n>0?'+':'−')+fmtNum(Math.abs(n),0,6);
  const direction=weight*reps<0?'mixed':weight>0||reps>0?'up':weight<0||reps<0?'down':'same';
  const parts=[weight?change(weight)+' '+units[current.unit]:'',reps?change(reps)+(Math.abs(reps)===1?' rep':' reps'):''];
  return {direction,label:parts.filter(Boolean).join(' · ')||'=',verb:({up:'subiu',same:'manteve',down:'caiu',mixed:'misto'})[direction]};
}

const shortReasons=new Map([
  ['Sem registro anterior desta variação.','sem registro anterior da variação'],
  ['Máquina não informada.','sem máquina informada'],
  ['Repetições parciais na última série de trabalho.','com repetições parciais na última série'],
  ['Sem série marcada como trabalho nesta ficha.','sem série de trabalho identificada'],
  ['Sem registro anterior desta variação neste local.','sem registro anterior neste local'],
  ['Sem série anterior marcada como trabalho nesta máquina.','sem série de trabalho anterior nesta máquina'],
  ['Máquina anterior diferente ou não identificada.','com outra máquina ou modelo anterior desconhecido'],
  ['Modelo da máquina não informado.','sem modelo da máquina'],
  ['Esforço diferente ou incompleto entre as séries.','com esforço diferente ou incompleto'],
  ['Técnica, lado ou forma de contar diferentes entre as fichas.','com técnica, lado ou contagem diferentes']
]);

export function trainingVerdict(rows,date,compact=false){
  if(!rows.length)return '';
  const counts={up:0,same:0,down:0,mixed:0},reasons=new Map();
  const label=(n,one,many)=>n+' '+(n===1?one:many);
  const total=label(rows.length,'exercício','exercícios');
  let compared=0;
  for(const {result} of rows){
    const change=changeInSet(result);
    if(change){
      counts[change.direction]++;compared++;
    }else{
      const reason=shortReasons.get(result.reason)||result.reason||'sem duas séries de trabalho compatíveis';
      reasons.set(reason,(reasons.get(reason)||0)+1);
    }
  }
  const prefix=validDay(date)?fmtDate(date).slice(0,5)+' · ':'';
  const breakdown=[...reasons].sort((a,b)=>b[1]-a[1]).map(([reason,n])=>label(n,'exercício','exercícios')+' · '+esc(reason)).join(' • ');
  const details=breakdown?`<small data-training-reasons>${breakdown}</small>`:'';
  if(!compared){
    const tip=reasons.has('sem máquina informada')||reasons.has('sem modelo da máquina')||reasons.has('sem registro anterior da variação')
      ?'Registre a máquina e a variação no próximo treino para facilitar a comparação.'
      :reasons.has('sem série de trabalho identificada')?'Marque as séries de trabalho na próxima ficha.':'';
    if(compact)return `<details class="v2Progress" data-training-verdict data-training-incomplete>
      <summary>Sem comparação segura</summary>
      ${details}${tip?`<small>${tip}</small>`:''}</details>`;
    return `<section class="trainingVerdict" data-training-verdict data-training-incomplete>
      <b>${prefix}Sem comparação de desempenho</b>
      <small>${total} sem comparação segura</small>
      ${details}${tip?`<small>${tip}</small>`:''}</section>`;
  }
  const changes=[label(counts.up,'subiu','subiram'),label(counts.same,'se manteve','se mantiveram'),label(counts.down,'caiu','caíram')];
  if(counts.mixed)changes.push(label(counts.mixed,'misto','mistos'));
  if(compact)return `<details class="v2Progress" data-training-verdict>
    <summary>Exercícios · ${changes.filter((_,i)=>Object.values(counts)[i]).join(' · ')}</summary>
    <small>${compared} de ${total} com comparação · última série de trabalho comparável</small>
    ${details}${counts.mixed?'<small>Nos mistos, carga e repetições mudaram em sentidos opostos.</small>':''}</details>`;
  return `<section class="trainingVerdict" data-training-verdict>
    <b>${prefix}${changes.join(' · ')}</b>
    <small>${compared} de ${total} com comparação · última série de trabalho comparável</small>
    ${details}
    ${counts.mixed?'<small>Nos mistos, carga e repetições mudaram em sentidos opostos.</small>':''}
  </section>`;
}

export function featuredWorkSet(rows){
  return rows.find(row=>row.result.kind==='matched')||rows.find(row=>row.result.previous)||rows[0];
}

export function workSetComparison(result,{compact=false,tableStep='',summarizeEquipment=false}={}){
  const {current,previous,kind,reason}=result;
  const change=changeInSet(result);
  const item=(point,which)=>`<div data-work-set-${which}><time datetime="${point.date}">${fmtDate(point.date)}</time><strong>${point.approximate?'≈ ':''}${fmtNum(point.weight,0,20)} ${units[point.unit]} × ${esc(Number.isFinite(number(point.reps))?fmtNum(number(point.reps),0,10):formatReps(point.reps))} ${Number(point.reps)===1?'repetição':'repetições'}</strong></div>`;
  const skipped=current?.skipped||previous?.skipped;
  // In the full exercise log the current reading already appears in its row.
  // Point to that row and keep the previous session as the only extra value.
  if(summarizeEquipment&&reason==='Máquina não informada.')return '';
  if(tableStep&&!previous)return reason?`<p class="tcSetNote" data-work-set-reason>${esc(reason)}</p>`:'';
  const selected=tableStep?`<span data-current-step="${esc(tableStep)}">${esc(tableStep)} série desta ficha · registro anterior</span>`:'';
  return `<div data-work-set-comparison="${kind}"${tableStep?' data-series-reference':''}>
    ${change?`<span data-work-set-change="${change.direction}">${change.direction==='same'?'Mesma carga e repetições da sessão anterior':'Mudança desde a série anterior · '+esc(change.label.replace(/\breps\b/g,'repetições').replace(/\brep\b/g,'repetição'))+' · '+change.verb}</span>`:previous?'<span data-work-set-unmatched>Só referência · sem comparação segura</span>':compact?'':'<span data-work-set-unmatched>Sem comparação segura</span>'}
    ${selected?selected:current?'<span>'+(skipped?'Última série de trabalho completa':'Última série de trabalho')+'</span>'+item(current,'current'):result.sessionDate?`<span>Última série de trabalho</span><div data-work-set-current><time datetime="${result.sessionDate}">${fmtDate(result.sessionDate)}</time><strong>Indisponível</strong></div>`:''}
    ${previous?item(previous,'previous'):''}
    ${skipped?'<span data-work-set-note>Repetições parciais fora da comparação.</span>':''}
    ${reason?`<span data-work-set-reason>Motivo · ${esc(reason)}</span>`:''}
  </div>`;
}
