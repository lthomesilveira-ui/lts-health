import {workingSetReader,workSetComparison,featuredWorkSet} from './training-working-sets.js';
import {sourceDisplayLabel} from './source-display.js';
import {confirmedTelemetryEvidence} from './workout-evidence.js';
import {state,esc,fmtDate,fmtNum,num,workoutRows,exercisesFor,setsFor} from './core.js';
import {renderTrainingHistory,renderExerciseHistory,exerciseHistoryTitle,renderExerciseDirectory} from './training-history.js';
import {localHealthDay} from './health-context.js';
import {validDay,failed,errorCard} from './history-tools.js';
import {trainingSetCounts,hasReportedMeasurementIssue,setStepLabel} from './training-session.js';
import {trainingSessionSummary} from './training-session-summary.js';
import {sessionGroupChart,sessionHistoryChart} from './training-session-visuals.js';
import {renderTrainingPlan,trainingWeekText} from './training-plan-view.js';
import {workoutPlanSource} from './writes.js';
import {isApproximateTrainingLoad} from './training-load-qualifier.js';

const safe=(value,fallback='—')=>value==null||value===''?fallback:value;

function normalizedFlag(value){
  const text=String(value||'').trim();
  if(!text)return'';
  const lower=text.toLowerCase();
  if(lower.includes('aquec'))return'aquec.';
  if(lower==='drop set'||lower==='dropset')return'drop';
  if(lower==='near failure'||lower==='near-failure')return'quase falha';
  return text;
}

function setText(set){
  const weight=num(set.weight),repsValue=set.reps_raw??set.reps_numeric??null;
  const approximate=weight!=null&&isApproximateTrainingLoad(set);
  const load=weight!=null?`${approximate?'≈ ':''}${weight.toLocaleString('pt-BR',{maximumFractionDigits:20})} ${esc(({plate_index:'placa',unitless:'sem unidade'})[set.weight_unit]||set.weight_unit||'unidade não informada')}`:'—';
  const reps=repsValue==null||repsValue===''?'—':String(repsValue);
  const flags=[...new Set([
    set.phase==='warmup'?'aquec.':set.phase==='working'?'série de trabalho':set.phase==='other'?'outra fase informada':'',set.phase==='drop'?'drop':'',set.failure?'falha':'',set.near_failure?'quase falha':'',approximate?'carga aproximada':'',set.technique||''
  ].map(normalizedFlag).filter(Boolean))];
  return{load,reps,flags,missing:load==='—'&&reps==='—'};
}

function workoutCounts(workout){
  const summary=trainingSessionSummary(workout,state.data,state.domainStatus);
  return{exercises:summary.acceptedExercises||[],acceptedSets:summary.acceptedSets||[],setsAvailable:summary.setsAvailable,exerciseCount:summary.counts?.exercises??null,setCount:summary.counts?.primary??null,extensionCount:summary.counts?.extensions??null};
}

function measurementNote(workout){
  if(!hasReportedMeasurementIssue(workout,state.data.workoutEvidence||[]))return '';
  return '<details class="ltsRefMeasurementNote"><summary>FC e calorias: leitura com ressalva</summary><p>Você relatou imprecisão na medição do Polar. Isso limita o uso da frequência cardíaca e das calorias para avaliar o treino.</p></details>';
}

function exerciseNotes(exercise,sets){
  const notes=[...new Set([exercise.notes,...sets.map(set=>set.notes)].filter(Boolean))];
  return notes.length?`<details class="ltsRefExerciseNotes"><summary>Observações registradas</summary>${notes.map(note=>`<p>${esc(note)}</p>`).join('')}</details>`:'';
}

function metric(value,unit,label){
  return `<div class="ltsRefTrainMetric"><strong>${esc(value)}</strong>${unit?`<span>${esc(unit)}</span>`:''}<small>${esc(label)}</small></div>`;
}

