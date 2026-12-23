import {calendar as closedCalendar,diaryReadings} from './week-model.js';
import {dailyCoverageAudit} from './health-data-quality.js';
import {healthDashboardModel,healthDashboardComparisonRule,nutritionReportMetrics} from './health-dashboard-model.js';
import {dashboardContext} from './health-dashboard-context.js';
import {trainingSessionSummary} from './training-session-summary.js';
import {trainingComparability} from './training-comparability.js';
import {laboratoryReport} from './reports-model.js';
import {nutritionPlanComparison} from './nutrition-plan-comparison.js';
import {calendarReportHighlights} from './calendar-report-highlights.js';

// Read-only calendar reports. No database writes, recommendations, clinical
// targets, inferred activity, causal scores, or aggregation across origins.
const DAY=86400000;
const keys=['water','protein','energy','carbs','fat','fiber','steps','activeEnergy','sleep'];
const date=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const parsed=new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value?value:null;
};
const recordedDay=value=>typeof value==='string'?date(value.slice(0,10)):null;
const add=(day,amount)=>new Date(Date.parse(`${day}T12:00:00Z`)+amount*DAY).toISOString().slice(0,10);
const count=(start,end)=>start>end?0:Math.round((Date.parse(`${end}T12:00:00Z`)-Date.parse(`${start}T12:00:00Z`))/DAY)+1;
const inside=(day,bounds)=>Boolean(day&&bounds&&day>=bounds.start&&day<=bounds.end);
const display=day=>day.split('-').reverse().join('/');
const text=value=>typeof value==='string'?value.trim():'';
const unique=values=>[...new Set(values)];
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const fingerprint=value=>JSON.stringify(stable(value));
const state=(status,key)=>['ready','loading','error'].includes(status?.[key])?status[key]:'unavailable';
function localDay(value=new Date()){
  if(date(value))return value;
  if(!(value instanceof Date)&&!(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&date(value.slice(0,10))))throw new RangeError('today must be a valid calendar date or an instant with timezone');
  const instant=value instanceof Date?value:new Date(value);
  if(!Number.isFinite(instant.getTime()))throw new RangeError('today must be valid');
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(instant);
  return ['year','month','day'].map(type=>parts.find(part=>part.type===type).value).join('-');
}
function bounds(start,end,today){
  const closedEnd=end<today?end:add(today,-1);
  return {start,end,days:count(start,end),closedEnd,closedDays:count(start,closedEnd),includesToday:inside(today,{start,end})};
}
function monthEnd(start){
  const [year,month]=start.split('-').map(Number),next=new Date(`${start.slice(0,7)}-01T12:00:00Z`);
  next.setUTCFullYear(year,month,0);return next.toISOString().slice(0,10);
}
function nominal(mode,anchor){
  if(mode==='month'){const start=`${anchor.slice(0,7)}-01`;return {start,end:monthEnd(start)};}
  const weekday=new Date(`${anchor}T12:00:00Z`).getUTCDay(),start=add(anchor,-((weekday+6)%7));
  return {start,end:add(start,6)};
}

/** Calendar dates are interpreted in São Paulo, never the browser timezone.
 * The default week is exactly the closed window on Hoje. Arrows move it by
 * seven days. Calendar weeks remain explicit options for historical reports.
 * Current calendar periods stop today. Means stop yesterday. Month comparison
 * uses only the common closed-day prefix. */
