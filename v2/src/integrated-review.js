import {conditionsText} from './body-guidance.js';
import {sourceDisplayLabel} from './source-display.js';
import {day,num,norm,fmtDate,fmtNum} from './core.js';
import {nutritionPeriodModel} from './home-period-model.js';
import {validDay} from './history-tools.js';
import {dailyWaterSource} from './native-water-model.js';
import {diaryHydration} from './diary-hydration.js';
import {localHealthDay,bodySourceLabel,medicationContext} from './health-context.js';
import {recoveryReport} from './reports-model.js';
import {labResultText} from './labs-layout-v2.js';

const ready=(status,key)=>status?.[key]==='ready';
const inside=(date,bounds)=>Boolean(date&&(!bounds.start||date>=bounds.start)&&(!bounds.end||date<=bounds.end));
const average=values=>values.length?values.reduce((sum,value)=>sum+value,0)/values.length:null;
const order=rows=>rows.sort((a,b)=>a.date.localeCompare(b.date));
const recordedPhases={warmup:'aquecimento',working:'série de trabalho',drop:'drop set',rest_pause:'rest-pause',other:'outra fase informada'};
export function recordedPhaseLabel(phase){
  const key=norm(phase);
  return !key?'fase não informada':Object.hasOwn(recordedPhases,key)?recordedPhases[key]:'fase anotada sem classificação';
}

function sourcesOf(rows,today){
  const groups=new Map();
  for(const row of rows){
    const key=norm(row.source);if(!key)continue;
    if(!groups.has(key))groups.set(key,{key,label:row.source,rows:[]});
    groups.get(key).rows.push(row);
  }
  return [...groups.values()].map(s=>({...s,rows:order(s.rows),closedDays:s.rows.filter(r=>r.date<today).length}))
    .sort((a,b)=>b.closedDays-a.closedDays||b.rows.length-a.rows.length||a.key.localeCompare(b.key));
}
function selectSource(sources,requested){
  // A large legacy import must not hide a newer connected source. Preserve an
  // explicit selection; otherwise start with the most recently observed source.
  return sources.find(s=>s.key===requested)||[...sources].sort((a,b)=>(b.rows.at(-1)?.date||'').localeCompare(a.rows.at(-1)?.date||'')||b.closedDays-a.closedDays)[0]||null;
}

