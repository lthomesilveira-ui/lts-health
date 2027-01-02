import {renderCoach} from './coach-view.js';
import {workingSetReader,workSetComparison,changeInSet,exerciseLabel,trainingVerdict,recordedWeight,setFlags,setOrdinal,displayEquipment} from './training-working-sets.js';
import {sourceDisplayLabel} from './source-display.js';
import {confirmedTelemetryEvidence} from './workout-evidence.js';
import {state,esc,fmtDate,fmtNum,num,workoutRows,exercisesFor,setsFor} from './core.js';
import {renderTrainingHistory,renderExerciseHistory,exerciseHistoryTitle,renderExerciseDirectory} from './training-history.js';
import {localHealthDay} from './health-context.js';
import {validDay,failed,errorCard} from './history-tools.js';
import {trainingSetCounts,hasReportedMeasurementIssue,setStepLabel,formatReps} from './training-session.js';
import {trainingSessionSummary} from './training-session-summary.js';
import {sessionPlace,dropAction} from './session-edit.js';
import {sessionGroupChart,sessionHistoryChart} from './training-session-visuals.js';
import {renderTrainingPlan} from './training-plan-view.js';
import {workoutPlanSource} from './writes.js';

const safe=(value,fallback='—')=>value==null||value===''?fallback:value;

function setText(set){
  const load=recordedWeight(set)||'—',value=set.reps_raw??set.reps_numeric;
  const reps=formatReps(value)||'—';
  return {load,reps,flags:setFlags(set),missing:load==='—'&&reps==='—'};
}

function workoutCounts(workout){
  const summary=trainingSessionSummary(workout,state.data,state.domainStatus);
  return{exercises:summary.acceptedExercises||[],acceptedSets:summary.acceptedSets||[],setsAvailable:summary.setsAvailable,exerciseCount:summary.counts?.exercises??null,setCount:summary.counts?.primary??null,extensionCount:summary.counts?.extensions??null};
}

function measurementNote(workout){
  if(!hasReportedMeasurementIssue(workout,state.data.workoutEvidence||[]))return '';
  return '<details class="ltsRefMeasurementNote"><summary>Frequência cardíaca e calorias com possível erro</summary><p>Você relatou imprecisão na medição do Polar. Isso limita o uso da frequência cardíaca e das calorias para avaliar o treino.</p></details>';
}

function exerciseNotes(exercise,sets){
  const notes=[...new Set([exercise.notes,...sets.map(set=>set.notes)].filter(Boolean))];
  return notes.length?`<details class="ltsRefExerciseNotes"><summary>Observações registradas</summary>${notes.map(note=>`<p>${esc(note)}</p>`).join('')}</details>`:'';
}

function metric(value,unit,label){
  return `<div class="ltsRefTrainMetric"><strong>${esc(value)}</strong>${unit?`<span>${esc(unit)}</span>`:''}<small>${esc(label)}</small></div>`;
}

const glyph=(path,size=20)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const lift=glyph('<g transform="rotate(-38 12 12)"><path d="M1.5 12H3m4 0h10m4 0h1.5"/><rect x="3" y="5" width="4" height="14" rx="1.5"/><rect x="17" y="5" width="4" height="14" rx="1.5"/></g>',27);
const arrow=glyph('<path d="m9 6 6 6-6 6"/>',17);
function sessionHero(workout,latest,model,textualSets,rows){
  const clock=String(workout.reported_start_clock||'');
  const start=/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)?' · '+clock:'';
  const {exercises,primary}=model.counts;
  const duration=num(workout.duration_minutes);
  return `<div class="v2Session">
    <section class="ltsRefTrainHero">
      <span class="ltsTrainingSessionIcon">${lift}</span>
      <div><span>${latest?'Último treino':'Sessão'} · ${fmtDate(workout.workout_date)}${start}</span>
        <strong>${esc(workout.workout_type||'Treino')}</strong>
        ${sessionPlace(workout)}</div>
      <button type="button" data-depth-training-view="history" aria-label="Outras sessões">${arrow}</button>
    </section>
    <div class="ltsRefOverviewGrid">
      <div><span>${exercises===1?'Exercício':'Exercícios'}</span><b>${exercises??'—'}</b></div>
      <div><span>${textualSets?'Em texto':primary===1?'Série':'Séries'}</span><b>${primary==null||textualSets?'—':primary}</b></div>
      ${duration==null?'':`<div><span>Duração</span><b>${workout.telemetry_duration_is_approximate?'≈ ':''}${fmtNum(duration,0)}</b><span>min</span></div>`}
    </div>
    ${model.partial?'<p class="v2Partial">Dados parciais · só registros disponíveis</p>':''}
    ${trainingVerdict(rows,workout.workout_date,true)}
  </div>`;
}