export function calendarReportCalendar(ui={},today){
  today=localDay(today);
  const mode=ui.calendarReportMode==='month'?'month':'week';
  const defaultSelection=mode==='week'?'rolling':'last';
  const requestedSelection=ui.calendarReportSelection||defaultSelection;
  const choices=mode==='week'?['rolling','rollingDate','last','current','date']:['last','current','date'];
  const rawDate=ui.calendarReportDate,requestedDate=date(mode==='month'&&typeof rawDate==='string'&&/^\d{4}-\d{2}$/.test(rawDate)?`${rawDate}-01`:rawDate);
  const selectionAdjusted=!choices.includes(requestedSelection)||
    (requestedSelection==='date'&&(!requestedDate||requestedDate>today))||
    (requestedSelection==='rollingDate'&&(!requestedDate||requestedDate>=today));
  const selection=selectionAdjusted?defaultSelection:requestedSelection;
  const rolling=selection==='rolling'||selection==='rollingDate';
  const anchor=selection==='rolling'?add(today,-1):selection==='last'?add(nominal(mode,today).start,-1):selection==='current'?today:requestedDate;
  const closed=rolling?closedCalendar('7',add(anchor,1)):null;
  const whole=closed?.bounds||nominal(mode,anchor),previous=closed?.previousBounds||nominal(mode,add(whole.start,-1));
  const nominalBounds=bounds(whole.start,whole.end,today),currentBounds=bounds(whole.start,whole.end<today?whole.end:today,today);
  const previousBounds=bounds(previous.start,previous.end,today),comparisonDays=Math.min(currentBounds.closedDays,previousBounds.closedDays);
  const comparisonBounds=comparisonDays?bounds(currentBounds.start,add(currentBounds.start,comparisonDays-1),today):null;
  const previousComparisonBounds=comparisonDays?bounds(previousBounds.start,add(previousBounds.start,comparisonDays-1),today):null;
  const partial=whole.end>=today,unequalMonths=mode==='month'&&nominalBounds.days!==previousBounds.days;
  const comparisonTruncated=comparisonDays!==currentBounds.closedDays||comparisonDays!==previousBounds.closedDays;
  const name=rolling?(selection==='rolling'?'Últimos 7 dias encerrados':'7 dias encerrados'):mode==='week'?'Semana de calendário':'Mês';
  const label=mode==='week'?`${name} · ${display(whole.start)} a ${display(whole.end)}`:new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${whole.start}T12:00:00Z`));
  const comparisonNote=!comparisonDays?'Ainda não há dia encerrado neste período. Hoje aparece separado, sem média nem diferença.':
    `${comparisonTruncated||unequalMonths?'Somente os primeiros dias de cada período: ':''}${comparisonDays} dias encerrados, ${display(comparisonBounds.start)} a ${display(comparisonBounds.end)} versus ${display(previousComparisonBounds.start)} a ${display(previousComparisonBounds.end)}.${unequalMonths?' Os meses têm durações diferentes; os dias adicionais ficam na média do mês, fora da diferença.':''}${partial?' O período atual é parcial; os dias futuros não entram na cobertura.':''} A média do período inteiro e a média usada na diferença podem ser distintas.`;
  return {mode,rolling,selection,date:anchor,today,timezone:'America/Sao_Paulo',label,name,partial,temporalStatus:partial?'partial':'complete',selectionAdjusted,
    selectionNotice:selectionAdjusted?'A seleção não é válida. Exibimos o último período completo.':null,
    nominalBounds,bounds:currentBounds,previousBounds,comparisonBounds,previousComparisonBounds,comparisonDays,comparisonTruncated,unequalMonths,comparisonNote,
    labelWithStatus:`${label} · ${partial?'parcial até '+display(today):'encerrado'}`};
}
function explicitUI(ui,current,previous=null){return {...ui,dashboardSources:{...ui.dashboardSources,...ui.calendarReportSources},dashboardCalendar:{bounds:current,previousBounds:previous}};}
function sum(items,key){return items.every(item=>item[key]!=null)?items.reduce((total,item)=>total+item[key],0):null;}
function metricReadDiagnostics(metric,status){
  const domains=metric.byDiary&&['sleep','activeEnergy'].includes(metric.key)?['sourceMetrics']:['water','protein','energy','carbs','fat','fiber'].includes(metric.key)?['nutrition','sourceMetrics']:['metrics','sourceMetrics'];
  if(metric.key==='water'&&status.waterEntries)domains.push('waterEntries');
  if(['energy','protein'].includes(metric.key)&&status.mealEntries)domains.push('mealEntries');
  const domainStates=Object.fromEntries(domains.map(domain=>[domain,state(status,domain)]));
  const readyDomains=domains.filter(domain=>domainStates[domain]==='ready'),failedDomains=domains.filter(domain=>domainStates[domain]==='error'),pendingDomains=domains.filter(domain=>domainStates[domain]==='loading');
  const readError=failedDomains.length>0,readPending=pendingDomains.length>0,readComplete=readyDomains.length===domains.length,readHasReadySource=readyDomains.length>0;
  const partialRead=readHasReadySource&&!readComplete,readStatus=readComplete?'ready':partialRead?'partial':readError?'error':readPending?'loading':'unavailable';
  const hasValue=metric.value!==null,coverageUnavailable=!hasValue&&!readComplete;
  const readNote=readComplete?null:readError?(hasValue?'Parte das origens não carregou. O valor e a cobertura usam somente os registros disponíveis da origem indicada.':`${readHasReadySource?'Parte das origens não carregou':'As origens não carregaram'}. Não é possível confirmar se há registros neste período.`):readPending?(hasValue?'Parte das origens ainda está carregando. O valor e a cobertura usam somente os registros disponíveis da origem indicada.':'Há origens ainda carregando. A ausência de valor nesta atualização não confirma falta de registro.'):(hasValue?'Parte das origens está indisponível. O valor e a cobertura usam somente os registros disponíveis da origem indicada.':'As origens necessárias não estão totalmente disponíveis. Não é possível confirmar a cobertura do período.');
  return {domainStates,readyDomains,failedDomains,pendingDomains,readStatus,readError,readPending,readComplete,readHasReadySource,partialRead,coverageUnavailable,readNote};
}
function recordedMuscleGroups(summaries){
  const groups=new Map();
  for(const summary of summaries)for(const item of summary.muscleGroups){
    // Presentation identity only: keep accents, compound labels and anatomical
    // distinctions. The exact exercise labels remain in the session details.
    const key=item.label.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('pt-BR');
    if(!groups.has(key))groups.set(key,{items:[],sessions:new Set(),originalLabels:new Set()});
    const group=groups.get(key);group.items.push(item);group.sessions.add(summary.workoutId);group.originalLabels.add(item.label);
  }
  return [...groups].map(([key,group])=>({key,label:key.charAt(0).toLocaleUpperCase('pt-BR')+key.slice(1),originalLabels:[...group.originalLabels].sort(),sessions:group.sessions.size,
    exercises:sum(group.items,'exercises'),primary:sum(group.items,'primary'),extensions:sum(group.items,'extensions'),total:sum(group.items,'total')}))
    .sort((a,b)=>a.label.localeCompare(b.label,'pt-BR'));
}
export function trainingReport(data,status,calendar){
  const received=dashboardContext(data,status,{bounds:calendar.bounds,today:calendar.today}).training;
  const reviewed=received.history.map(row=>{
    const original=(data.workouts||[]).find(workout=>workout.source_record_id===row.sourceRecordId);
    return {original,date:row.date,summary:trainingSessionSummary(original,data,status)};
  });
  // Session .71 validates whole identities, including source text and child
  // identities reused under another parent. Reduced dashboard projections must
  // not reinstate a session or detail that the stricter summary rejected.
  const accepted=reviewed.filter(item=>item.summary.sessionAvailable);
  const acceptedExercises=accepted.flatMap(item=>item.summary.acceptedExercises),acceptedSets=accepted.flatMap(item=>item.summary.acceptedSets);
  const strictData={...data,workouts:accepted.map(item=>item.original),exercises:acceptedExercises,sets:acceptedSets};
  const base=dashboardContext(strictData,status,{bounds:calendar.bounds,today:calendar.today}).training;
  const previous=dashboardContext(strictData,status,{bounds:calendar.previousBounds,today:calendar.today}).training;
  const sessionSummaries=accepted.map(item=>item.summary).filter(summary=>inside(summary.date,calendar.bounds));
  const rejectedSessions=reviewed.filter(item=>!item.summary.sessionAvailable&&inside(item.date,calendar.bounds));
  const detailPartial=sessionSummaries.some(summary=>summary.partial);
  const latestAmbiguous=received.lastRecordAmbiguous||Boolean(received.lastObservedDate&&(received.lastObservedDate!==base.lastObservedDate||reviewed.some(item=>!item.summary.sessionAvailable&&item.date===received.lastObservedDate)));
  const workoutIds=new Set(accepted.map(item=>item.original.source_record_id)),exerciseIds=new Set(acceptedExercises.map(row=>row.source_record_id)),setIds=new Set(acceptedSets.map(row=>row.source_record_id));
  const progressionData={...data,workouts:(data.workouts||[]).filter(row=>workoutIds.has(row.source_record_id)),exercises:(data.exercises||[]).filter(row=>exerciseIds.has(row.source_record_id)),sets:(data.sets||[]).filter(row=>setIds.has(row.source_record_id))};
  const recordedGroups=recordedMuscleGroups(sessionSummaries);
  const available=['workouts','exercises','sets'].every(key=>status[key]==='ready'&&Array.isArray(data[key]));
  const progression=trainingComparability(available?progressionData:{},{bounds:{start:calendar.previousBounds.start,end:calendar.bounds.closedEnd},today:calendar.today,closedOnly:true});
  // A change must end inside this report. Prior-only evolution is historical
  // context, not a change that happened in the selected week/month.
  const inReport=cohort=>inside(cohort.latest?.date,{start:calendar.bounds.start,end:calendar.bounds.closedEnd});
  progression.comparable=progression.comparable.filter(inReport);
  progression.observed=progression.observed.filter(inReport);
  const unknown=sessionSummaries.map(summary=>summary.unknownMuscleGroup);
  return {...base,previous,sessionSummaries,recordedGroups,
    lastObservedDate:received.lastObservedDate,lastRecordAmbiguous:latestAmbiguous,
    latest:latestAmbiguous?null:base.latest,lastRegistered:latestAmbiguous?null:base.lastRegistered,latestWorkout:latestAmbiguous?null:base.latestWorkout,
    daysSinceLast:latestAmbiguous?null:base.daysSinceLast,gapLabel:latestAmbiguous?null:base.gapLabel,
    recentSessions:base.latestSessions.length?base.latestSessions:latestAmbiguous?[]:base.recentSessions,
    unknownGroup:{exercises:base.detailsAvailable?sum(unknown,'exercises'):null,primary:base.setsAvailable?sum(unknown,'primary'):null,extensions:base.setsAvailable?sum(unknown,'extensions'):null},
    groupRoles:{primary:null,secondary:null,note:'Grupos principais e secundários não foram informados de forma explícita. Os rótulos dos exercícios são preservados; não inferimos participação muscular.'},
    groupNote:'Séries principais e prolongamentos são contagens de séries, não papéis musculares. Grupos são os rótulos registrados nos exercícios; não representam volume fisiológico. Maiúsculas e espaços não criam grupos diferentes; os rótulos originais ficam nos detalhes das sessões.',
    progression:{...progression,available,note:available?'Diferenças somente entre condições registradas comparáveis, até ontem. Não confirmam ganho de força, execução ou identidade física do aparelho.':'Detalhes de treino indisponíveis; nenhuma evolução numérica foi calculada.'},
    sessionComparison:{comparable:false,delta:null,note:'Contagens de sessões registradas em cada período. Não comprovam frequência real ou cobertura completa e não recebem uma diferença de desempenho.'},
    todaySessions:base.rows.filter(row=>row.date===calendar.today),
    todayNote:'Sessões registradas hoje podem aparecer na contagem parcial; hoje fica fora da evolução de cargas.',
    missingGroups:received.partial||detailPartial||rejectedSessions.length?[]:base.missingGroups,
    excludedSessions:rejectedSessions.map(item=>({date:item.date,workoutId:item.summary.workoutId,reasons:item.summary.reasons})),
    partial:received.partial||base.partial||detailPartial||rejectedSessions.length>0,
    status:base.available&&(received.partial||detailPartial||rejectedSessions.length)?'partial':base.status,
    notices:[...received.notices,...base.notices,...(latestAmbiguous?['O registro mais recente tem uma identidade ambígua; um treino anterior não é apresentado como o último.']:[]),...(rejectedSessions.length?['Sessões com identidade conflitante ficaram fora das contagens e dos detalhes.']:[]),...(detailPartial?['Detalhes ambíguos ficaram fora das contagens por grupo e da evolução.']:[])]};
}
function collectionsFor(rows){
  const dates=unique(rows.map(row=>recordedDay(row.collection_date))).filter(Boolean).sort();
  return dates.map(date=>({date,rows:rows.filter(row=>recordedDay(row.collection_date)===date)}));
}
function labsReport(data,status,ui,calendar){
  const selectedBounds=calendar.bounds;
  const result=laboratoryReport(data,status,selectedBounds,ui.reportLabMarker);
  const loaded=status.labs==='ready',rows=loaded?(data.labs||[]).filter(row=>inside(recordedDay(row.collection_date),selectedBounds)):[];
  const todayRows=loaded&&calendar.bounds.includesToday?rows.filter(row=>recordedDay(row.collection_date)===calendar.today):[];
  const collections=collectionsFor(rows),todayCollections=collectionsFor(todayRows);
  return {...result,status:loaded?(rows.length?'ready':'empty'):state(status,'labs'),count:loaded?rows.length:null,collectionCount:loaded?collections.length:null,collections,todayCollections,
    bounds:selectedBounds,note:'Exames seguem suas datas de coleta, sem meta de frequência semanal ou mensal. Não ter coleta no período não significa falta de cuidado. Comparações usam somente a coleta imediatamente anterior compatível, que pode estar fora do período. Coletas de hoje são resultados pontuais, com suas próprias datas; não são médias diárias nem mudanças da semana.'};
}
function protocolReport(data,status,calendar){
  const available=status.treatments==='ready',received=available?(data.treatments||[]).filter(row=>recordedDay(row.event_date)&&recordedDay(row.event_date)<=calendar.today):[],groups=new Map();
  for(const row of received){
    const key=text(row.source_record_id)||fingerprint([recordedDay(row.event_date),row.medication,row.source,row.local_time]);
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);
  }
  const rows=[],ambiguous=[];
  for(const [key,list] of groups){
    const local=list.filter(row=>inside(recordedDay(row.event_date),calendar.bounds));
    if(!local.length)continue;
    if(new Set(list.map(fingerprint)).size>1||list.length>1&&!text(list[0].source_record_id)){ambiguous.push({key,count:local.length});continue;}
    rows.push({...local[0],date:recordedDay(local[0].event_date)});
  }
  rows.sort((a,b)=>a.date.localeCompare(b.date));
  return {available,status:!available?state(status,'treatments'):ambiguous.length?'partial':rows.length?'ready':'empty',rows,count:available?rows.length:null,ambiguousCount:available?ambiguous.reduce((sum,row)=>sum+row.count,0):null,
    note:'Eventos documentados apenas como contexto temporal. Não confirmam uso atual ou adesão, não orientam dose e não explicam causalmente mudanças em alimentação, treino ou exames.'};
}
function summaryFor(calendar,metrics,training,labs){
  const observed=metrics.filter(metric=>metric.count>0),comparable=metrics.filter(metric=>metric.comparison.comparable);
  const items=[calendar.partial?'Período ainda aberto: médias só dos dias encerrados. Os valores de hoje aparecem separados.':'As médias usam apenas dias encerrados com registros válidos.'];
  items.push(training.sessions==null?'Treinos indisponíveis nesta atualização.':!training.sessions?'Sem treino registrado no período.':`${training.sessions} ${training.sessions===1?'sessão registrada':'sessões registradas'} no período; ausência de registro não comprova descanso.`);
  const changed=comparable.filter(metric=>metric.comparison.delta!==0),highlights=(changed.length?changed:comparable).slice(0,2);
  const format=(value,unit)=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:unit==='passos'?0:1}).format(value);
  if(highlights.length)items.push(`${highlights.map(metric=>`${metric.label}: média registrada de ${format(metric.comparison.previous,metric.unit)} para ${format(metric.comparison.current,metric.unit)} ${metric.unit}`).join('; ')} nos dias equivalentes dos dois períodos. São diferenças descritivas, sem classificação de melhora ou piora.`);
  else items.push('Ainda não há base suficiente para comparar as médias diárias: são necessários a mesma origem, dias equivalentes e registros suficientes nos dois períodos.');
  const limited=metrics.filter(metric=>metric.expectedDays>0&&metric.count<metric.expectedDays).sort((a,b)=>a.count/a.expectedDays-b.count/b.expectedDays)[0];
  if(!observed.length)items.push(metrics.some(metric=>!metric.readComplete)?'As origens não estão totalmente disponíveis nesta atualização. Não é possível confirmar a presença de registros ou a cobertura do período.':'Não há valores diários válidos nas origens selecionadas para este período.');
  else if(limited)items.push(limited.coverageUnavailable?`${limited.label}: ${limited.readNote}`:`${limited.label}: ${limited.expectedDays>=7?limited.count+'/'+limited.expectedDays+' dias encerrados com valor':limited.count?limited.count+(limited.count===1?' dia com valor':' dias com valor'):'sem registro'}. A falta de registro limita a leitura e não significa zero.`);
  if(labs.available)items.push(labs.collectionCount?`${labs.collectionCount} ${labs.collectionCount===1?'data de coleta no período':'datas de coleta no período'}. Exames são lidos pela data e pelo contexto de cada laudo.`:'Sem coleta neste período; exames não precisam seguir uma cadência semanal ou mensal.');
  return {headline:calendar.rolling?calendar.name:`Como foi ${calendar.mode==='week'?'sua semana de calendário':'seu mês'}${calendar.partial?' até agora':''}`,items};
}

// Reuse the actual diary sample, including held-out days, for the KPI,
// graph, evidence list, coverage and PDF. The source picker still permits
// inspection of a single uncombined origin without changing the diary.
function weeklyMetric(metric,reading,calendar,status){
  const {value,count,used,previous}=reading;
  const mixed=new Set(used.map(point=>point.cohort)).size>1;
  const matches=metric.sources.filter(source=>used.length&&!mixed&&source.label===used[0].source&&
    used.every(day=>source.points.some(point=>point.date===day.date&&point.eligible&&point.value===day.value)));
  const selected=matches.length===1?matches[0]:null;
  const source=selected?{key:selected.key,label:selected.label,status:selected.status,domain:selected.domain}:
    {key:'diary-'+metric.key,label:'Diário · uma origem por dia',status:'daily'};
  const points=reading.points.map(p=>({
    date:p.date,value:p.value??null,source:source.key,dailySource:p.source,receivedAt:p.updated,
    hasReceivedValue:p.value!=null||Boolean(p.ambiguous),ambiguous:Boolean(p.ambiguous),
    knownPartial:Boolean(p.partial),eligible:used.includes(p),open:false
  }));
  const ambiguousDays=points.filter(p=>p.ambiguous).length,knownPartial=points.some(p=>p.knownPartial);
  const available=count>0||reading.status==='ready';
  const result={...metric,byDiary:true,source,points,value,count,ambiguousDays,knownPartial,available,
    partial:knownPartial||reading.incomplete,availability:!available?reading.status:knownPartial||reading.incomplete||ambiguousDays?'partial':count?'ready':'empty',
    recordedTotal:count?used.reduce((n,p)=>n+p.value,0):null,lastDate:used.at(-1)?.date||null,
    lastObservedDate:reading.latest?.date||null,lastReceivedDate:reading.latest?.date||null,
    otherSourcesWithData:metric.sources.filter(s=>s.key!==source.key&&s.count>0).length,
    coverageLabel:`${count}/7 dias encerrados com valor`};
  const diagnostics=metricReadDiagnostics(result,status);
  const comparable=previous!=null&&diagnostics.readComplete&&!mixed;
  result.comparison={comparable,reason:comparable?'comparable':!diagnostics.readComplete?'partial_sources':mixed?'source_changed':'insufficient_coverage',
    current:value,previous:comparable?previous:null,delta:comparable?value-previous:null,
    currentDays:count,previousDays:comparable?count:null,currentBounds:calendar.bounds,previousBounds:calendar.previousBounds,
    source:source.key,sourceLabel:source.label,unit:metric.unit,rule:healthDashboardComparisonRule};
  result.coverageAudit=dailyCoverageAudit(result,{today:calendar.today,domains:Object.keys(diagnostics.domainStates),status});
  return result;
}

/** Same inputs as healthDashboardModel, with independent calendarReport* UI.
 * Full-period means stay intact. Only .comparison uses equal closed prefixes.
 * Existing origin, duplicate, reviewed-source and 5-day/70% rules are reused.
 * This model never writes to or substitutes the user's dashboard selection. */
export function calendarReport(data={},status={},ui={},today){
  const calendar=calendarReportCalendar(ui,today),fullUI=explicitUI(ui,calendar.bounds);
  const withNutrients=options=>{
    const dashboard=healthDashboardModel(data,status,options,calendar.today),nutrients=nutritionReportMetrics(data,status,options,calendar.today);
    const metrics=[...dashboard.metrics,...nutrients.metrics];
    return {...dashboard,metrics,metricsByKey:Object.fromEntries(metrics.map(metric=>[metric.key,metric])),todayMetrics:[...dashboard.todayMetrics,...nutrients.todayMetrics]};
  };
  const dashboard=withNutrients(fullUI);
  // Pin the full-period origin when calculating the shorter comparison prefix.
  const comparisonUI={...ui,calendarReportSources:Object.fromEntries(dashboard.metrics.map(metric=>[metric.key,metric.source?.key||metric.requestedSource||'__unavailable__']))};
  const comparison=calendar.comparisonDays?withNutrients(explicitUI(comparisonUI,calendar.comparisonBounds,calendar.previousComparisonBounds)):null;
  const weekly=calendar.rolling?diaryReadings(data,status,'7',add(calendar.bounds.end,1)).metrics:null;
  const metrics=keys.map(key=>{
    const reading=weekly?.[key==='activeEnergy'?'active':key],base=dashboard.metricsByKey[key];
    const useDiary=reading&&base.sourceSelectionMode!=='explicit';
    const metric=useDiary?weeklyMetric(base,reading,calendar,status):base;
    const compared=useDiary?metric.comparison:comparison?.metricsByKey[key].comparison||{...metric.comparison,reason:'no_closed_days'};
    return {...metric,...metricReadDiagnostics(metric,status),comparison:{...compared,note:calendar.comparisonNote,fullPeriodMean:metric.value,fullPeriodDays:metric.count,commonPrefixDays:calendar.comparisonDays},
      coverage:metric.expectedDays?metric.count/metric.expectedDays:null,
      lastObservedOutsidePeriod:Boolean(metric.lastObservedDate&&!inside(metric.lastObservedDate,calendar.bounds))};
  });
  const todayMetrics=calendar.bounds.includesToday?keys.map(key=>{const metric=dashboard.todayMetrics.find(metric=>metric.key===key);return {...metric,...metricReadDiagnostics(metric,status)};}):[];
  const training=trainingReport(data,status,calendar),labs=labsReport(data,status,ui,calendar),protocol=protocolReport(data,status,calendar);
  const nutritionPlan=nutritionPlanComparison(data,status,fullUI,calendar.today,weekly);
  const originNote=calendar.rolling?'O diário usa uma origem por dia para energia, proteína, água, sono e calorias ativas. A seleção de uma origem específica mostra apenas os registros dela. As origens nunca são somadas.':
    'A escolha explícita é mantida entre períodos. No modo automático, a origem pode mudar conforme a cobertura da janela. Origens e dispositivos ficam separados.';
  const notes=[calendar.comparisonNote,'Diferenças só aparecem com a mesma medida, origem e unidade, nos mesmos dias relativos dos dois períodos: pelo menos 5 dias e 70% dos dias em cada um. Hoje, registros incompletos e dias com valores conflitantes ficam fora.',
    'Ausência não significa zero. Dias com registros não comprovam diário completo. Duplicatas ambíguas e dias sabidamente parciais ficam fora das médias.',
    originNote,
    'Somente referências alimentares documentadas são exibidas. Data de recebimento não confirma vigência, início de uso ou adesão. Retrospectivas exigem escolha explícita e ficam rotuladas.',
    'Energia ativa não é gasto total. Não calculamos balanço energético a partir dela.',
    'Sono segue a data registrada pela origem. O relatório não transfere registros para a noite anterior ou seguinte.',protocol.note];
  if(calendar.selectionNotice)notes.unshift(calendar.selectionNotice);
  return {schemaVersion:1,calendar,today:calendar.today,bounds:calendar.bounds,previousBounds:calendar.previousBounds,metrics,metricsByKey:Object.fromEntries(metrics.map(metric=>[metric.key,metric])),todayMetrics,
    training,labs,protocol,nutritionPlan,highlights:calendarReportHighlights(metrics,calendar),summary:summaryFor(calendar,metrics,training,labs),notes,comparisonRule:healthDashboardComparisonRule,
    sourceSelectionRule:calendar.rolling?originNote:dashboard.sourceSelectionRule};
}