function sessionHero(workout){
  const reportedClock=String(workout.reported_start_clock||'');
  const start=/^([01]\d|2[0-3]):[0-5]\d$/.test(reportedClock)?'Início informado às '+reportedClock:'';
  return `<section class="ltsRefTrainHero"><span class="ltsTrainingSessionIcon" aria-hidden="true">↗</span><div><span>Sessão registrada</span><strong>${fmtDate(workout.workout_date)}</strong><small>${start?esc(start)+' · ':''}${esc(workout.location||'Local não informado')}</small></div><button type="button" data-depth-training-view="history">Outras sessões ›</button></section>`;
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
  const fields=[['Mín.','heart_rate_min'],['Média','heart_rate_avg'],['Máx.','heart_rate_max']];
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
    <p>${workout.telemetry_heart_rate_is_partial?'Valores medidos somente no trecho registrado; não representam a sessão inteira.':'Faixa descritiva da sessão registrada.'} Não representa distribuição por zonas nem série temporal.</p>
  </section>`;
}

function summaryExercisePreview(exercises,acceptedSets=[],setsAvailable=false){
  if(!exercises.length)return'';
  const exercise=exercises[0],sets=acceptedSets.filter(set=>set.exercise_source_record_id===exercise.source_record_id),counts=trainingSetCounts(sets);
  return `<article class="ltsExerciseCard ltsRefExercisePreview"><div><span>Primeiro exercício</span><b>${esc(exercise.exercise||'Exercício')}</b><small>${!setsAvailable?'Séries indisponíveis agora':sets.length?`${counts.primary} séries registradas${counts.extensions?` + ${counts.extensions} prolong.`:''}`:String(exercise.source_text||'').trim()?'Séries preservadas em texto':'Ainda não há séries detalhadas'}</small></div><button type="button" data-depth-training-view="exercises">Ver todos ›</button></article>`;
}

function recordedSessionContext(workout){
  const model=trainingSessionSummary(workout,state.data,state.domainStatus);
  if(!model.sessionAvailable)return '';
  const comment=model.sessionComment?`<div class="ltsRefSessionComment"><b>Como você terminou</b><p>${esc(model.sessionComment)}</p></div>`:'';
  const groupRows=[...(model.muscleGroups||[]),...(model.unknownMuscleGroup?.exercises?[{...model.unknownMuscleGroup,label:'Grupo não informado'}]:[])];
  const countText=row=>row.primary==null?'Séries indisponíveis agora':row.total===0?'Sem séries detalhadas':`${row.primary} ${row.primary===1?'série registrada':'séries registradas'}${row.extensions?` + ${row.extensions} prolong.`:''}`;
  const phases=model.phases||{},effort=model.effort||{};
  const qualifiers=[
    phases.working>0?`${phases.working} séries identificadas como trabalho`:null,
    phases.warmup>0?`${phases.warmup} de aquecimento`:null,
    phases.other>0?`${phases.other} com outro tipo informado`:null,
    phases.unknown>0?`${phases.unknown} sem tipo informado`:null
  ].filter(Boolean);
  const failure=effort.failure>0?`<p class="ltsRefSessionContextNote">Falha relatada em ${effort.failure} ${effort.failure===1?'série principal':'séries principais'}. É uma observação registrada, sem avaliação de intensidade ou recuperação.</p>`:'';
  const distribution=`<details class="ltsRefSessionContext" data-disclosure="training-distribution-${esc(workout.source_record_id)}"><summary>Distribuição das séries desta sessão</summary>${model.partial?'<p class="ltsRefSessionContextNote">Parte dos detalhes desta sessão não está disponível. A distribuição mostra somente os detalhes disponíveis.</p>':''}${groupRows.length?`<ul class="ltsRefSessionGroups">${groupRows.map(row=>`<li><b>${esc(row.label)}</b><span>${esc(countText(row))}</span><small>${row.exercises} ${row.exercises===1?'exercício':'exercícios'}</small></li>`).join('')}</ul>`:`<p class="ltsRefSessionContextNote">${model.counts?.exercises==null?'Os exercícios não carregaram nesta atualização.':'Ainda não há exercícios com séries detalhadas para distribuir.'}</p>`}${qualifiers.length?`<p class="ltsRefSessionContextNote">${esc(qualifiers.join(' · '))}. Séries sem tipo informado não são classificadas como séries de trabalho.</p>`:''}${failure}<p class="ltsRefSessionContextNote">Cada série aparece uma vez, no grupo informado para seu exercício. O registro não distingue a participação principal e secundária dos músculos. A distribuição não indica, sozinha, necessidade de aumentar ou reduzir o treino.</p></details>`;
  const original=model.originalReport?`<details class="ltsRefSessionContext" data-disclosure="training-original-${esc(workout.source_record_id)}"><summary>Relato original deste treino</summary><p class="ltsRefSessionOriginal">${esc(model.originalReport)}</p></details>`:'';
  return `${comment}${distribution}${original}`;
}

function workSetOverview(workout,exercises){
  if(!exercises.length)return '';
  const compare=workingSetReader(workout,state.data,state.domainStatus);
  const rows=exercises.map(ex=>({ex,result:compare(ex)}));
  const first=featuredWorkSet(rows);
  return `<section class="ltsRefTrainPanel ltsWorkingOverview"><header><h2>${esc(first.ex.exercise||'Exercício')}</h2><button type="button" data-depth-training-view="exercises">Ver ficha ›</button></header>${workSetComparison(first.result)}</section>`;
}

function summaryView(workout){
  const evidence=state.domainStatus.workoutEvidence==='ready'
    ? (state.data.workoutEvidence||[]).filter(row=>row.workout_source_record_id===workout.source_record_id && (!row.workout_date||row.workout_date===workout.workout_date))
    : [];
  const{exercises,acceptedSets,setsAvailable,exerciseCount,setCount,extensionCount}=workoutCounts(workout);
  const textualSets=setsAvailable&&setCount===0&&(exercises.some(exercise=>String(exercise.source_text||'').trim())||String(workout.raw_exercises||'').trim());
  const model=trainingSessionSummary(workout,state.data,state.domainStatus);
  return `${sessionHero(workout)}
    ${workSetOverview(workout,exercises)}
    <section class="ltsRefTrainMetrics">
      ${metric(num(workout.duration_minutes)!=null?fmtNum(workout.duration_minutes,0):'—','min',workout.telemetry_duration_is_approximate?'Duração aproximada':'Duração')}
      ${metric(num(workout.calories_kcal)!=null?fmtNum(workout.calories_kcal,0):'—','kcal',workout.telemetry_energy_is_estimated?'Energia estimada':'Energia')}
      ${metric(num(workout.heart_rate_avg)!=null?fmtNum(workout.heart_rate_avg,0):'—','bpm',workout.telemetry_heart_rate_is_partial?'FC média · trecho':'FC média')}
      ${metric(!setCount||textualSets?'—':' '+setCount,'',textualSets?'Séries em texto':'Séries')}
    </section>
    ${measurementNote(workout)}
    ${deviceReferences(workout,evidence)}
    <div class="ltsTrainingReportGrid">${sessionGroupChart(model)}${sessionHistoryChart(workout)}</div>
    ${hrPanel(workout,evidence)}
    <section class="ltsRefTrainPanel ltsRefSessionOverview">
      <header><div><span>Seu treino</span><h2>Exercícios da sessão</h2></div><button type="button" data-depth-training-view="exercises">Abrir exercícios ›</button></header>
      <div class="ltsRefOverviewGrid"><div><b>${exerciseCount==null?'—':exerciseCount}</b><span>exercícios registrados</span></div><div><b>${setCount==null||textualSets?'—':setCount}</b><span>${textualSets?'séries preservadas em texto':'séries registradas'}</span></div></div>
      ${extensionCount?`<p class="ltsRefExtensionNote">${extensionCount} prolongamento${extensionCount===1?'':'s'} por drop ou rest-pause, separado${extensionCount===1?'':'s'} das séries. Aquecimentos e ajustes informados entram na contagem das séries.</p>`:''}
      ${recordedSessionContext(workout)}
      ${summaryExercisePreview(exercises,acceptedSets,setsAvailable)}
    </section>`;
}

function exerciseCards(workout){
  if(failed(state,'exercises'))return errorCard('Os exercícios não carregaram agora.');
  const exercises=exercisesFor(workout);
  if(!exercises.length)return `<div class="ltsRefTrainEmpty">Ainda não há exercícios detalhados para esta sessão.</div>`;
  const compare=workingSetReader(workout,state.data,state.domainStatus);
  return `<div class="ltsRefExerciseList">${exercises.map((exercise,index)=>{
    const sets=failed(state,'sets')?[]:setsFor(exercise);
    const counts=trainingSetCounts(sets);
    const group=exercise.muscle_group||'Grupo não informado',previous=exercises[index-1]?.muscle_group||'Grupo não informado';
    const groupHeading=index===0||group!==previous?`<h3 class="ltsTrainingExerciseGroup">${esc(group)}</h3>`:'';
    return `${groupHeading}<article class="ltsExerciseCard ltsRefExerciseCard">
      <header><div class="ltsRefExerciseNumber">${String(index+1).padStart(2,'0')}</div><div><b>${esc(exercise.exercise||'Exercício')}</b><small>${esc([exercise.machine,exercise.muscle_group].filter(Boolean).join(' · ')||'')}</small><small class="ltsTrainingExerciseCount">${failed(state,'sets')?'—':!sets.length&&String(exercise.source_text||'').trim()?'Séries em texto':`${counts.primary} séries${counts.extensions?` + ${counts.extensions} prolong.`:''}`}</small></div><button type="button" class="ltsRefExerciseHistory" data-depth-exercise="${esc(exercise.source_record_id)}" aria-label="Histórico deste exercício">↗</button></header>
      ${workSetComparison(compare(exercise))}
      <div class="ltsTrainingSetColumns" aria-hidden="true"><span>Série</span><span>Carga</span><span>Repetições</span></div><div class="ltsRefSetTable">${sets.length?sets.map((set,setIndex)=>{const t=setText(set);return `<div><span>${esc(setStepLabel(sets,setIndex))}</span><b>${t.missing?'Dados não informados':esc(t.load)}</b><i>${t.missing?'':`${esc(t.reps)}`}${t.flags.length?`<em>${esc(t.flags.join(' · '))}</em>`:''}</i></div>`;}).join(''):`<div class="ltsRefSetEmpty">${failed(state,'sets')?'As séries não carregaram agora.':esc(exercise.source_text||'Ainda não há séries detalhadas.')}</div>`}</div>
      ${exerciseNotes(exercise,sets)}
    </article>`;
  }).join('')}</div>`;
}

function exercisesView(workout){
  const model=trainingSessionSummary(workout,state.data,state.domainStatus);
  return `<section class="ltsRefTrainPanel ltsRefExercisesPanel"><header><div><h2>Exercícios e séries</h2></div></header>${exerciseCards(workout)}${model.phases.unknown?`<details class="ltsTrainingPhaseDetails"><summary>Sobre os tipos de série</summary><p class="ltsTrainingPhaseNote">Tipo de série não informado em ${model.phases.unknown} ${model.phases.unknown===1?'série':'séries'}. Cargas e repetições foram preservadas.</p></details>`:''}</section>`;
}

function tabs(view){
  const options=[['summary','Resumo'],['exercises','Exercícios'],['history','Sessões'],['progress','Por exercício'],['plan','Plano']];
  return `<div class="ltsRefTrainTabs ltsRefTrainPrimaryTabs" role="tablist" aria-label="Detalhes do treino">${options.map(([key,label])=>`<button type="button" id="training-tab-${key}" data-depth-training-view="${key}" role="tab" aria-selected="${view===key}" aria-controls="training-tab-panel" tabindex="${view===key?0:-1}" class="${view===key?'active':''}">${label}</button>`).join('')}</div>`;
}

function exerciseNav(){return `<div class="ltsRefTrainTabs ltsRefExerciseNav" role="navigation" aria-label="Retorno do histórico do exercício"><button type="button" data-depth-training-view="exercises">Exercícios</button><button type="button" data-depth-training-view="progress">Todos os exercícios</button><button type="button" data-depth-training-view="history">Sessões</button></div>`;}

function renderPersonalWorkoutPlans(data,status,today=localHealthDay()){
  const plans=(data.workoutPlans||[]).filter(row=>row.status==='planned');
  const upcoming=plans.filter(plan=>validDay(plan.plan_date)>=today).sort((a,b)=>a.plan_date.localeCompare(b.plan_date));
  const older=plans.filter(plan=>validDay(plan.plan_date)<today).sort((a,b)=>String(b.plan_date||'').localeCompare(String(a.plan_date||'')));
  const card=plan=>`<article class="personalWorkoutPlan">
    <h3>${esc(plan.title)}</h3><p>${validDay(plan.plan_date)?`<time datetime="${esc(plan.plan_date)}">${fmtDate(plan.plan_date)}</time>`:'Data não informada'}${plan.location?` · ${esc(plan.location)}`:''}</p>
    <p class="personalWorkoutPlanText">${esc(plan.planned_content)}</p>
    ${plan.notes?`<p class="personalWorkoutPlanText">${esc(plan.notes)}</p>`:''}
    ${plan.source===workoutPlanSource?`<button type="button" class="ghostSmall" data-entry="workout-plan" data-workout-plan-id="${esc(plan.source_record_id)}">Editar planejamento</button>`:''}
  </article>`;
  const message=status.workoutPlans==='error'?'Não foi possível atualizar os planejamentos.':status.workoutPlans!=='ready'?'Carregando seus planejamentos.':plans.length?'':'Você ainda não salvou um planejamento.';
  return `<section class="planReview" id="personalWorkoutPlans">
    <h2>Meus treinos planejados</h2>
    <button type="button" class="primary" data-entry="workout-plan">Planejar treino</button>
    ${message?`<p role="status">${esc(message)}</p>`:''}
    ${status.workoutPlans==='ready'&&plans.length?`<h3>Próximas sessões</h3>${upcoming.map(card).join('')||'<p>Nenhuma sessão agendada a partir de hoje.</p>'}${older.length?`<section class="workoutPlanArchive"><h3>Fichas anteriores ou sem data</h3>${older.map(card).join('')}</section>`:''}`:''}
  </section>`;
}

export function renderProductTraining(){
  const rows=workoutRows();
  const selected=rows.find(w=>w.source_record_id===state.ui.openWorkout)||rows[0]||null;
  const requested=state.ui.productTrainingView;
  const view=['summary','exercises','history','exercise','progress','plan'].includes(requested)?requested:(requested==='session'?'summary':'summary');
  const heading=view==='plan'?'Plano x realizado':view==='progress'?'Histórico por exercício':view==='history'?'Treinos':view==='exercise'?exerciseHistoryTitle():selected?safe(selected.workout_type,'Sessão'):'Treinos';
  const subtitle=view==='summary'?trainingWeekText(state.data,state.domainStatus):view==='plan'?'Planeje suas sessões e consulte a comparação com o plano recebido.':view==='progress'?'Escolha um exercício para ver datas, cargas e repetições registradas.':view==='history'?'Busque qualquer sessão por ano, exercício ou local.':view==='exercise'?'Datas, cargas e repetições registradas por sessão.':selected?`${fmtDate(selected.workout_date)}${selected.location?` · ${selected.location}`:''}`:'Selecione uma sessão.';
  const returnRoute=state.ui.trainingReturnRoute==='analise'?'analise':'hoje';
  return `<section class="ltsTrainingV2 ltsTrainingReference" data-training-design="visual-session" data-training-view="${view}" data-workout-id="${esc(selected?.source_record_id||'')}">
    <header class="ltsRefTrainHeader"><button class="ltsRefTrainBack" ${view==='exercise'?'data-depth-training-view="exercises"':`data-route="${returnRoute}"${returnRoute==='analise'?' data-consume-training-return':' data-route-back'}`} aria-label="Voltar">‹</button><div><span>Treinos</span><h1 tabindex="-1" id="productTrainingTitle">${esc(heading)}</h1>${subtitle?`<p>${esc(subtitle)}</p>`:''}</div><button class="ltsRefTrainAdd" data-entry="workout" aria-label="Registrar treino"><span aria-hidden="true">+</span> Registrar treino</button></header>
    ${view==='exercise'?exerciseNav():tabs(view)}
    <div id="training-tab-panel" ${view==='exercise'?'':'role="tabpanel" aria-labelledby="training-tab-'+view+'"'}>${view==='plan'?renderPersonalWorkoutPlans(state.data,state.domainStatus)+renderTrainingPlan(state.data,state.domainStatus,state.ui):failed(state,'workouts')?errorCard('Os treinos não carregaram agora.'):view==='progress'?renderExerciseDirectory():view==='history'?renderTrainingHistory():view==='exercise'?renderExerciseHistory():selected?(view==='exercises'?exercisesView(selected):summaryView(selected)):'<div class="ltsRefTrainEmpty">Ainda não há treinos registrados.</div>'}</div>
  </section>`;
}