function deviceReferences(workout, evidence){
  const rows=[];
  for(const row of evidence){
    const polar=row.source_family==='polar_flow';
    const apple=row.source_family==='apple_watch';
    const link=polar && typeof row.source_file==='string' && /^https:\/\/flow\.polar\.com\/training\/analysis\/\d+$/.test(row.source_file.trim())
      ? row.source_file.trim() : null;
    const possible=row.evidence_kind==='session_reference' && row.evidence_status==='candidate' && (polar||apple);
    const syncedPolar=polar && /^workout-evidence:polar-synced:polar_v4:session:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.source_record_id || '');
    const confirmed=row.evidence_kind==='telemetry' && row.evidence_status==='confirmed' && (link || syncedPolar);
    if(!possible&&!confirmed)continue;
    const source=polar?'Polar Flow':'Apple Watch';
    const status=possible?'Possível correspondência':'Vínculo confirmado';
    rows.push(`<li><strong>${esc(source)} · ${status}</strong>
      ${row.notes?`<p class="ltsRefSessionContextNote">${esc(row.notes)}</p>`:''}
      ${link?`<a class="ltsDeviceRecordLink" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Abrir registro no Polar Flow ↗</a>`:''}
    </li>`);
  }
  if(!rows.length)return '';
  return `<details class="ltsRefSessionContext ltsDeviceRecords" data-disclosure="training-device-${esc(workout.source_record_id)}"><summary>Registro do aparelho</summary><ul class="ltsDeviceRecordList">${rows.join('')}</ul></details>`;
}

function hrPanel(workout, evidence){
  const confirmed=confirmedTelemetryEvidence(evidence);
  const fields=[['Mínima','heart_rate_min'],['Média','heart_rate_avg'],['Máxima','heart_rate_max']];
  const measures=fields.map(([label,field])=>{
    const names=new Set();
    for(const row of confirmed){
      if(row.source_name && Array.isArray(row.field_names) && row.field_names.some(name=>name===field||name==='partial_'+field)){
        names.add(sourceDisplayLabel(row.source_name));
      }
    }
    return {label,value:num(workout[field]),origin:[...names].sort().join(' + ')};
  });
  const present=measures.filter(m=>m.value!=null);
  if(!present.length)return '<section class="ltsRefTrainPanel"><header><h2>Frequência cardíaca</h2></header><div class="ltsRefTrainEmpty">Ainda não há frequência cardíaca registrada para esta sessão.</div></section>';
  const commonOrigin=present.every(m=>m.origin===present[0].origin);
  const sharedLabel=(workout.telemetry_heart_rate_is_partial?'Trecho parcial · ':'')+(present[0].origin||'Registro LTS · dados da sessão: origem não informada');
  const cards=measures.map(({label,value,origin})=>`<div><small>${label}</small><b>${value!=null?fmtNum(value,0):'—'}</b><span>bpm</span>${value!=null&&!commonOrigin?`<small>${esc(origin||'Registro do treino · origem não informada')}</small>`:''}</div>`);
  return `<section class="ltsRefTrainPanel ltsRefHrPanel">
    <header><div><span>${present.every(m=>m.origin)?'Medidas do aparelho':'Valores registrados'}</span><h2>Frequência cardíaca</h2></div>${commonOrigin?`<small>${esc(sharedLabel)}</small>`:''}</header>
    <div class="ltsRefHrNumbers">${cards.join('')}</div>
    <p>${workout.telemetry_heart_rate_is_partial?'Valores medidos apenas no trecho registrado.':'Batimentos por minuto (bpm) durante o treino.'}</p>
  </section>`;
}