// Date joins are exact. Missing days are not zeroes; neither source interpolation
// nor device pooling is allowed. The current calendar day is context, not a cohort.
export function integratedReview(data={},status={},bounds={},ui={},today=localHealthDay()){
  const nutrition=nutritionPeriodModel(data,status,bounds,ui,today);
  const nutritionRows=nutrition.rows;
  const hydration=diaryHydration(data,status),waterAvailable=hydration.available;
  const windowWater=hydration.rows.filter(row=>inside(validDay(row.date),bounds));
  const waterSources=sourcesOf(windowWater,today);
  if(waterSources.length>1&&windowWater.some(row=>row.native)){
    waterSources.unshift({...dailyWaterSource,rows:windowWater,closedDays:windowWater.filter(r=>r.date<today&&!r.partial).length});
  }
  const waterSource=selectSource(waterSources,ui.reviewWaterSource),waterRows=waterSource?.rows||[];
  const recovery=recoveryReport(data,status,bounds);
  const sleepSources=recovery.series.filter(s=>s.metric==='sleep_duration_h'&&norm(s.unit)==='h')
    .map(s=>({key:s.key,label:s.label,rows:s.points.filter(p=>p.value>=0&&p.value<=24).map(p=>({...p,source:s.label}))}))
    .map(s=>({...s,closedDays:s.rows.filter(r=>r.date<today).length}))
    .sort((a,b)=>b.closedDays-a.closedDays||b.rows.length-a.rows.length||a.key.localeCompare(b.key));
  const sleepSource=selectSource(sleepSources,ui.reviewSleepSource),sleepRows=sleepSource?.rows||[];
  const trainingRows=ready(status,'workouts')?(data.workouts||[]).filter(r=>r.is_canonical===true&&r.record_status!=='quarantined'&&inside(validDay(r.workout_date),bounds)):[];
  const trainingDays=new Map();
  for(const row of trainingRows){const date=day(row.workout_date);if(!trainingDays.has(date))trainingDays.set(date,[]);trainingDays.get(date).push(row);}
  const contextRows=(key,dateKey)=>ready(status,key)?(data[key]||[]).filter(r=>inside(validDay(r[dateKey]),bounds)):[];
  const body=contextRows('body','measured_at'),labs=contextRows('labs','collection_date'),treatments=contextRows('treatments','event_date');
  const dates=[...new Set([...nutritionRows.map(r=>r.date),...waterRows.map(r=>r.date),...sleepRows.map(r=>r.date),...trainingDays.keys(),...body.map(r=>day(r.measured_at)),...labs.map(r=>day(r.collection_date)),...treatments.map(r=>day(r.event_date))])].sort();
  const selectedDate=dates.includes(ui.reviewDate)?ui.reviewDate:dates.at(-1)||null;
  const byDate=rows=>new Map(rows.map(r=>[r.date,r]));
  const nutritionByDate=byDate(nutritionRows),waterByDate=byDate(waterRows),sleepByDate=byDate(sleepRows);
  const days=dates.map(date=>({date,open:date>=today,nutrition:nutritionByDate.get(date)||null,water:waterByDate.get(date)||null,sleep:sleepByDate.get(date)||null,workouts:trainingDays.get(date)||[],body:body.filter(r=>day(r.measured_at)===date),labs:labs.filter(r=>day(r.collection_date)===date),treatments:treatments.filter(r=>day(r.event_date)===date)}));
  const closed=days.filter(d=>!d.open),closedWater=waterRows.filter(r=>r.date<today&&!r.partial),closedSleep=sleepRows.filter(r=>r.date<today);
  const contrast=(rows,available)=>{
    const withTraining=rows.filter(r=>r.date<today&&trainingDays.has(r.date)),withoutTraining=rows.filter(r=>r.date<today&&!trainingDays.has(r.date));
    const comparable=available&&withTraining.length>=5&&withoutTraining.length>=5;
    const a=average(withTraining.map(r=>r.value)),b=average(withoutTraining.map(r=>r.value));
    return{available,withTraining,withoutTraining,withMean:a,withoutMean:b,comparable,delta:comparable?a-b:null};
  };
  const intervalDays=bounds.start&&bounds.end?Math.max(1,Math.round((Date.parse(bounds.end)-Date.parse(bounds.start))/86400000)+1):null;
  return{bounds,today,intervalDays,dates,days,closed,selectedDate,selected:days.find(d=>d.date===selectedDate)||null,
    nutrition:{...nutrition,ambiguousDays:new Set(nutrition.duplicates.map(row=>row.date)).size,unknownDays:nutrition.unknownRows},
    water:{available:waterAvailable,partial:hydration.partial,sources:waterSources,source:waterSource,rows:waterRows,closedRows:closedWater,mean:average(closedWater.map(r=>r.value)),conflicts:hydration.conflicts.filter(r=>inside(validDay(r.date),bounds))},
    sleep:{available:ready(status,'sourceMetrics'),sources:sleepSources,source:sleepSource,rows:sleepRows,closedRows:closedSleep,mean:average(closedSleep.map(r=>r.value))},
    training:{available:ready(status,'workouts'),rows:trainingRows,days:trainingDays.size,closedDays:closed.filter(d=>d.workouts.length).length},
    overlaps:{foodWater:waterAvailable?closed.filter(d=>d.nutrition&&d.water).length:null,foodWaterTraining:waterAvailable&&ready(status,'workouts')?closed.filter(d=>d.nutrition&&d.water&&d.workouts.length).length:null,foodWaterSleep:waterAvailable?closed.filter(d=>d.nutrition&&d.water&&d.sleep).length:null},
    contrasts:{water:contrast(closedWater,waterAvailable&&!hydration.partial&&waterSource?.key!==dailyWaterSource.key&&ready(status,'workouts')),sleep:contrast(sleepRows,ready(status,'sourceMetrics')&&ready(status,'workouts'))}};
}

