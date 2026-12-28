import {formatReps} from './training-session.js';
import {dayCoverage} from './health-data-quality-view.js';
import {shift} from './week-model.js';
import {sourceWindowView} from './source-window-view.js';
import {state,esc,countLabel} from './core.js';
import {calendarReport,calendarReportCalendar} from './calendar-report-model.js';
import {sourceDisplayLabel,displaySource} from './source-display.js';
import {labResultText,labReferenceLabel} from './labs-layout-v2.js';
import {recordedLoadUnits} from './training-comparability.js';
import {stepsEvidenceNotice,renderStepsEvidence} from './steps-evidence-view.js';
import {stepValueText} from './steps-evidence.js';
import {renderCalendarOverview,renderCalendarSummaryPrint} from './calendar-report-overview.js';
import {weeklyStory,renderWeeklyStory} from './calendar-report-story.js';
export {shareWeeklyStory} from './calendar-report-sharing.js';

// Presentation and local printing only. No data writes, storage or network I/O.
const list=value=>Array.isArray(value)?value:[];
const numeric=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
const amount=(value,unit='',digits=1)=>numeric(value)==null?'Sem dado':`${value.toLocaleString('pt-BR',{maximumFractionDigits:digits})}${unit?' '+esc(unit):''}`;
const exactAmount=(value,unit='')=>numeric(value)==null?'Não informado':`${value.toLocaleString('pt-BR',{maximumSignificantDigits:21})}${unit?' '+esc(unit):''}`;
const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))?value.split('-').reverse().join('/'):'Data não informada';
const range=bounds=>bounds?.start?`${date(bounds.start)} a ${date(bounds.end)}`:'Período não informado';
const compactRange=calendar=>{
  const {start,end}=calendar.bounds,months=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
  const short=day=>`${Number(day.slice(8))} ${months[Number(day.slice(5,7))-1]}`;
  return start.slice(0,7)===end.slice(0,7)?`${Number(start.slice(8))}–${short(end)} ${end.slice(0,4)}`:start.slice(0,4)===end.slice(0,4)?`${short(start)} – ${short(end)} ${end.slice(0,4)}`:`${short(start)} ${start.slice(0,4)} – ${short(end)} ${end.slice(0,4)}`;
};
const paragraph=text=>text?`<p>${esc(text)}</p>`:'';
const note=text=>text?`<p class="ltsCalendarNote">${esc(text)}</p>`:'';
const source=metric=>sourceDisplayLabel(metric?.source,list(metric?.sources));
const unavailableLabel=status=>status==='error'?'Não carregou':status==='loading'?'Carregando':'Não disponível';
const metricUnavailable=metric=>metric.coverageUnavailable||metric.available===false||['error','unavailable','loading'].includes(metric.availability);
const metricDisplay=(metric,digits=1)=>metricUnavailable(metric)?metric.readError?'Falha ao carregar':metric.readPending?'Carregando':unavailableLabel(metric.availability):amount(metric.value,metric.unit,digits);
const metricCoverage=metric=>metricUnavailable(metric)?'Cobertura indisponível':dayCoverage(metric.count,metric.expectedDays,'encerrados com valor');
const changed=(value,unit='',digits=1)=>numeric(value)==null?'Sem comparação':`${value>0?'+':''}${amount(value,unit,Math.abs(value)>0&&Math.abs(value)<.1?3:digits)}`;
const eventLabels={taken:'Uso registrado',application:'Aplicação registrada',administered:'Aplicação registrada',applied:'Aplicação registrada',injection:'Aplicação registrada',started:'Início relatado',stopped:'Interrupção registrada',prescribed:'Prescrição registrada',planned:'Planejamento registrado',skipped:'Omissão registrada',missed:'Omissão registrada',reported:'Relato registrado'};
const headings={water:'Água',protein:'Proteína',energy:'Energia ingerida',activeEnergy:'Calorias ativas',totalEnergy:'Calorias totais gastas',steps:'Passos',sleep:'Sono'};
const label=metric=>headings[metric.key]||metric.label||'Registro';
const disclosure=(print,key,title,content,extra='')=>print?`<section class="ltsCalendarEvidence ${extra}" data-calendar-evidence="${esc(key)}"><h3>${esc(title)}</h3>${content}</section>`:`<details class="ltsCalendarEvidence ${extra}" data-disclosure="calendar-${esc(key)}" data-calendar-evidence="${esc(key)}"><summary>${esc(title)}</summary>${content}</details>`;
const comparisonReasons={source_changed:'A origem varia entre os dias. Consulte os totais por data.',no_source:'A origem escolhida não está disponível.',overlap_unresolved:'Pode haver registros do mesmo dia em mais de um aparelho.',partial_sources:'Parte das origens não carregou.',missing_observations:'Faltam registros em um dos períodos.',different_coverage_positions:'Os registros não cobrem os mesmos dias nos dois períodos.',insufficient_coverage:'Ainda há poucos dias equivalentes registrados.',no_closed_days:'O período ainda não tem dias encerrados.',empty_comparison:'Ainda não há dias encerrados equivalentes.'};