// Show only the same recorded work set the comparison engine selected.
// No fallback to a warmup, peak or estimated load when the work set is missing.
function compactExercise({ex,result},acceptedSets,setsAvailable){
  const current=result.current,change=changeInSet(result);
  const sets=acceptedSets.filter(s=>s.exercise_source_record_id===ex.source_record_id);
  const count=trainingSetCounts(sets).primary;
  const value=current?.set?recordedWeight(current.set)+' × '+formatReps(current.reps)
    :current?(current.approximate?'≈ ':'')+fmtNum(current.weight,0,20)+' '+(current.unit==='plate_index'?'placas':current.unit)+' × '+formatReps(current.reps)
    :!setsAvailable?'Indisponível':count?count+(count===1?' série':' séries'):ex.source_text?'Em texto':'Sem séries';
  const direction=change?({up:'↑',down:'↓',same:'=',mixed:'↕'})[change.direction]:'';
  const name=exerciseLabel(ex.exercise)||'Exercício';
  return `<article class="ltsExerciseCard ltsRefExercisePreview">
    <div><details data-disclosure="v2-lift-${esc(ex.source_record_id)}"><summary>
      <span>${esc(name)}</span><strong>${esc(value)}${current?(Number(current.reps)===1?' repetição':' repetições'):''}${change?` <i data-lift-direction="${change.direction}" aria-label="${change.verb}">${direction}</i>`:''}</strong>
    </summary>
    <p>${esc([name!==ex.exercise?ex.exercise:null,displayEquipment(ex.machine),ex.muscle_group].filter(Boolean).join(' · '))}</p>
    ${workSetComparison(result,{compact:true})}
    </details></div>
    <button type="button" data-depth-exercise="${esc(ex.source_record_id)}" aria-label="Histórico de ${esc(name)}">${arrow}</button>
  </article>`;
}

function recordedSessionContext(workout){
  const model=trainingSessionSummary(workout,state.data,state.domainStatus);
  if(!model.sessionAvailable)return '';
  const comment=model.sessionComment?`<div class="ltsRefSessionComment"><b>Como você terminou</b><p>${esc(model.sessionComment)}</p></div>`:'';
  const groupRows=[...(model.muscleGroups||[]),...(model.unknownMuscleGroup?.exercises?[{...model.unknownMuscleGroup,label:'Grupo não informado'}]:[])];
  const countText=row=>row.primary==null?'Séries indisponíveis agora':row.total===0?'Sem séries detalhadas':`${row.primary} ${row.primary===1?'série registrada':'séries registradas'}${row.extensions?` + ${row.extensions} prolongamento${row.extensions===1?'':'s'}`:''}`;
  const phases=model.phases||{},effort=model.effort||{};
  const qualifiers=[
    phases.working>0?`${phases.working} ${phases.working===1?'série identificada':'séries identificadas'} como trabalho`:null,
    phases.warmup>0?`${phases.warmup} de aquecimento`:null,
    phases.other>0?`${phases.other} com outro tipo informado`:null,
    phases.unknown>0?`${phases.unknown} sem tipo informado`:null
  ].filter(Boolean);
  const failure=effort.failure>0?`<p class="ltsRefSessionContextNote">Falha relatada em ${effort.failure} ${effort.failure===1?'série principal':'séries principais'}. É uma observação registrada, sem avaliação de intensidade ou recuperação.</p>`:'';
  const total=model.counts?.primary;
  const volume=`<p class="ltsRefSessionContextNote"><b>${total??'—'}</b><span>${total===1?'série registrada':'séries registradas'}</span></p>`;
  const distribution=`<details class="ltsRefSessionContext" data-disclosure="training-distribution-${esc(workout.source_record_id)}"><summary>Distribuição das séries desta sessão</summary>${volume}${model.partial?'<p class="ltsRefSessionContextNote">Parte dos detalhes desta sessão não está disponível. A distribuição mostra somente os detalhes disponíveis.</p>':''}${groupRows.length?`<ul class="ltsRefSessionGroups">${groupRows.map(row=>`<li><b>${esc(row.label)}</b><span>${esc(countText(row))}</span><small>${row.exercises} ${row.exercises===1?'exercício':'exercícios'}</small></li>`).join('')}</ul>`:`<p class="ltsRefSessionContextNote">${model.counts?.exercises==null?'Os exercícios não carregaram nesta atualização.':'Ainda não há exercícios com séries detalhadas para distribuir.'}</p>`}${qualifiers.length?`<p class="ltsRefSessionContextNote">${esc(qualifiers.join(' · '))}. Séries sem tipo informado não são classificadas como séries de trabalho.</p>`:''}${failure}<p class="ltsRefSessionContextNote">Cada série aparece uma vez, no grupo informado para seu exercício. O registro não distingue a participação principal e secundária dos músculos. A distribuição não indica, sozinha, necessidade de aumentar ou reduzir o treino.</p></details>`;
  const original=model.originalReport?`<details class="ltsRefSessionContext" data-disclosure="training-original-${esc(workout.source_record_id)}"><summary>Relato original deste treino</summary><p class="ltsRefSessionOriginal">${esc(model.originalReport)}</p></details>`:'';
  return `${comment}${distribution}${original}`;
}