export function consultationLines(review,reports,evolution=null){
  const v=(value,unit='',digits=1)=>num(value)==null?'Sem dado':`${fmtNum(value,digits)}${unit?` ${unit}`:''}`;
  const coverage=(label,domain)=>`${label}: ${domain.closedRows.length} dias encerrados com registro · ${sourceDisplayLabel(domain.source,domain.sources||[])}`;
  const lines=['LTS Health · resumo para consulta',`Gerado em ${fmtDate(review.today)} · janela ${fmtDate(review.bounds.start)} a ${fmtDate(review.bounds.end)}`,
    'Resumo pessoal descritivo. Não é laudo, diagnóstico ou recomendação de tratamento. Nenhum envio a terceiros é feito pelo aplicativo.',
    '', 'LEITURA PARA A CONSULTA',...(evolution?.takeaways.length?evolution.takeaways.map(f=>`${f.title}. ${f.meaning} ${f.evidence} ${f.limit}`):['Sem síntese sustentada pelos registros disponíveis nesta janela.']),
    '', 'EVOLUÇÃO OBSERVADA',...(evolution?.findings.length?evolution.findings.map(f=>`${f.title}. ${f.text} ${f.detail}`):['Sem mudança comparável confirmada na janela escolhida. Valores e datas seguem abaixo.']),
    '', 'ALIMENTAÇÃO, ÁGUA E SONO',
    review.nutrition.requestedSourceMissing?`Alimentação: ${review.nutrition.selectionMessage}`:review.nutrition.available?coverage('Alimentação',review.nutrition):'Alimentação: leitura indisponível.',
    ...(review.nutrition.source?.knownPartialRows?.length?[`Totais parciais fora das médias: ${review.nutrition.source.knownPartialRows.map(r=>fmtDate(r.date)).join(', ')}.`]:[]),
    `Energia média: ${v(review.nutrition.means.calories_kcal,'kcal',0)} · ${review.nutrition.counts.calories_kcal} dias com valor.`,
    `Proteína média: ${v(review.nutrition.means.protein_g,'g',0)} · ${review.nutrition.counts.protein_g} dias com valor.`,
    review.water.available?`Água: último total${review.water.partial?' parcial':''} ${v(review.water.rows.at(-1)?.value,'mL',0)} em ${fmtDate(review.water.rows.at(-1)?.date)} · ${review.water.source?.label||'sem origem'}.${review.water.closedRows.length>=5?` Média dos dias encerrados com valor: ${v(review.water.mean,'mL',0)}.`:' Histórico curto; sem média de período.'}`:'Água: não foi possível atualizar os registros nesta consulta.',
    review.sleep.available?`${coverage('Sono',review.sleep)} · ${review.sleep.closedRows.length>=5?`média ${v(review.sleep.mean,'h',1)}`:`último sono ${v(review.sleep.rows.at(-1)?.value,'h')} em ${fmtDate(review.sleep.rows.at(-1)?.date)}`}.`:'Sono: leitura indisponível.',
    '', 'CRUZAMENTOS DESCRITIVOS'];
  for(const[key,label,unit]of [['water','Água','mL'],['sleep','Sono','h']]){
    const c=review.contrasts[key];
    lines.push(!c.available?`${label}: comparação bloqueada por leitura indisponível.`:c.comparable?`${label}: ${v(c.withMean,unit)} em ${c.withTraining.length} dias com treino registrado versus ${v(c.withoutMean,unit)} em ${c.withoutTraining.length} dias sem treino registrado.`:`${label}: base insuficiente (${c.withTraining.length} dias com treino e ${c.withoutTraining.length} sem treino registrado; mínimo descritivo de 5 por grupo).`);
  }
  const body=reports.body.latest;
  lines.push('', 'COMPOSIÇÃO E EXAMES',body?`Última medição na janela: ${fmtDate(body.measured_at)} · ${bodySourceLabel(body)} · peso ${v(body.weight_kg,'kg')} · gordura ${v(body.body_fat_pct,'%')}.`:reports.body.reason==='unavailable'?'Composição: leitura indisponível.':'Composição: sem medição sem conflito disponível nesta janela.');
  if(body)lines.push(`Músculo esquelético: ${v(body.skeletal_muscle_mass_kg,'kg')} · massa de gordura ${v(body.fat_mass_kg,'kg')}.`,reports.body.available?`Mudanças entre medições compatíveis: peso ${v(reports.body.changes.weight_kg,'kg')}; gordura ${v(reports.body.changes.fat_mass_kg,'kg')}; músculo ${v(reports.body.changes.skeletal_muscle_mass_kg,'kg')}; anterior ${fmtDate(reports.body.previous?.measured_at)}.`:'Diferença corporal automática indisponível: confira origem, aparelho e datas nos detalhes.');
  if(reports.body.available||reports.segmental?.available)lines.push(conditionsText);
  const comparisons=reports.labs.comparisons||[];
  lines.push(reports.labs.available?`${comparisons.length} marcadores presentes na janela; ${comparisons.filter(r=>r.comparable).length} com anterior comparável por laboratório, unidade, método e referência registrados.`:'Exames: leitura indisponível.');
  const seg=reports.segmental;
  if(seg?.latest)lines.push(`Avaliação regional: ${seg.previous?`anterior ${fmtDate(seg.previous.measured_at)} → `:''}atual ${fmtDate(seg.latest.measured_at)}. Massa magra inclui outros tecidos e água; não equivale a músculo isolado.`,...seg.parts.map(p=>`${p.label}: massa magra ${v(p.previous,'kg',2)} → ${v(p.current,'kg',2)}; gordura ${v(p.previousFat,'kg',2)} → ${v(p.fat,'kg',2)}.${seg.available?` Diferença de massa magra ${v(p.delta,'kg',2)} e gordura ${v(p.fatDelta,'kg',2)} na mesma série.`:' Sem diferença automática: comparação de aparelho e origem não confirmada.'}`));
  const preferred=['Hemoglobina Glicada (A1C)','LDL-Colesterol','Triglicérides','Hemoglobina','Hematócrito','Ferritina','Testosterona Total','Estradiol'];
  const featured=[...preferred.map(label=>comparisons.find(row=>row.group.label===label)).filter(Boolean),...comparisons.filter(row=>!preferred.includes(row.group.label))].slice(0,12);
  for(const row of featured)if(row.current)lines.push(`${row.group.label}: ${labResultText(row.current)} em ${fmtDate(row.current.collection_date)} · ${row.current.laboratory||row.current.source||'origem não informada'} · ${row.current.method||'método não informado'}. Referência do laudo: ${row.current.reference_range||'não informada'}.${row.previous?` Anterior${row.comparable?' comparável':''}: ${labResultText(row.previous)} em ${fmtDate(row.previous.collection_date)}${row.baselineOutsideWindow?' (contexto fora da janela)':''}. Referência anterior: ${row.previous.reference_range||'não informada'}.${row.comparable?` Diferença: ${row.delta>0?'+':''}${v(row.delta,row.current.unit==='%'?'p.p.':row.current.unit,2)}; mesmo laboratório, unidade, método e referência registrados. Variação isolada não confirma melhora ou piora clínica.`:` Sem diferença automática: ${row.comparisonReasonLabel||'comparação não estabelecida'}`}`:' Sem resultado anterior sem conflito.'}`);
  if(evolution){
    lines.push('','METAS INFORMADAS');
    if(evolution.goalReference){const {row,meta}=evolution.goalReference,b=meta.body_targets;lines.push(`Referências históricas documentadas em ${fmtDate(meta.documented_on)} · ${meta.source}: proteína > ${v(row.protein_g,'g/dia',0)}, energia mínima ${v(row.calories_kcal,'kcal/dia',0)}, água ${v(row.water_ml,'mL/dia',0)}. Vigência atual não confirmada; não entram como metas dos dias observados.`);if(b)lines.push(`Objetivo corporal aproximado informado para ${fmtDate(b.target_date)}: ${v(b.weight_kg_min,'',0)}–${v(b.weight_kg_max,'kg',0)}, músculo ${v(b.skeletal_muscle_mass_kg,'kg',0)}, gordura ${v(b.body_fat_pct,'%',0)}.`);}
    for(const[key,label,unit]of [['calories_kcal','Energia','kcal'],['protein_g','Proteína','g']]){const g=evolution.nutritionTargets[key];lines.push(g.count?`${label}: consumo médio ${v(g.actual,unit,0)} versus meta média vigente ${v(g.target,unit,0)} nos mesmos ${g.count} dias.`:`${label}: sem meta informada para os dias observados.`);}
    if((evolution.documentedWaterReference||evolution.waterReference)?.dateBasis==='document_update'){const ref=evolution.documentedWaterReference||evolution.waterReference;lines.push('','BASE DOCUMENTAL DE ÁGUA',`Base ${v(ref.value,'mL/dia',0)} documentada em ${fmtDate(ref.documentedOn)}. ${ref.notes}`,`${evolution.latestWater?`Último total registrado em ${fmtDate(evolution.latestWater.date)}; totais podem ser parciais.`:'Sem total registrado nesta janela.'} Não aplicada como meta clínica nem à média de toda a janela; adicional por exercício não calculado automaticamente.`);}
    const w=evolution.latestSession;if(w)lines.push('','ÚLTIMA SESSÃO',`${fmtDate(w.workout_date)} · ${w.workout_type||'Treino'} · ${w.location||'local não informado'} · ${v(w.duration_minutes,'min')} · ${w.exerciseCount??'—'} exercícios · ${w.setCount??'—'} séries${w.extensionCount?` principais + ${w.extensionCount} prolongamentos`:' anotadas'}.`,w.notes||'');
    for(const ex of evolution.latestExercises||[])lines.push(`${ex.exercise} · ${ex.machine||'aparelho não informado'}: ${ex.recordedSets.map(set=>`${v(set.weight,set.weight_unit||'unidade não informada',Number.isInteger(num(set.weight))?0:1)} × ${num(set.reps_numeric)!=null?v(set.reps_numeric,'reps',Number.isInteger(num(set.reps_numeric))?0:1):set.reps_raw||'reps não informadas'} · ${recordedPhaseLabel(set.phase)}`).join('; ')||'séries não disponíveis'}.`);
    lines.push('','PROTOCOLOS NO CONTEXTO',...(evolution.recentTreatments.length?evolution.recentTreatments.map(t=>`${fmtDate(t.event_date)} · ${t.medication} · ${medicationContext(t)} · ${t.notes||''}`):['Sem evento de aplicação na janela ou fonte indisponível.']));
  }
  lines.push('', 'LIMITES E PERGUNTAS PARA A CONSULTA','Médias e cruzamentos excluem hoje; registros de hoje podem estar incompletos. Dias sem registro não significam zero, descanso confirmado ou diário completo.',
    'Sono usa a data fornecida pela origem: coincidir com o treino não identifica a noite anterior ou posterior. Polar e musculação não são somados.',
    'Diferenças entre grupos descrevem estes registros, sem provar causa, efeito ou adequação. O mínimo de 5 dias não é um teste de significância.',
    `Totais alimentares ambíguos excluídos: ${review.nutrition.ambiguousDays}; origem alimentar desconhecida: ${review.nutrition.unknownDays}; datas de água em conflito: ${review.water.conflicts.length}.`,
    'As condições das medições corporais são comparáveis? O registro alimentar representa o dia completo? Os exames precisam de contexto clínico ou confirmação?');
  return lines;
}