function metricComparison(metric){
  const c=metric.comparison;
  if(!c?.comparable)return `<div class="ltsCalendarComparison"><p>${esc(comparisonReasons[c?.reason]||'Faltam dias equivalentes da mesma origem para comparar com segurança.')}</p></div>`;
  const current=c.currentBounds,previous=c.previousBounds,expected=current?.closedDays??current?.days??metric.expectedDays;
  return `<div class="ltsCalendarComparison"><b>${changed(c.delta,metric.unit)} na média comparável</b><p>${amount(c.previous,metric.unit)} → ${amount(c.current,metric.unit)}</p><small>Anterior: ${range(previous)} · ${dayCoverage(c.previousDays,previous?.closedDays??previous?.days??expected)}<br>Selecionado: ${range(current)} · ${dayCoverage(c.currentDays,expected)}</small></div>`;
}
function metricEvidence(metric,{print=false}={}){
  const c=metric.comparison,points=list(metric.points),unit=metric.unit;
  const picker='';
  const rows=points.map(point=>{
    const values=point.stepReviewReason?esc(stepValueText(point.observations?.[0]?.receivedRaw??point.observations?.[0]?.receivedValue)):point.ambiguous?list(point.observations).map(item=>exactAmount(item.value,unit)).join(' / ')||'Em revisão':exactAmount(point.value,unit);
    const status=point.stepReviewReason?'Contagem em revisão; fora da média':point.ambiguous?'Mais de um valor; fora da média':point.open?'Hoje parcial; fora da média':point.knownPartial||point.excludeFromClosedMeans?'Registro incompleto; fora da média':point.reviewInvalid?'Registro ainda sem confirmação':point.value==null?'Sem valor':point.eligible===false?'Fora da média':'Usado na média';
    return `<li data-calendar-day="${esc(point.date)}"><span>${date(point.date)}</span><b>${values}</b><small>${status}${point.dailySource?' · '+esc(displaySource(point.dailySource)):''}</small></li>`;
  }).join('');
  const notices=[stepsEvidenceNotice(metric),metric.readNote,metric.requestedSourceMissing?'A origem escolhida está indisponível; nenhuma outra foi usada no lugar.':null,metric.availability==='partial'?'Parte dos registros está incompleta ou não carregou.':null,metric.source?.status==='held'?'Esta origem tem limitações e permanece separada das demais.':metric.source?.status==='candidate'?'Esta origem é um registro adicional; um valor recebido não confirma diário completo.':null,metric.ambiguousDays?`${metric.ambiguousDays} dia(s) com mais de um valor ficaram fora da média.`:null,metric.knownPartial?'Dias identificados como incompletos ficaram fora da média.':null,metric.unresolvedOverlap?'Possíveis registros de mais de um aparelho no mesmo dia não são somados; a comparação fica suspensa.':null,metric.note];
  return disclosure(print,metric.key,(print?'Sobre os dados de ':'Registros diários de ')+label(metric).toLowerCase(),`${picker}<p>Origem: ${esc(source(metric))}. Último registro recebido desta origem: ${date(metric.lastReceivedDate||metric.lastObservedDate||metric.lastDate)}.</p>${notices.filter(Boolean).map(paragraph).join('')}${c?.currentBounds?`<p>Trechos usados para comparação: ${range(c.currentBounds)} e ${range(c.previousBounds)}. As médias comparáveis podem usar um trecho menor que o período completo do cartão.</p>`:''}<ul class="ltsCalendarDays">${metric.coverageUnavailable?'<li>Os dias deste período não puderam ser verificados nesta atualização. Tente atualizar os dados.</li>':rows||'<li>Sem dias registrados nesta origem e período.</li>'}</ul>${renderStepsEvidence(metric)}`);
}
function metricChart(metric,calendar){
  if(metricUnavailable(metric))return '<p class="ltsCalendarChartEmpty">Gráfico indisponível nesta atualização.</p>';
  const points=list(metric.points).filter(point=>point.date<calendar.today&&point.eligible!==false&&!point.ambiguous&&!point.knownPartial&&!point.excludeFromClosedMeans&&numeric(point.value)!=null);
  if(!points.length)return '<p class="ltsCalendarChartEmpty">Ainda não há dias completos para o gráfico.</p>';
  const days=Math.max(1,calendar.bounds.closedDays),maximum=Math.max(1,...points.map(point=>point.value)),slot=280/days,width=Math.min(18,slot*.66),offset=day=>Math.round((Date.parse(day+'T12:00:00Z')-Date.parse(calendar.bounds.start+'T12:00:00Z'))/86400000);
  return `<figure class="ltsCalendarChart"><p class="ltsCalendarChartScale">Escala: 0 a ${amount(maximum,metric.unit,1)}</p><svg viewBox="0 0 300 76" role="img" aria-label="${esc(label(metric))}: valores por dia encerrado. Lacunas não são zero; valores e datas estão nos detalhes."><path class="ltsCalendarChartBaseline" d="M10 63H290"/>${points.map(point=>{const x=10+offset(point.date)*slot+slot/2,height=Number((point.value/maximum*50).toFixed(2));return `<g data-calendar-plot-date="${esc(point.date)}"><title>${date(point.date)}: ${exactAmount(point.value,metric.unit)}</title>${point.value===0?`<circle cx="${x}" cy="63" r="2.5"/>`:`<rect x="${x-width/2}" y="${Number((63-height).toFixed(2))}" width="${width}" height="${height}" rx="1"/>`}</g>`;}).join('')}</svg><figcaption><span>${date(calendar.bounds.start)}</span><span>${date(calendar.bounds.closedEnd)}</span></figcaption></figure>`;
}
function comparisonTable(model){
  return `<section class="ltsCalendarPrintComparison"><h2>Comparação dos indicadores</h2><p>Médias por dia com registro. Cada diferença usa os trechos de igual duração indicados abaixo.</p><table data-calendar-comparison-table><thead><tr><th scope="col">Indicador e origem</th><th scope="col">Período completo</th><th scope="col">Trechos comparáveis</th><th scope="col">Diferença</th></tr></thead><tbody>${list(model.metrics).map(metric=>{const c=metric.comparison;return `<tr><th scope="row">${esc(label(metric))}<small>${esc(source(metric))}</small></th><td>${metricDisplay(metric)}<small>${metricCoverage(metric)}<br>${range(model.calendar.bounds)}${metric.readNote?'<br>'+esc(metric.readNote):''}</small></td><td>${c?.comparable?`${amount(c.previous,metric.unit)} → ${amount(c.current,metric.unit)}<small>Anterior: ${range(c.previousBounds)} · ${c.previousDays} dias<br>Selecionado: ${range(c.currentBounds)} · ${c.currentDays} dias</small>`:esc(comparisonReasons[c?.reason]||'Sem dias equivalentes suficientes.')}</td><td>${c?.comparable?changed(c.delta,metric.unit):'Sem comparação'}</td></tr>`;}).join('')}</tbody></table></section>`;
}
function metricCard(metric,calendar,print=false){
  return `<article class="ltsCalendarMetric" data-calendar-metric="${esc(metric.key)}"><h3>${esc(label(metric))}</h3><p class="ltsCalendarAggregation">Média por dia com registro</p><p class="ltsCalendarMetricValue">${metricDisplay(metric,metric.key==='sleep'?1:0)}</p><p class="ltsCalendarCoverage">${metricCoverage(metric)}</p><p class="ltsCalendarSource">${esc(source(metric))}<span>${range(calendar.bounds)}</span>${metric.lastDate?`<span>Último valor no período: ${date(metric.lastDate)}</span>`:''}</p>${metric.readNote?note(metric.readNote):metric.availability==='partial'?note('Registros parciais; consulte os limites abaixo.'):''}${stepsEvidenceNotice(metric)?note(stepsEvidenceNotice(metric)):''}${sourceWindowView(metric,{scope:'calendar',print})}${metricChart(metric,calendar)}${print?'':metricComparison(metric)}${print?'':metricEvidence(metric)}</article>`;
}
function todayPanel(model){
  if(!model.calendar.bounds.includesToday)return '';
  const entries=list(model.todayMetrics),hasValue=entries.some(metric=>numeric(metric.value)!=null);
  return `<section class="ltsCalendarToday"><h3>Hoje · ${date(model.calendar.today)} · parcial</h3><p>Fora das médias e comparações. ${model.calendar.bounds.end<model.calendar.today?'Esta data também está fora do período selecionado. ':''}Os valores ainda podem mudar.</p>${hasValue||entries.some(metricUnavailable)?`<ul>${entries.map(metric=>`<li><b>${esc(label(metric))}: ${metricDisplay(metric,metric.key==='sleep'?1:0)}</b><span>${esc(source(metric))}${metric.readNote?' · '+esc(metric.readNote):metric.availability==='partial'?' · registro parcial':''}</span></li>`).join('')}</ul>`:note('Ainda não há valores de hoje nas origens selecionadas.')}</section>`;
}
function sessionEvidence(training,print=false){
  return list(training.rows).map(row=>{
    const detail=list(training.sessionSummaries).find(item=>item.workoutId===(row.sourceRecordId||row.source_record_id));
    const exercises=print?[]:list(row.exercises);
    return `<li class="ltsCalendarSession"><h4>${esc(row.workout_type||row.type||'Treino registrado')}</h4><p>${date(row.date||row.workout_date)} · ${esc(displaySource(row.source))}${row.location?' · '+esc(row.location):''}</p><p>${amount(row.duration_minutes??row.duration,'min')} · ${row.exerciseCount==null?'Não informados exercícios':countLabel(row.exerciseCount,'exercício','exercícios')} · ${row.setCount==null?'Não informadas séries':countLabel(row.setCount,'série','séries')}${row.extensionCount?` + ${countLabel(row.extensionCount,'prolongamento','prolongamentos')}`:''}</p>${detail?.sessionComment?`<p>Comentário registrado: ${esc(detail.sessionComment)}</p>`:''}${exercises.length?`<ul>${exercises.map(exercise=>`<li><b>${esc(exercise.exercise||exercise.name||'Exercício registrado')}</b><p>${esc(exercise.machine||'Equipamento não informado')} · grupo ${esc(exercise.group||exercise.muscle_group||'não informado')}</p>${list(exercise.recordedSets).length?`<ul>${exercise.recordedSets.map(set=>`<li>${esc(set.phase==='drop'?'Drop':set.phase==='rest_pause'?'Rest-pause':set.set_index!=null?'Série '+set.set_index:'Série')} · ${exactAmount(set.weight,recordedLoadUnits[set.weight_unit]||set.weight_unit||'unidade não informada')} × ${set.reps_raw?esc(formatReps(set.reps_raw)):numeric(set.reps_numeric)!=null?exactAmount(set.reps_numeric):'repetições não informadas'}${set.reps_raw||numeric(set.reps_numeric)!=null?' repetições':''}</li>`).join('')}</ul>`:note('Séries não disponíveis para este exercício.')}</li>`).join('')}</ul>`:''}${!print&&detail?.phases?note(`Fases registradas: ${detail.phases.working??'não informado'} de trabalho, ${detail.phases.warmup??'não informado'} de aquecimento e ${detail.phases.unknown??'não informado'} sem fase conhecida. Séries desconhecidas não são classificadas como trabalho.`):''}</li>`;
  }).join('');
}
function progression(training){
  const p=training.progression||{},comparable=list(p.comparable);
  return `<section class="ltsCalendarProgression"><h3>Evolução das cargas registradas</h3>${comparable.length?`<ul>${comparable.map(item=>`<li><h4>${esc(item.exercise)}</h4><p>${esc(item.machine)} · ${esc(item.location)} · ${amount(item.reps,'repetições',1)}</p><p>${exactAmount(item.previous?.value,recordedLoadUnits[item.unit]||item.unit)} em ${date(item.previous?.date)} → ${exactAmount(item.latest?.value,recordedLoadUnits[item.unit]||item.unit)} em ${date(item.latest?.date)} · diferença ${changed(item.delta,recordedLoadUnits[item.unit]||item.unit,3)}</p><p>Condições descritas nos registros equivalentes; a identidade física do equipamento e a execução não estão confirmadas.</p></li>`).join('')}</ul>`:note(p.available===false?'As séries não carregaram para comparar cargas.':'Ainda não há pares de cargas com condições registradas equivalentes neste período.')}${list(p.observed).length?note(`${p.observed.length} trajetória(s) têm descrições semelhantes, mas não confirmam condições equivalentes. Elas continuam disponíveis em Treinos.`):''}${note(p.note||p.notes||'A diferença de carga não comprova ganho de força. Fases, esforço ou equipamento desconhecidos limitam a comparação.')}</section>`;
}
function trainingPanel(model,print=false){
  const t=model.training||{},previous=t.previous;
  const knownGroups=list(t.recordedGroups).filter(group=>numeric(group.primary)!=null&&group.primary>=0);
  const groupMaximum=Math.max(0,...knownGroups.map(group=>group.primary));
  const chartAvailable=t.setsAvailable&&!t.partial&&!t.detailsPartial&&knownGroups.length===list(t.recordedGroups).length&&groupMaximum>0;
  const groups=list(t.recordedGroups).map(group=>`<li><b>${esc(group.label||'Grupo não informado')}</b><span>${countLabel(group.sessions??0,'sessão','sessões')} · ${group.exercises==null?'não informados exercícios':countLabel(group.exercises,'exercício','exercícios')} · ${group.primary==null?'não informadas séries':countLabel(group.primary,'série','séries')}${group.extensions?` + ${countLabel(group.extensions,'prolongamento','prolongamentos')}`:''}</span>${chartAvailable?`<svg class="ltsCalendarGroupBar" viewBox="0 0 280 12" role="img" aria-label="${esc(group.label||'Grupo não informado')}: ${countLabel(group.primary,'série registrada','séries registradas')}; escala comum de 0 a ${groupMaximum}. Prolongamentos indicados separadamente no texto."><rect class="ltsCalendarGroupTrack" x="0" y="0" width="280" height="12" rx="4"/><rect x="0" y="0" width="${Number((280*group.primary/groupMaximum).toFixed(2))}" height="12" rx="4"/></svg>`:''}</li>`).join('');
  const detail=`${list(t.notices).map(paragraph).join('')}${list(t.detailNotices).map(paragraph).join('')}${note(t.note)}<h4>Sessões do período</h4>${print?'<p>Todas as sessões desta janela estão resumidas abaixo. Exercícios e séries individuais continuam disponíveis no aplicativo, em Treinos e nos detalhes deste relatório.</p>':''}<ul class="ltsCalendarSessions">${sessionEvidence(t,print)||'<li>Sem sessão detalhada nesta janela.</li>'}</ul>${t.polar?`<h4>Registros Polar, separados do diário</h4><p>${t.polar.available?`${countLabel(t.polar.sessions??0,'registro','registros')} · ${amount(t.polar.recordedMinutes,'min')}`:'Os registros Polar não carregaram.'}</p><p>O mesmo treino pode aparecer nas duas origens; os totais não são somados.</p>${list(t.polar.rows).length?`<ul>${t.polar.rows.map(row=>`<li>${date(row.date||row.workout_date)} · ${esc(row.session_name||row.name||row.type||'Registro Polar')} · ${amount(row.duration_minutes??row.duration,'min')} · ${esc(displaySource(row.source||row.source_name||row.displaySource||'Polar'))}</li>`).join('')}</ul>`:''}`:''}`;
  const duration=numeric(t.recordedMinutes)!=null?`<p><b>${amount(t.recordedMinutes,'min',0)}</b><span>duração registrada</span></p>`:'';
  return `<section class="ltsCalendarTraining ltsCalendarSection"><h3>Treinos e grupos registrados</h3>${t.available&&!t.sessions?note('Sem treino registrado no período.'):!t.available?note(t.status==='error'?'Os treinos não carregaram nesta atualização. Nenhuma ausência foi tratada como zero.':'Os treinos ainda não estão disponíveis nesta atualização.'):`${t.partial?note('Alguns detalhes de treino estão incompletos. Confira as sessões e os limites abaixo.'):''}<div class="ltsCalendarTrainingCounts"><p><b>${t.sessions??0}</b><span>${t.sessions===1?'sessão registrada':'sessões registradas'}</span></p><p><b>${t.recordedDays??0}</b><span>${t.recordedDays===1?'dia com treino':'dias com treino'}</span></p>${duration}</div><p class="ltsCalendarCoverage">${t.durationCoverage?.sessions?countLabel(t.durationCoverage.sessions,'sessão','sessões')+' com duração informada':'Sem duração registrada'}</p>${previous?.available&&previous.sessions?note(`No período anterior (${range(model.calendar.previousBounds)}): ${countLabel(previous.sessions??0,'sessão','sessões')} em ${countLabel(previous.recordedDays??0,'dia','dias')}. Contagens de registros; não comprovam que todos os treinos foram registrados.`):''}${chartAvailable?note(`Séries registradas por grupo · escala comum de 0 a ${groupMaximum}. Incluem aquecimento e ajuste quando informados; prolongamentos ficam separados. Não estimam estímulo muscular.`):''}<ul class="ltsCalendarGroups">${groups||'<li>Grupos não informados nos exercícios disponíveis.</li>'}</ul>${list(t.todaySessions).length?note(t.todayNote):''}${note(t.groupNote)}${note(t.groupRoles?.note||'Grupos primários e secundários não estão informados. Os rótulos dos exercícios não estimam ativação muscular; uma sessão pode ter mais de um grupo.')}${progression(t)}${disclosure(print,'training','Sessões, origens e limites do treino',detail)}`}</section>`;
}
function labObservation(row,context=''){
  return `<li class="ltsCalendarLabRow"><h4>${esc(row.biomarker||'Marcador não informado')}</h4><p><b>${esc(labResultText(row))}</b> · ${date(String(row.collection_date||'').slice(0,10))}${context?' · '+esc(context):''}</p><p>${esc(row.laboratory||displaySource(row.source))} · método ${esc(row.method||'não informado')}</p><p>Referência do laudo: ${esc(row.reference_range||'não informada')}${labReferenceLabel(row)?' · '+esc(labReferenceLabel(row)):''}</p>${row.source_file?`<p>Documento: ${esc(row.source_file)}</p>`:''}</li>`;
}
function labsPanel(model,print=false){
  const labs=model.labs||{},comparisons=list(labs.comparisons),rows=list(labs.collections).flatMap(collection=>list(collection.rows||collection.results));
  const actualRows=rows.length?rows:list(labs.groups).flatMap(group=>list(group.rows));
  const content=`<ul class="ltsCalendarLabRows">${actualRows.map(row=>labObservation(row)).join('')}</ul>${comparisons.length?`<h4>Comparação com a coleta anterior</h4><ul>${comparisons.map(item=>`<li><h4>${esc(item.group?.label||item.current?.biomarker||'Marcador')}</h4>${item.comparable?`<p>${esc(labResultText(item.previous))} em ${date(String(item.previous.collection_date).slice(0,10))} → ${esc(labResultText(item.current))} em ${date(String(item.current.collection_date).slice(0,10))}. Diferença: ${changed(item.delta,item.current.unit,3)}.</p>`:`<p>${esc(item.comparisonReasonLabel||'Sem coleta anterior comparável.')}</p>`}${item.previous&&item.baselineOutsideWindow?`<p>Anterior fora do período selecionado: ${date(String(item.previous.collection_date).slice(0,10))}.</p>`:''}${item.previous?`<p>Anterior: ${esc(item.previous.laboratory||displaySource(item.previous.source))} · método ${esc(item.previous.method||'não informado')} · referência ${esc(item.previous.reference_range||'não informada')}.</p>`:''}</li>`).join('')}</ul>`:''}`;
  return `<section class="ltsCalendarLabs ltsCalendarSection"><h3>Exames no período</h3>${!labs.available?note(labs.status==='error'?'Os exames não carregaram nesta atualização.':'Os exames ainda não estão disponíveis nesta atualização.'):!actualRows.length?note('Nenhuma coleta registrada neste período. Exames não têm média semanal ou mensal.'):`<p>${labs.count??actualRows.length} resultados · ${labs.collectionCount??new Set(actualRows.map(row=>row.collection_date)).size} coletas</p>${disclosure(print,'labs','Resultados, referências e comparações',content)}`}${note(labs.note||'Somente coletas reais. Datas, laboratório, método e referência pertencem a cada resultado. Mudanças numéricas não definem melhora ou piora clínica.')}</section>`;
}
function planPanel(plan,print=false){
  if(!plan?.plan)return `<section class="ltsCalendarPlan"><h3>Plano alimentar</h3>${note(plan?.state==='empty'?'Nenhum plano alimentar documentado até esta data.':'O plano alimentar não está disponível nesta atualização.')}${list(plan?.notes).map(note).join('')}</section>`;
  const doc=plan.plan,retrospective=plan.state==='retrospective_required';
  const metrics=list(plan.metrics);
  // The inherited model marks the historical date relationship even while
  // comparison is blocked. Do not describe that relationship as active opt-in.
  const planNotes=list(plan.notes).map(text=>retrospective?String(text).replace(' A comparação é retrospectiva com a versão mais recente; não indica adesão passada e não combina metas de versões anteriores.',''):text);
  return `<section class="ltsCalendarPlan"><h3>Plano alimentar documentado</h3><p>Recebido em ${date(doc.received_on||doc.receivedOn)} · documento de ${date(doc.documented_on||doc.document_date)}.</p><p>Início de uso não informado. A data do documento não confirma vigência nem adesão.</p>${retrospective?`<p>Este período inclui datas anteriores ao documento ou ao recebimento do plano. A comparação retrospectiva está desativada; não descreve cumprimento passado.</p>${print?'':'<button type="button" data-plan-retrospective="true">Comparar retrospectivamente</button>'}`:`${plan.isRetrospective?'<p>Comparação retrospectiva; não indica adesão passada.</p>':''}<ul class="ltsCalendarPlanMetrics">${metrics.map(metric=>`<li><b>${esc(metric.label)}</b><p>${amount(metric.value,metric.unit)} por dia registrado · referência diária ${exactAmount(metric.target,metric.unit)}</p><p>${dayCoverage(metric.days,metric.expectedDays,'com valor')}${numeric(metric.delta)!=null?' · diferença numérica '+changed(metric.delta,metric.unit):''}${metric.latestDate?' · último valor '+date(metric.latestDate):''}</p>${note(metric.reason)}</li>`).join('')}</ul>`}<p>${plan.diaryFood?'Energia e proteína seguem o diário consolidado. Outros nutrientes':'Alimentação'} · ${esc(sourceDisplayLabel(plan.foodSource,plan.foodSources))}. Água · ${plan.diaryWater?'diário consolidado':esc(sourceDisplayLabel(plan.waterSource))}.</p>${note(plan.detailAvailability?.note)}${disclosure(print,'plan','Documento e limites do plano',`<p>Documento: ${esc(doc.source_file||'não informado')}. Origem: ${esc(displaySource(doc.source))}.</p><p>Conferência nas páginas: ${list(doc.verification?.pages).map(esc).join(', ')||'não informadas'}.</p>${planNotes.map(paragraph).join('')}${list(doc.arithmetic_notes).map(paragraph).join('')}${list(doc.notes).map(item=>paragraph(typeof item==='string'?item:`${item.text} · página(s) ${list(item.source_pages).join(', ')}`)).join('')}`)}</section>`;
}
function contextPanel(model,print=false){
  const protocol=model.protocol||{},rows=list(protocol.rows);
  const content=rows.length?`<ul>${rows.map(row=>`<li><h4>${esc(row.name||row.title||row.medication||'Registro de protocolo')}</h4><p>${date(row.date||row.event_date)} · ${esc(row.eventLabel||eventLabels[row.event_type]||'Ocorrência registrada; tipo não informado')}</p><p>${esc(displaySource(row.source))}${row.sourceFile||row.source_file?' · '+esc(row.sourceFile||row.source_file):''}</p>${note(row.temporalContext)}</li>`).join('')}</ul>`:note(protocol.available?'Nenhuma ocorrência documentada nesta janela.':'Os protocolos não carregaram nesta atualização.');
  return `<section class="ltsCalendarContext ltsCalendarSection"><h3>Protocolos e plano alimentar</h3>${disclosure(print,'protocol','Ocorrências documentadas no período',`${content}${protocol.ambiguousCount?note(`${protocol.ambiguousCount} registro(s) com informações conflitantes ficaram fora desta lista.`):''}${note(protocol.note||'Registro de ocorrência não confirma uso atual, adesão, ajuste de dose ou causa das mudanças observadas.')}`)}${planPanel(model.nutritionPlan,print)}</section>`;
}
function controls(calendar){
  const month=calendar.mode==='month',historic=['date','rollingDate'].includes(calendar.selection);
  const current=calendarReportCalendar({calendarReportMode:calendar.mode,calendarReportSelection:calendar.rolling?'rolling':'current'},calendar.today);
  const options=month?[['last','Mês anterior'],['current','Este mês'],['date','Escolher mês']]:[
    ['rolling','Até ontem'],['rollingDate','7 dias até a data escolhida'],
    ['last','Semana de calendário anterior'],['current','Semana de calendário atual'],['date','Semana de calendário por data']
  ];
  const limit=month?calendar.today.slice(0,7):calendar.rolling?shift(calendar.today,-1):calendar.today;
  const prev=month?'Mês anterior':calendar.rolling?'7 dias anteriores':'Semana de calendário anterior';
  const next=month?'Próximo mês':calendar.rolling?'7 dias seguintes':'Próxima semana de calendário';
  const period=month?(calendar.partial?'Mês parcial · hoje fora das médias':'Mês encerrado'):calendar.name+(calendar.partial?' · parcial':'');
  return `<div class="ltsCalendarControls">
    <div class="ltsCalendarModes" role="group" aria-label="Tipo de relatório">
      <button type="button" id="calendar-mode-week" data-calendar-mode="week" aria-pressed="${!month}">Semana</button>
      <button type="button" id="calendar-mode-month" data-calendar-mode="month" aria-pressed="${month}">Mês</button>
    </div>
    <div class="ltsCalendarArrows">
      <button type="button" id="calendar-prev" data-calendar-step="-1" aria-label="${prev}">‹</button>
      <div class="ltsReportWindow">
        <h2 aria-label="${range(calendar.bounds)}">${compactRange(calendar)}</h2>
        <p class="ltsReportPeriodState">${esc(period)}</p>
        <select id="calendar-selection" aria-label="Período · ${esc(period)}" data-calendar-control="selection">${options.map(([key,label])=>`<option value="${key}" ${calendar.selection===key?'selected':''}>${label}</option>`).join('')}</select>
      </div>
      <button type="button" id="calendar-next" data-calendar-step="1" aria-label="${next}" ${calendar.nominalBounds.start>=current.nominalBounds.start?'disabled':''}>›</button>
    </div>
    ${historic?`<label for="calendar-date">${month?'Mês do relatório':calendar.rolling?'Último dia do período':'Uma data da semana de calendário'}<input id="calendar-date" data-calendar-control="date" type="${month?'month':'date'}" max="${limit}" value="${month?calendar.date.slice(0,7):calendar.date}"></label>`:''}
  </div>`;
}
function highlightsPanel(model){
  const ranges=list(model.highlights?.ranges);
  if(!ranges.length)return '';
  const dates=days=>days.length===1?date(days[0]):`${days.length} dias: ${days.slice(0,2).map(date).join(', ')}${days.length>2?'…':''}`;
  const coincidence=model.highlights.coincidence;
  return `<section class="ltsCalendarHighlights" aria-label="Destaques dos registros"><h3>O que a média não mostra</h3><p>Menores e maiores valores dos dias usados nas médias. Registros não comprovam todas as refeições.</p><div class="ltsCalendarHighlightsGrid">${ranges.map(item=>`<article class="ltsCalendarHighlight" data-calendar-highlight="${esc(item.key)}"><h4>${esc(label(item))}</h4><p class="ltsCalendarHighlightRange">${amount(item.minimum.value,item.unit)} <span>a</span> ${amount(item.maximum.value,item.unit)}</p>${item.minimum.value===item.maximum.value?`<p>Mesmo valor nos ${item.count} dias com registro.</p>`:`<p>Menor: ${dates(item.minimum.dates)}<br>Maior: ${dates(item.maximum.dates)}</p>`}<p class="ltsCalendarSource">${esc(source(item))}<span>${dayCoverage(item.count,item.expectedDays,'encerrados com valor')}</span></p></article>`).join('')}</div>${coincidence?`<p class="ltsCalendarCoincidence" data-calendar-coincidence="${esc(coincidence.date)}">Em ${date(coincidence.date)}, o maior registro de energia (${amount(coincidence.energy,'kcal')}) coincidiu com o menor de fibras (${amount(coincidence.fiber,'g')}) da mesma origem. Isso descreve os registros; não estabelece causa ou adequação alimentar.</p>`:''}</section>`;
}
function reportContent(model,{print=false,detailOnly=false}={}){
  const calendar=model.calendar;
  return `${detailOnly?'<button type="button" id="calendar-export" data-calendar-print="full">PDF · dados completos</button>':`<header class="ltsCalendarHeading"><div><p class="ltsCalendarEyebrow">${print?'LTS HEALTH · ':''}RELATÓRIO ${calendar.mode==='month'?'MENSAL':'SEMANAL'}</p><h2>${calendar.rolling?calendar.name:calendar.mode==='month'?'Como foi meu mês':'Semana de calendário'}</h2><p class="ltsCalendarPeriod">${range(calendar.bounds)} <span class="ltsCalendarBadge">${calendar.partial?'Em andamento · parcial':'Período encerrado'}</span></p>${calendar.selectionNotice?note(calendar.selectionNotice):''}${calendar.partial?note(`Calendário completo: ${range(calendar.nominalBounds)}. O relatório usa apenas datas até ${date(calendar.today)}.`):note(calendar.rolling?calendar.name:calendar.mode==='week'?'Semana de calendário · segunda a domingo.':'Mês do calendário.')}</div>${print?'':'<button type="button" id="calendar-export" data-calendar-print>Imprimir / salvar PDF</button>'}</header>${print?'':controls(calendar)}`}${detailOnly?'':`<section class="ltsCalendarSummary" aria-label="Resumo do período"><h3>O período em resumo</h3><ul>${list(model.summary?.items).map(item=>`<li>${esc(item)}</li>`).join('')}</ul></section>`}${highlightsPanel(model)}${note(calendar.rolling?calendar.name:calendar.mode==='week'?'Semana de calendário · segunda a domingo.':'Mês do calendário.')}<div class="ltsCalendarMetrics">${list(model.metrics).map(metric=>metricCard(metric,calendar,print)).join('')}</div>${print?comparisonTable(model):''}${todayPanel(model)}${trainingPanel(model,print)}${labsPanel(model,print)}${contextPanel(model,print)}${print?`<section class="ltsCalendarAllEvidence"><h2>Dias, origens e limites dos indicadores</h2>${list(model.metrics).map(metric=>metricEvidence(metric,{print:true})).join('')}</section>`:''}${print?disclosure(print,'limits','Como ler este relatório',`${list(model.notes).map(paragraph).join('')}<p>Período encerrado não significa histórico completo. Os resultados descrevem os registros disponíveis, sem diagnóstico, prescrição ou relação de causa e efeito. Ausência de registro não confirma ausência da atividade.</p><p>O PDF contém apenas este relatório semanal ou mensal; as outras janelas de análise ficam no aplicativo.</p>`):''}${print?`<footer class="ltsCalendarPrintFooter">LTS Health · Relatório ${calendar.mode==='month'?'mensal':'semanal'} · ${range(calendar.bounds)} · Preparado em ${date(calendar.today)}. Arquivo criado localmente; compartilhe apenas com quem escolher.</footer>`:detailOnly?'<p class="ltsCalendarExportHelp">PDF com todos os dias e origens. Na impressão, escolha Salvar como PDF. Nada é enviado automaticamente.</p>':'<p class="ltsCalendarExportHelp">Na impressão, escolha Salvar como PDF, quando disponível. No iPhone, use as opções de impressão e compartilhamento do sistema para salvar ou enviar. Nada é enviado automaticamente.</p><p id="calendarReportStatus" class="ltsCalendarNote" role="status" aria-live="polite"></p>'}`;
}