function summaryView(workout,latest){
  const evidence=state.domainStatus.workoutEvidence==='ready'
    ? (state.data.workoutEvidence||[]).filter(row=>row.workout_source_record_id===workout.source_record_id && (!row.workout_date||row.workout_date===workout.workout_date))
    : [];
  const{exercises,acceptedSets,setsAvailable,exerciseCount,setCount,extensionCount}=workoutCounts(workout);
  const textualSets=setsAvailable&&setCount===0&&(exercises.some(exercise=>String(exercise.source_text||'').trim())||String(workout.raw_exercises||'').trim());
  const model=trainingSessionSummary(workout,state.data,state.domainStatus);
  const compare=workingSetReader(workout,state.data,state.domainStatus);
  const rows=exercises.map(ex=>({ex,result:compare(ex)}));
  return `${sessionHero(workout,latest,model,textualSets,rows)}
    <section class="ltsRefTrainPanel ltsRefSessionOverview">
      <header><h2>Exercícios</h2><button type="button" data-depth-training-view="exercises">Ver séries ${arrow}</button></header>
      <div class="v2ExerciseList">${rows.map(row=>compactExercise(row,acceptedSets,setsAvailable)).join('')||'<p class="ltsRefTrainEmpty">Não há exercícios detalhados nesta sessão.</p>'}</div>
    </section>
    <details class="v2TrainingMore" data-disclosure="v2-workout-${esc(workout.source_record_id)}">
    <summary>Detalhes do treino</summary>
    <section class="ltsRefTrainMetrics">
      ${num(workout.duration_minutes)==null?'':metric(fmtNum(workout.duration_minutes,0),'min',workout.telemetry_duration_is_approximate?'Duração aproximada':'Duração')}
      ${metric(num(workout.calories_kcal)!=null?fmtNum(workout.calories_kcal,0):'—','kcal',workout.telemetry_energy_is_estimated?'Energia estimada':'Energia')}
      ${metric(num(workout.heart_rate_avg)!=null?fmtNum(workout.heart_rate_avg,0):'—','bpm',workout.telemetry_heart_rate_is_partial?'Frequência cardíaca média do trecho':'Frequência cardíaca média')}
      ${metric(!setCount||textualSets?'—':' '+setCount,'',textualSets?'Séries em texto':'Séries')}
    </section>
    ${measurementNote(workout)}
    ${deviceReferences(workout,evidence)}
    <div class="ltsTrainingReportGrid">${sessionGroupChart(model)}${sessionHistoryChart(workout)}</div>
    ${hrPanel(workout,evidence)}
      ${extensionCount?`<p class="ltsRefExtensionNote">${extensionCount} prolongamento${extensionCount===1?'':'s'} por redução de carga ou pausa curta, separado${extensionCount===1?'':'s'} das séries. Aquecimentos e ajustes informados entram na contagem das séries.</p>`:''}
      ${recordedSessionContext(workout)}
    </details>`;
}

function exerciseCards(workout){
  if(failed(state,'exercises'))return errorCard('Os exercícios não carregaram agora.');
  const exercises=exercisesFor(workout);
  if(!exercises.length)return `<div class="ltsRefTrainEmpty">Ainda não há exercícios detalhados para esta sessão.</div>`;
  const compare=workingSetReader(workout,state.data,state.domainStatus);
  const comparisons=exercises.map(compare);
  const missing=exercises.filter((exercise,i)=>comparisons[i].reason==='Máquina não informada.');
  const info=missing.length?`<p class="tcMissingEquipment" data-equipment-note>Para comparar ${missing.length===exercises.length?'estas séries':'as séries de '+esc(missing.map(e=>e.exercise).join(', '))}, registre o aparelho usado.</p>`:'';
  return `${info}<div class="ltsRefExerciseList">${exercises.map((exercise,index)=>{
    const sets=failed(state,'sets')?[]:setsFor(exercise);
    const counts=trainingSetCounts(sets);
    const result=comparisons[index],currentIndex=sets.indexOf(result.current?.set);
    const step=currentIndex<0?'':setOrdinal(setStepLabel(sets,currentIndex));
    const group=exercise.muscle_group||'Grupo não informado',previous=exercises[index-1]?.muscle_group||'Grupo não informado';
    const groupHeading=index===0||group!==previous?`<h3 class="ltsTrainingExerciseGroup">${esc(group)}</h3>`:'';
    return `${groupHeading}<article class="ltsExerciseCard ltsRefExerciseCard">
      <header><div class="ltsRefExerciseNumber">${index+1}º</div><div><b>${esc(exercise.exercise||'Exercício')}</b><small>${esc(displayEquipment(exercise.machine))}</small><small class="ltsTrainingExerciseCount">${failed(state,'sets')?'—':!sets.length?(String(exercise.source_text||'').trim()?'Séries em texto':'Sem séries registradas'):`${counts.primary} ${counts.primary===1?'série':'séries'}${counts.extensions?` + ${counts.extensions} prolongamento${counts.extensions===1?'':'s'}`:''}`}</small></div><button type="button" class="ltsRefExerciseHistory" data-depth-exercise="${esc(exercise.source_record_id)}" aria-label="Histórico de ${esc(exercise.exercise||'exercício')}">${arrow}</button></header>
      ${workSetComparison(result,{compact:true,tableStep:step,summarizeEquipment:true})}
      <div class="ltsTrainingSetColumns"><span>Série</span><span>Carga</span><span>Repetições</span></div><div class="ltsRefSetTable">${sets.length?sets.map((set,setIndex)=>{const t=setText(set);
        const edit=dropAction(workout,set,t.load,t.reps);
        if(edit)return `<div class="sessionDropRow">${edit}${t.flags.length?`<small>${esc(t.flags.join(' · '))}</small>`:''}</div>`;
        return `<div${setIndex===currentIndex?' data-work-set-current':''}><span>${esc(setOrdinal(setStepLabel(sets,setIndex)))}</span><b>${t.missing?'Dados não informados':esc(t.load)}</b><i>${t.missing?'':`${esc(t.reps)}`}${t.flags.length?`<em>${esc(t.flags.join(' · '))}</em>`:''}</i></div>`;}).join(''):`<div class="ltsRefSetEmpty">${failed(state,'sets')?'As séries não carregaram agora.':esc(exercise.source_text||'Ainda não há séries detalhadas.')}</div>`}</div>
      ${exerciseNotes(exercise,sets)}
    </article>`;
  }).join('')}</div>`;
}

function exercisesView(workout){
  const model=trainingSessionSummary(workout,state.data,state.domainStatus);
  return `<section class="ltsRefTrainPanel ltsRefExercisesPanel"><header><div><h2>${esc(workout.workout_type||'Exercícios e séries')}</h2></div></header>${exerciseCards(workout)}${model.phases.unknown?`<details class="ltsTrainingPhaseDetails"><summary>Sobre os tipos de série</summary><p class="ltsTrainingPhaseNote">Tipo de série não informado em ${model.phases.unknown} ${model.phases.unknown===1?'série':'séries'}. Cargas e repetições foram preservadas.</p></details>`:''}</section>`;
}