// The face of the report follows the selected calendar. Only its explainer
// contains coverage and sources; sharing a closed week remains a separate action.
function periodSummary(model){
  const {training,calendar,metricsByKey}=model;
  const keys=['energy','protein','water'];
  const labels={energy:'Calorias',protein:'Proteína',water:'Água'};
  const readings=keys.map(k=>metricsByKey[k]);
  const use=m=>m&&!metricUnavailable(m)&&numeric(m.value)!=null;
  const comparable=[metricsByKey.protein,metricsByKey.energy,metricsByKey.water].find(m=>
    use(m)&&m.comparison?.comparable&&numeric(m.comparison.delta)!=null&&
    m.comparison.currentBounds?.end===calendar.bounds.closedEnd);
  const sessions=training?.available&&training.sessions>0?training.sessions:null;
  let verdict;
  if(comparable){
    const change=Math.round(Math.abs(comparable.comparison.delta));
    const direction=comparable.comparison.delta>0?'subiu':'caiu';
    const subject={protein:'A média de proteína',energy:'O consumo médio de calorias',water:'O consumo médio de água'}[comparable.key];
    const previous=calendar.mode==='month'?'ao mês anterior':'à semana anterior';
    verdict=subject+(change?' '+direction:' ficou estável')+' em relação '+previous+'.';
  }else if(!calendar.bounds.closedDays)verdict='Escolha um período com dias encerrados.';
  else if(!readings.some(use)&&!sessions)verdict='Escolha outro período para ver os registros.';
  else if(!use(metricsByKey.protein))verdict='Confira as refeições para acompanhar a proteína.';
  else if(!use(metricsByKey.water))verdict='Registre a água junto das refeições.';
  else if(!sessions)verdict='Confira os treinos registrados neste período.';
  else verdict='Veja como a alimentação variou entre os dias de treino.';
  const tile=(key,label,n,unit)=>`<div class="ltsReportKpi" data-report-kpi="${key}"><span>${label}</span><p><b>${n==null?'—':amount(n,'',0)}</b>${n==null?'':`<small>${esc(unit)}</small>`}</p></div>`;
  const body=readings.map((m,i)=>tile(keys[i],labels[keys[i]],use(m)?m.value:null,(m?.unit||'')+'/dia')).join('')+
    tile('training','Treinos',sessions,sessions===1?'sessão':'sessões');
  const html=`<section data-period-summary><h2>${esc(verdict)}</h2><div class="ltsReportKpis">${body}</div></section>`;
  const notes=readings.map((m,i)=>`<p><b>${labels[keys[i]]}</b> · ${m?esc(metricCoverage(m)):'Sem registro'}${m?.source?' · '+esc(source(m)):''}</p>`).join('');
  const about=`<details data-reading-about data-disclosure="report-method"><summary>Sobre estes dados</summary>
    <p>Mostramos médias dos dias encerrados com registro e contamos os treinos do período. O traço indica que não há valor disponível.</p>
    ${notes}${list(model.notes).map(paragraph).join('')}</details>`;
  return {html,about};
}
export function renderCalendarReport(data=state.data,status=state.domainStatus,ui=state.ui,today,explore=''){
  const model=calendarReport(data,status,ui,today),c=model.calendar;
  const story=renderWeeklyStory(weeklyStory(data,status,c.today,model)),summary=periodSummary(model);
  const heading=`<header class="ltsCalendarHeading ltsReportHeading"><div class="ltsStoryHistory"><span>Período</span><button type="button" id="calendar-summary-export" data-calendar-print="summary" aria-label="Imprimir / salvar PDF do resumo do período"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/></svg>PDF</button></div>${controls(c)}</header>`;
  return `<section class="ltsCalendarReport ltsCalendarCompact" id="calendarReport" aria-label="Relatório semanal e mensal">
    ${heading}${summary.html}
    <details class="readingDepth" data-disclosure="report-reading-depth"><summary>Ver detalhes do período</summary>
      ${renderCalendarOverview(model,{selected:ui.calendarReportChart,showSummary:false})}
      <details class="ltsCalendarFullDetails" data-disclosure="calendar-full"><summary><span>Dias, exames e comparações</span><span aria-hidden="true">＋</span></summary><div class="ltsCalendarDetailBody">${reportContent(model,{detailOnly:true})}</div></details>
      <details class="readingDepth" data-disclosure="weekly-share"><summary>Compartilhar a última semana</summary>${story}</details>
      ${explore}
    </details>
    ${summary.about}
    <p id="calendarReportStatus" class="ltsCalendarNote" role="status" aria-live="polite"></p>
  </section>`;
}
export function renderCalendarReportPrint(model){
  return `<article class="ltsCalendarReport ltsCalendarPrintDocument" aria-label="Relatório para impressão">${reportContent(model,{print:true})}</article>`;
}
export function calendarReportPrintTitle(model){
  const c=model.calendar;return `LTS Health - Relatório ${c.mode==='month'?'mensal':'semanal'} - ${c.bounds.start} a ${c.bounds.end}`;
}
/** A narrow UI patch. Calendar selection never changes rolling analysis windows. */
export function updateCalendarReportSelection(ui={},action,value,today){
  const c=calendarReportCalendar(ui,today);
  if(action==='mode')return ['week','month'].includes(value)?{calendarReportMode:value,calendarReportSelection:value==='week'?'rolling':'last'}:null;
  if(action==='selection'){
    if(value==='rolling'&&c.mode==='week')return {calendarReportSelection:value};
    if(value==='rollingDate'&&c.mode==='week')return {calendarReportSelection:value,calendarReportDate:c.bounds.closedEnd};
    return ['last','current','date'].includes(value)?{calendarReportSelection:value,...(value==='date'?{calendarReportDate:c.date}:{})}:null;
  }
  if(action==='date'){
    const raw=String(value||''),day=/^\d{4}-\d{2}$/.test(raw)?raw+'-01':raw,parsed=new Date(day+'T12:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==day||day>c.today)return null;
    if(c.rolling&&day>=c.today)return null;
    return {calendarReportSelection:c.rolling?'rollingDate':'date',calendarReportDate:day};
  }
  if(action==='step'&&[-1,1].includes(Number(value))){
    if(c.rolling){
      const target=shift(c.bounds.end,7*Number(value)),last=shift(c.today,-1);
      if(c.bounds.end===last&&Number(value)>0)return null;
      return target>=last?{calendarReportSelection:'rolling'}:{calendarReportSelection:'rollingDate',calendarReportDate:target};
    }
    const d=new Date(c.nominalBounds.start+'T12:00:00Z');if(c.mode==='month')d.setUTCMonth(d.getUTCMonth()+Number(value),1);else d.setUTCDate(d.getUTCDate()+7*Number(value));
    const target=d.toISOString().slice(0,10),current=calendarReportCalendar({calendarReportMode:c.mode,calendarReportSelection:'current'},c.today);
    if(target>current.nominalBounds.start)return null;
    return {calendarReportSelection:'date',calendarReportDate:target};
  }
  return null;
}

let restorePrint=null;
/** Keep the print invocation in the click's synchronous stack (Safari/iPhone).
 * No popup, upload or PDF service. All evidence is expanded in a fresh document.
 * afterprint also runs when the system dialog is canceled. */
export function printCalendarReport(data=state.data,status=state.domainStatus,ui=state.ui,today,{summary=false,story=false}={}){
  if(typeof document==='undefined'||typeof window==='undefined'||typeof window.print!=='function')return false;
  if(restorePrint)restorePrint();
  const previousTitle=document.title,active=document.activeElement,root=document.createElement('div');
  root.id='calendarPrintRoot';
  const model=story?weeklyStory(data,status,today):calendarReport(data,status,ui,today);
  root.innerHTML=story?renderWeeklyStory(model,{print:true}):summary?renderCalendarSummaryPrint(model):renderCalendarReportPrint(model);
  document.body.appendChild(root);
  document.title=story?'LTS Health - Minha semana - '+model.start+' a '+model.end:calendarReportPrintTitle(model);
  document.body.classList.add('ltsCalendarPrinting');
  const media=typeof window.matchMedia==='function'?window.matchMedia('print'):null;let finished=false;
  const cleanup=()=>{
    if(finished)return;finished=true;root.remove();document.title=previousTitle;document.body.classList.remove('ltsCalendarPrinting');
    window.removeEventListener('afterprint',cleanup);media?.removeEventListener?.('change',onMedia);media?.removeListener?.(onMedia);
    restorePrint=null;try{if(active?.isConnected)active.focus({preventScroll:true});}catch{}
  };
  const onMedia=event=>{if(!event.matches)cleanup();};
  restorePrint=cleanup;window.addEventListener('afterprint',cleanup,{once:true});
  if(media?.addEventListener)media.addEventListener('change',onMedia);else media?.addListener?.(onMedia);
  try{window.print();return true;}catch{cleanup();const message=document.getElementById('calendarReportStatus');if(message)message.textContent='Não foi possível abrir a impressão. Tente novamente no navegador do dispositivo.';return false;}
}