function tabs(view){
  const options=[['summary','Resumo'],['exercises','Exercícios'],['history','Sessões'],['plan','Plano']];
  return `<div class="ltsRefTrainTabs ltsRefTrainPrimaryTabs" role="tablist" aria-label="Detalhes do treino">${options.map(([key,label])=>`<button type="button" id="training-tab-${key}" data-depth-training-view="${key}" role="tab" aria-selected="${view===key}" aria-controls="training-tab-panel" tabindex="${view===key?0:-1}" class="${view===key?'active':''}">${label}</button>`).join('')}</div>`;
}

function exerciseNav(){return `<div class="ltsRefTrainTabs ltsRefExerciseNav" role="navigation" aria-label="Retorno do histórico do exercício"><button type="button" data-depth-training-view="exercises">Exercícios</button><button type="button" data-depth-training-view="progress">Ver todos os registros</button><button type="button" data-depth-training-view="history">Sessões</button></div>`;}

// Normalize only the read-only display of imported templates. The user's
// editable plans and the source documents keep their exact wording.
const importedTerms=[
  [/\bfull[ -]?body(?: workout)?\b/gi,'Corpo inteiro'],
  [/\bupper(?: body)?(?: workout)?(?: completo)?\b/gi,'Membros superiores'],
  [/\blower(?: body)?(?: workout)?\b/gi,'Membros inferiores'],
  [/\benfase perna\b/gi,'ênfase nas pernas'],
  [/\biso lateral high row\b/gi,'Remada alta com braços independentes'],
  [/\bdual pulley row\b/gi,'Remada com duas polias'],
  [/\b(?:supino\s*\/\s*)?chest press\b/gi,'Supino na máquina'],
  [/\bshoulder press\b/gi,'Desenvolvimento de ombros'],
  [/\b(?:puxada alta\s*\/\s*)?(?:lat )?pulldown\b/gi,'Puxada alta'],
  [/\b(?:remada sentada\s*\/\s*)?low pull\b/gi,'Remada baixa'],
  [/\bleg press\b/gi,'Prensa de pernas'],
  [/\b(?:rest[- ]pause)\b/gi,'Pausa curta e continuação'],
  [/\bdrop(?:[- ]?set)?\b/gi,'Redução de carga'],
  [/\bpull(?: workout)?\b/gi,'Treino de puxada'],
  [/\bpush(?: workout)?\b/gi,'Treino de empurrar'],
  [/\bworkout\b/gi,'Treino'],[/\bwarm[- ]?up\b/gi,'Aquecimento'],
  [/\bsets? of\b/gi,'séries de'],[/\breps\b/gi,'repetições'],
  [/\bPRs?\b/g,'melhores marcas'],[/\bFC\b/g,'frequência cardíaca']
];
function importedText(value){
  return String(value||'').split(/\r?\n/).map(line=>{
    const text=line.trim();
    if(/^[═─_–-]{3,}$/.test(text)||/^(?:polar|tempo|esfor[cç]o|start time|hor[aá]rio|in[ií]cio)\b/i.test(text)&&/_{2,}/.test(text)&&!/[0-9]\s*(min|kcal|bpm)|\d+:\d+/.test(text))return '';
    const cleaned=text.replace(/(?:[·|–—-]\s*)?_{2,}\s*:\s*_{2,}/g,'').replace(/_{2,}/g,'').trim();
    return importedTerms.reduce((s,[pattern,label])=>s.replace(pattern,label),cleaned)
      .replace(/(\d)kg\b/gi,'$1 kg')
      .replace(/\s+\/\s+/g,' · ')
      .replace(/\s+[x×]\s*(\d+(?:[.,]\d+)?(?:[-–]\d+)?)(?![\d.,-]|\s*repeti)/gi,(_,n)=>' × '+n+(n==='1'?' repetição':' repetições'));
  }).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
function importedPlan(row){
  const content=importedText(row.planned_content).split('\n'),notes=importedText(row.notes);
  const parseHeader=text=>text.match(/^(.+?)\s+[—–-]\s+\d{2}\/\d{2}\/\d{4}(?:\s*·\s*(.*))?$/);
  const name=importedText(row.title),header=parseHeader(name),first=parseHeader(content[0]);
  const title=header?.[1]||name||first?.[1]||'Treino importado';
  const normalize=s=>s.trim().toLocaleLowerCase('pt-BR');
  if([name,title].some(t=>normalize(t)===normalize(first?.[1]||content[0])))content.shift();
  const place=importedText(row.location)||header?.[2]||first?.[2]||'';
  const body=content.join('\n').trim();
  return `<details class="tcImportedPlan" data-disclosure="imported-workout-${esc(row.source_record_id)}">
    <summary><b>${esc(title)}</b><small>${validDay(row.plan_date)?fmtDate(row.plan_date):'Data não informada'}${place?' · '+esc(place):''}</small></summary>
    ${body?`<p class="personalWorkoutPlanText">${esc(body)}</p>`:''}
    ${notes&&notes!==body&&notes!==name?`<p class="personalWorkoutPlanText">${esc(notes)}</p>`:''}
    ${!body&&!notes?'<p>Não há exercícios descritos nesta ficha.</p>':''}
  </details>`;
}

function renderPersonalWorkoutPlans(data,status,today){
  const plans=(data.workoutPlans||[]).filter(row=>row.status==='planned');
  const personal=plans.filter(p=>p.source===workoutPlanSource);
  const archive=plans.filter(p=>p.source!==workoutPlanSource).sort((a,b)=>String(b.plan_date||'').localeCompare(String(a.plan_date||'')));
  const upcoming=personal.filter(plan=>validDay(plan.plan_date)>=today).sort((a,b)=>a.plan_date.localeCompare(b.plan_date));
  const older=personal.filter(plan=>!validDay(plan.plan_date)||plan.plan_date<today).sort((a,b)=>String(b.plan_date||'').localeCompare(String(a.plan_date||'')));
  const card=plan=>`<article class="personalWorkoutPlan">
    <h3>${esc(plan.title)}</h3><p>${validDay(plan.plan_date)?`<time datetime="${esc(plan.plan_date)}">${fmtDate(plan.plan_date)}</time>`:'Data não informada'}${plan.location?` · ${esc(plan.location)}`:''}</p>
    <p class="personalWorkoutPlanText">${esc(plan.planned_content)}</p>
    ${plan.notes?`<p class="personalWorkoutPlanText">${esc(plan.notes)}</p>`:''}
    <button type="button" class="ghostSmall" data-entry="workout-plan" data-workout-plan-id="${esc(plan.source_record_id)}">Editar planejamento</button>
  </article>`;
  const ready=status.workoutPlans==='ready';
  const message=status.workoutPlans==='error'?'Não foi possível atualizar os planejamentos.':!ready?'Carregando seus planejamentos.':upcoming.length?'':'Nenhum treino pessoal agendado a partir de hoje.';
  return `<section class="planReview" id="personalWorkoutPlans">
    <h2>Próximos treinos</h2>
    ${message?`<p role="status">${esc(message)}</p>`:''}
    <button type="button" class="primary" data-entry="workout-plan">Planejar treino</button>
    ${ready?upcoming.map(card).join(''):''}
    ${ready&&older.length?`<details data-disclosure="personal-workout-archive"><summary>Planejamentos anteriores</summary>${older.map(card).join('')}</details>`:''}
  </section>
  <details class="planReview tcPlanSection" data-disclosure="training-plan-comparison">
    <summary>Plano × realizado</summary>${renderTrainingPlan(data,status,state.ui,today)}
  </details>
  ${ready&&archive.length?`<details class="planReview tcPlanSection" data-disclosure="training-imported-plans">
    <summary>Histórico importado</summary>
    <p>${archive.length} ${archive.length===1?'ficha de treino':'fichas de treino'}. Estas fichas não confirmam sessões realizadas.</p>
    ${archive.map(importedPlan).join('')}
  </details>`:''}`;
}

export function renderProductTraining(){
  const today=localHealthDay();
  const rows=workoutRows().filter(w=>validDay(w.workout_date)&&validDay(w.workout_date)<=today);
  const requested=state.ui.productTrainingView;
  const selected=(requested&&requested!=='summary'&&rows.find(w=>w.source_record_id===state.ui.openWorkout))||rows[0]||null;
  const view=['summary','exercises','history','exercise','progress','plan'].includes(requested)?requested:'summary';
  const firstPage=view==='summary'&&(requested!=='session'||!selected);
  const heading=firstPage?'Treinos':view==='plan'?'Plano de treino':view==='exercises'?'Exercícios':view==='progress'?'Histórico por exercício':view==='history'?'Sessões':view==='exercise'?exerciseHistoryTitle():selected?safe(selected.workout_type,'Sessão'):'Treinos';
  const upcoming=firstPage&&state.domainStatus.workoutPlans==='ready'?
    (state.data.workoutPlans||[]).filter(p=>p.status==='planned'&&p.source===workoutPlanSource&&validDay(p.plan_date)>=today)
      .sort((a,b)=>a.plan_date.localeCompare(b.plan_date))[0]:null;
  const scheduled=upcoming?`<p class="tcOnPlan" data-scheduled-workout><b>No seu plano</b> · ${esc(upcoming.title)} · ${fmtDate(upcoming.plan_date)}</p>`:'';
  const returnRoute=state.ui.trainingReturnRoute==='analise'?'analise':'hoje';
  return `<section class="ltsTrainingV2 ltsTrainingReference" data-training-design="visual-session" ${firstPage?'data-training-coach':''} data-training-view="${view}" data-workout-id="${esc(selected?.source_record_id||'')}">
    <header class="ltsRefTrainHeader" ${firstPage&&returnRoute==='hoje'?'data-root-training':''}><button class="ltsRefTrainBack" ${requested==='session'||['exercises','plan','history'].includes(view)?'data-depth-training-view="summary"':view==='exercise'?'data-depth-training-view="exercises"':view==='progress'?'data-depth-training-view="history"':`data-route="${returnRoute}"${returnRoute==='analise'?' data-consume-training-return':' data-route-back'}`} aria-label="Voltar">‹</button><h1 tabindex="-1" id="productTrainingTitle">${esc(heading)}</h1><button class="ltsRefTrainAdd" data-entry="workout" aria-label="Registrar treino">${glyph('<path d="M12 5v14M5 12h14"/>',17)} Registrar treino</button>
    ${firstPage||view==='plan'?`<div class="sessionInfo"><time datetime="${today}">Hoje · ${fmtDate(today)}</time></div>`:view==='exercises'&&selected?`<div class="sessionInfo"><time>${esc(fmtDate(selected.workout_date))}</time>${sessionPlace(selected)}</div>`:''}</header>
    ${view==='exercise'?exerciseNav():tabs(view==='progress'?'history':view)}
    <div id="training-tab-panel" ${view==='exercise'?'':'role="tabpanel" aria-labelledby="training-tab-'+(view==='progress'?'history':view)+'"'}>${view==='plan'?renderPersonalWorkoutPlans(state.data,state.domainStatus,today):failed(state,'workouts')?errorCard('Os treinos não carregaram agora.'):view==='progress'?renderExerciseDirectory():view==='history'?renderTrainingHistory():view==='exercise'?renderExerciseHistory():firstPage?renderCoach(rows,state.data,state.domainStatus,today,selected?summaryView(selected,true):'',scheduled):selected?(view==='exercises'?exercisesView(selected):summaryView(selected,selected===rows[0])):'<div class="ltsRefTrainEmpty">Não há sessões para exibir. Use “Registrar treino” para incluir a primeira.</div>'}
    ${['summary','exercises','history'].includes(view)&&!failed(state,'exercises')&&state.data.exercises?.length?'<button type="button" class="trainingRecords" data-depth-training-view="progress">Ver todos os registros <span aria-hidden="true">›</span></button>':''}</div>
  </section>`;
}
