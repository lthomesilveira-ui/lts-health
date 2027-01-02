import {latestIPhoneWaterDate,originalMyFitnessPalWater} from './water-source-review.js';
import {readings,localDay} from './week-model.js';
import {validDay} from './history-tools.js';
import {state,esc,fmtDate,norm,countLabel,num} from './core.js';
import {directMyFitnessPal,authenticatedAutoExport,sourceStatusFor,sourceCoverageFor,sourceTransportCoverageFor,uploadBucket} from './source-status.js';
import {historicalMyFitnessPalWaterStatus} from './hydration.js';
import {polarReadings} from './polar-readings.js';
import {renderConnections} from './polar-connection.js';
import {googleHealthNeedsRenewal,renderGoogleHealthConnection} from './google-health-connection.js';
import {renderFleuryPreview,fleuryPreviewModel,isConfirmedFleuryUpload} from './fleury-preview.js';

const empty=text=>`<div class="empty">${esc(text)}</div>`;
const pill=(text,kind='')=>`<span class="pill ${kind}">${esc(text)}</span>`;
const failed=key=>state.domainStatus[key]==='error';
const dateValue=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||'').slice(0,10))?String(value).slice(0,10):null;

function sourceState(){
  return [
    {key:'apple_health',name:'Apple Saúde',status:sourceStatusFor('apple_health'),...sourceCoverageFor('apple_health'),readyDetail:'Há registros do Apple Saúde no seu histórico.',candidateDetail:'Há registros adicionais do Apple Saúde. Eles mantêm sua origem e suas limitações nos detalhes.',missingDetail:'Configure o Health Auto Export abaixo ou envie um arquivo do app Saúde.',action:'Enviar Apple Saúde',scope:'Entram automaticamente em Atividade: energia ativa, minutos de exercício e horas em pé. Passos, frequência cardíaca em repouso, variabilidade da frequência cardíaca, frequência respiratória, peso, volume de água e sono ficam separados até conferência. Fontes diferentes de sono e hidratação continuam separadas. Com o Health Auto Export, alimentação e água registradas entram nos relatórios com sua origem.'},
    {key:'polar_flow',name:'Polar Flow',status:sourceStatusFor('polar_flow'),...sourceCoverageFor('polar_flow'),readyDetail:'Há dados do Polar Flow no histórico.',candidateDetail:'Há registros adicionais do Polar Flow. Eles mantêm sua origem e suas limitações nos detalhes.',missingDetail:'Envie um arquivo do Polar Flow ou permita o compartilhamento pelo Apple Saúde.',action:'Enviar Polar',scope:'O Polar complementa atividade e detalhes de treino. Quando um treino já está registrado por outra fonte, ele não é contado novamente só por aparecer no Polar.'},
    {key:'myfitnesspal',name:'MyFitnessPal',status:sourceStatusFor('myfitnesspal'),...sourceCoverageFor('myfitnesspal'),readyDetail:'Há alimentação do MyFitnessPal no histórico principal.',candidateDetail:'Há totais do MyFitnessPal enviados por outro aplicativo. Eles permanecem separados do histórico alimentar principal.',missingDetail:'Envie um arquivo do MyFitnessPal ou conecte-o ao Apple Saúde.',action:'Enviar MyFitnessPal',scope:'O arquivo direto do MyFitnessPal é a fonte preferida. Importações antigas recebidas pelo Apple Saúde ficam separadas até conferência. O Health Auto Export permite atualizar os totais diários, mantendo a origem e a prioridade dos arquivos originais; alimentos, refeições e horários não são inventados.'},
    {key:'fleury',name:'Fleury',status:sourceStatusFor('fleury'),...sourceCoverageFor('fleury'),readyDetail:'Há resultados do Fleury no histórico.',missingDetail:'Envie CSV, PDF ou imagem do exame.',action:'Enviar Fleury',scope:'O arquivo original é preservado. Um resultado só entra nas comparações quando a leitura é segura; valor, unidade ou referência ambíguos ficam para revisão.'},
    {key:'einstein',name:'Einstein',status:sourceStatusFor('einstein'),...sourceCoverageFor('einstein'),readyDetail:'Há resultados do Einstein no histórico.',missingDetail:'Ainda não há resultado identificado como Einstein. Envie CSV, PDF ou imagem quando quiser incluir essa origem.',action:'Enviar Einstein',scope:'O arquivo original é preservado. Um resultado só entra nas comparações quando a leitura é segura; valor, unidade ou referência ambíguos ficam para revisão.'}
  ];
}

// The age measures observed records, not connectivity. Laboratories do not
// have an assumed testing frequency.
export function sourceFreshness(source,today){
  const date=validDay(source.confirmedDate);
  const lab=['fleury','einstein'].includes(source.key);
  const age=date&&date<=today?(Date.parse(today)-Date.parse(date))/86400000:null;
  if(source.status==='attention')return {light:'late',text:'Revisar arquivo'};
  if(source.status==='processing')return {light:'waiting',text:'Processando'};
  if(source.status==='received')return {light:'waiting',text:'Arquivo recebido'};
  if(source.status==='candidate')return {light:'waiting',text:'Em conferência'};
  if(source.status==='missing')return {light:lab?'neutral':'waiting',text:'Sem registro'};
  if(source.status!=='ready'||age===null)return {light:'unknown',text:'Não verificado'};
  if(lab)return {light:'neutral',text:fmtDate(date)};
  const [recent,limit]=source.key==='polar_flow'?[7,14]:[1,7];
  const light=age<=recent?'recent':age<=limit?'waiting':'late';
  const text=!age?'Hoje':age===1?'Ontem':age<=30?'Há '+age+' dias':fmtDate(date);
  return {light,text,date};
}
function sourceAction(source,fresh){
  const action=(attr,text)=>`<button type="button" class="dsFreshAction" ${attr} aria-label="${esc(text+' · '+source.name)}">${esc(text)}</button>`;
  if(fresh.light==='unknown')return action('data-home-refresh','Atualizar');
  if(['processing','attention','received'].includes(source.status))return action('data-report-section="dsFileHistory"','Ver arquivo');
  if(source.status==='ready'&&['recent','neutral'].includes(fresh.light))return '';
  if(source.key==='apple_health')return action('data-report-section="health-auto-export-title"','Conferir');
  if(source.key==='polar_flow')return action('data-report-section="dsAccounts"','Ver conexão');
  return action('data-source-upload="'+source.key+'"','Enviar');
}
function statusCard(source,today,waterDate){
  const labels={ready:'com dados',candidate:'registros adicionais',processing:'processando',attention:'aguardando leitura',received:'arquivo recebido',unknown:'não foi possível verificar',missing:'ainda não conectado'};
  const detail=source.status==='ready'?source.readyDetail:source.status==='candidate'?(source.candidateDetail||'Há registros adicionais desta origem, mantidos separadamente.'):source.status==='processing'?'O arquivo foi recebido e ainda está sendo processado.':source.status==='attention'?'O arquivo está guardado e ainda não entrou nas análises.':source.status==='received'?'O arquivo foi recebido e ainda não foi incluído nos resumos.':source.status==='unknown'?'Não foi possível verificar essa origem agora.':source.missingDetail;
  const fresh=sourceFreshness(source,today);
  const stale=source.status==='ready'&&['waiting','late'].includes(fresh.light);
  const kind=stale?'warn':source.status==='ready'?'ok':source.status==='attention'||source.status==='unknown'?'warn':'';
  const coverage=[];
  const transport=sourceTransportCoverageFor(source.key);
  if(source.status==='ready'&&source.key==='myfitnesspal'&&transport.bridgeDate){
    if(transport.fileDate)coverage.push(`Histórico por arquivo até: ${fmtDate(transport.fileDate)}`);
    coverage.push(`Totais identificados como MyFitnessPal pelo Saúde do iPhone até: ${fmtDate(transport.bridgeDate)}`);
  }else if(source.status==='ready'&&source.key==='polar_flow'&&transport.providerDate){
    coverage.push(`Sessões recebidas do Polar até: ${fmtDate(transport.providerDate)}`);
  }else if(source.status==='ready'&&source.confirmedDate)coverage.push(`Registros disponíveis até: ${fmtDate(source.confirmedDate)}`);
  if((source.status==='ready'||source.status==='candidate')&&source.preservedDate&&(!source.confirmedDate||source.preservedDate>source.confirmedDate))coverage.push(`${source.confirmedDate?'Registros adicionais guardados até':'Registros guardados até'}: ${fmtDate(source.preservedDate)}`);
  const freshness=coverage.length?`<small class="sourceFreshness">${coverage.map(esc).join('<br>')}</small>`:'';
  const label=stale?'registros desatualizados':labels[source.status]||'não verificado';
  const age=stale?'Desatualizado · há '+((Date.parse(today)-Date.parse(fresh.date))/86400000)+' dias':fresh.text;
  const water=waterDate&&waterDate<today?`<small data-source-water-through="${waterDate}">Água só até ${fmtDate(waterDate)}</small>`:'';
  const action=sourceAction(source,fresh);
  const indicator={recent:'Recente',waiting:'A conferir',late:'Atenção',neutral:'Sem prazo',unknown:'Não verificado'}[fresh.light];
  return `<article class="sourceStatus dsOrigin dsFreshRow" data-freshness="${fresh.light}" data-source-key="${source.key}">
    <details data-disclosure="origin-${esc(source.key)}">
      <summary><i role="img" aria-label="${indicator}"></i><span><b>${esc(source.name)}</b><small data-source-age>${esc(age)}</small>${water}</span></summary>
      <div class="dsDetail">
        ${pill(label,kind)}<p>${esc(detail)}</p>${freshness}
        ${action?'':`<button type="button" data-source-upload="${esc(source.key)}">${esc(source.action)}</button>`}
        <details class="sourceMore"><summary>O que entra dessa fonte</summary><small class="sourceScope">${esc(source.scope)}</small></details>
      </div>
    </details>${action}
  </article>`;
}

// Reuse the same source choice and conflict checks as Hoje. The mere fact
// that a file arrived or a connection was checked does not log any water.
export function waterFreshness(data,status,today){
  const keys=['waterEntries','sourceMetrics','nutrition'];
  if(keys.some(key=>status[key]!=='ready'||!Array.isArray(data[key])))return {kind:'unknown'};
  const valid=date=>date&&validDay(date)===date&&date<=today;
  const water=data.sourceMetrics.filter(row=>valid(row.metric_date)&&row.metric_type?.startsWith('dietary_water_'));
  const nutrition=(data.weekNutrition||data.nutrition).filter(row=>valid(row.nutrition_date)&&Number(row.water_ml)>0);
  const {metrics}=readings({data:{water,waterEntries:data.waterEntries,nutrition},
    status:{water:'ready',waterEntries:'ready',nutrition:'ready'}},'7',today);
  const point=metrics.water.today;
  if(point.ambiguous||point.needsReview)return {kind:'conflict'};
  const latest=metrics.water.latest;
  if(!point.value&&latestIPhoneWaterDate(water)===today)return {kind:'iphone'};
  if(!latest||!(latest.value>0)||latest.value>100000||!valid(latest.date))return {kind:'missing'};
  return {kind:latest.date===today?'recent':'missing',date:latest.date};
}
function waterPriority(today){
  const {kind,date}=waterFreshness(state.data,state.domainStatus,today);
  const [message,action]={
    unknown:['Não foi possível conferir a água.','Atualizar'],
    iphone:['Há água no Saúde do iPhone para conferir.','Ver origem'],
    conflict:['Há registros de água para conferir.','Ver água'],
    recent:['Há água registrada hoje.','Ver hoje'],
    missing:['Sem registro de água hoje.','Registrar água']
  }[kind];
  return `<div class="dsWater" data-water-priority="${kind}">
    <h3>${message}</h3>
    <div><span>${kind==='missing'?(date?'Último registro em '+fmtDate(date):'Sem histórico confirmado'):kind==='conflict'?'Confira o diário de hoje.':kind==='unknown'?'Confira as fontes novamente.':fmtDate(today)}</span>
      <button type="button" class="dsFreshAction" ${kind==='unknown'?'data-home-refresh':kind==='iphone'?'data-report-section="health-auto-export-title"':'data-route="hoje"'}>${action}</button>
    </div>
  </div>`;
}
function sourceSummary(today,dates){
  const sources=sourceState();
  const waterDates={
    apple_health:dates.get('Saúde do iPhone')?.get('Água')?.date,
    myfitnesspal:dates.get('Arquivo MyFitnessPal')?.get('Água')?.date
  };
  const states=sources.map(source=>sourceFreshness(source,today));
  // Exames não têm uma frequência presumida. Falha de leitura ou uma
  // origem diária ausente precisa de atenção, mesmo sem uma data disponível.
  const need=states.filter(s=>['waiting','unknown','late'].includes(s.light)).length;
  const headline=need===1?'1 fonte precisa de atenção.':need?need+' fontes precisam de atenção.':'Últimos registros por fonte';
  return `<section class="dsCoverage" aria-labelledby="dsTitle">
    <h2 id="dsTitle" data-source-verdict="${need}">${headline}</h2>
    ${sources.map(source=>statusCard(source,today,waterDates[source.key])).join('')}
  </section>`;
}
function sourceAbout(sourceMetrics,workoutEvidence,issues){
  return `<details class="dsCriteria" data-reading-about data-disclosure="freshness-rules"><summary>Sobre estes dados</summary>
    <p>Verde indica registro de hoje ou ontem. Amarelo indica poucos dias de atraso, uma fonte sem registro ou um arquivo em conferência. Vermelho indica um intervalo maior ou arquivo para revisar.</p>
    <p>No Polar, usamos sete e quatorze dias porque os treinos podem ser espaçados. Os exames ficam em cinza, sem prazo presumido. A data é a do registro, não a da sincronização.</p>
    <p>Contamos uma vez cada fonte que pede conferência, inclusive fontes diárias sem registro ou com falha de leitura.</p>
    <details class="reviewDetails provenancePanel" data-disclosure="origins"><summary>Detalhes por origem</summary><div class="reviewDetailsBody">${provenanceOverview(sourceMetrics,workoutEvidence)}</div></details>
    <details class="reviewDetails" data-disclosure="quality"><summary>Qualidade e limitações</summary><div class="reviewDetailsBody">${qualitySections(issues)}</div></details>
  </details>`;
}

const areaDefs=[
  ['Bioimpedâncias','body'],['Treinos','workouts'],['Alimentação por dia','nutrition'],['Refeições','meals'],['Atividade','activity'],['Métricas de saúde','metrics'],['Exames','labs'],['Documentos','docs'],['Tratamentos','treatments']
];
function areaCard(label,key){
  if(failed(key))return`<div class="sourceCard"><div><b>${esc(label)}</b><small>não carregou agora</small></div><span>—</span></div>`;
  const count=(state.data[key]||[]).length;
  return`<div class="sourceCard"><div><b>${esc(label)}</b><small>${count?'no histórico carregado':'nenhum registro encontrado'}</small></div><span>${count}</span></div>`;
}

const sourceLabels={apple_health:'Apple Saúde',polar_flow:'Polar Flow',myfitnesspal:'MyFitnessPal',fleury:'Fleury',einstein:'Einstein',lab:'Exame laboratorial',other:'Outra origem'};
const sourceFamilyLabels={apple_activity_summary:'Apple Saúde',apple_watch:'Apple Watch',iphone:'iPhone',polar_flow:'Polar Flow',myfitnesspal:'MyFitnessPal',ringconn:'RingConn',healthkit_candidate:'Apple Saúde',health_auto_export:'Saúde do iPhone',google_health_takeout:'Arquivo Google Health'};
const uploadStatusLabels={uploaded:'recebido',processing:'processando',processed:'processado',imported:'importado',review_required:'aguardando leitura segura',rejected:'não processado',failed:'falha no processamento'};
const issueCategoryLabels={limited_longitudinal_coverage:'Histórico ainda limitado',metadata_only:'Arquivo original ainda não disponível',migration_integrity:'Conferência de histórico',missing_data:'Informação ainda ausente',parsing:'Leitura do arquivo precisa de revisão',source_date_conflict_risk:'Data da fonte precisa de conferência',workout_normalization:'Nome do treino precisa de conferência',workout_parsing:'Detalhe do treino precisa de revisão',missing_event_dose:'Contexto histórico de tratamento'};
const metricTopicLabels={sleep_duration_h:'Sono',steps:'Passos',resting_heart_rate_bpm:'Frequência cardíaca em repouso',hrv_sdnn_ms:'Variabilidade da frequência cardíaca',respiratory_rate_bpm:'Frequência respiratória',oxygen_saturation_pct:'Saturação de oxigênio',weight_kg:'Peso',dietary_energy_kcal:'Alimentação',dietary_protein_g:'Alimentação',dietary_carbs_g:'Alimentação',dietary_fat_g:'Alimentação',dietary_fiber_g:'Alimentação',dietary_water_ml:'Hidratação',dietary_water_source_total_ml:'Hidratação',dietary_water_source_event_ml:'Hidratação'};
const metricCoverageLabels={...metricTopicLabels,active_energy_kcal:'Energia ativa',exercise_minutes:'Minutos de exercício',stand_hours:'Horas em pé',heart_rate_avg_bpm:'Frequência cardíaca média',sleep_in_bed_h:'Tempo na cama',sleep_core_h:'Sono leve',sleep_deep_h:'Sono profundo',sleep_rem_h:'Sono REM',sleep_awake_h:'Tempo acordado',dietary_energy_kcal:'Energia alimentar',dietary_protein_g:'Proteína alimentar',dietary_carbs_g:'Carboidratos alimentares',dietary_fat_g:'Gordura alimentar',dietary_fiber_g:'Fibra alimentar',dietary_water_ml:'Volume de água',dietary_water_source_total_ml:'Água registrada no MyFitnessPal',dietary_water_source_event_ml:'Lançamento de água no Google'};
const resolvedIssueLabels={limited_longitudinal_coverage:'Cobertura do histórico',metadata_only:'Disponibilidade do arquivo original',migration_integrity:'Conferência de histórico',missing_data:'Informações do registro',parsing:'Leitura do arquivo',source_date_conflict_risk:'Datas da fonte',workout_normalization:'Identificação do exercício',workout_parsing:'Detalhes do treino'};
const sensitiveQualityPattern=/(^|_)(doses?|dosages?|dosage(?:m|ns)|frequenc(?:y|ies|ia|ias)|injections?|injec(?:ao|oes)|applications?|aplicac(?:ao|oes)|medications?|medicac(?:ao|oes)|medicamentos?|treatments?|tratamentos?)(_|$)/i;
const internalTextPattern=/(RAW_|STACK_TRACE|INTERNAL_|SENSITIVE_|backend_|source_payload|storage_path|secret|private_field)/i;
// Quality metadata is not a clinical result. Keep its original technical text
// available only on request; never rewrite the underlying record.
const technicalQualityPattern=/\b(can[oô]nic[ao]s?|candidat[ao]s?|retid[ao]s?|payloads?|source_record_id|canonical_status|RPC|SQLSTATE|PostgREST|canonical|candidate|held|quarantined|parser|backlog|backend|schemas?|endpoint|checkpoint|offline|bytes?|metadados|null|UI|migra[cç][aã]o|proveni[eê]ncia|quarentena|normalizad[ao]s?|infer[eê]ncia)\b|\bPR\s*#?\s*\d+\b|texto bruto|dados (?:n[aã]o conferidos|recebidos)|column .*does not exist|relation .*does not exist|\b[a-z]+(?:_[a-z]+){1,}\b/i;
// Legacy operational notes may be English prose or CamelCase model names,
// without the backend tokens above. Keep those originals opt-in as well.
const legacyQualityPattern=/\b(?:the|these|those|were|was|missing|completed|structured|filenames|records|source|coverage|reported|preserved|available|unavailable|future date|HealthDocument|Base44)\b/i;
const qualityModelNamePattern=/\b[A-Z][a-z]+(?:[A-Z][a-z]+)+\b/;
const diagnosticQualityText=text=>technicalQualityPattern.test(text)||legacyQualityPattern.test(text)||qualityModelNamePattern.test(text.replace(/\b(?:MyFitnessPal|RingConn)\b/g,''));
function sourceLabel(value){return sourceLabels[value]||'Outra origem';}
function sourceFamilyLabel(value){return sourceFamilyLabels[value]||'Outra origem';}
function uploadStatus(upload,preview){return isConfirmedFleuryUpload(upload,preview)?'laudo conferido':uploadStatusLabels[upload?.status]||'situação não informada';}
function sensitiveQuality(issue){return [issue?.category,issue?.issue_code,issue?.entity_name,issue?.entity_type,issue?.description,issue?.resolution_notes].some(value=>sensitiveQualityPattern.test(norm(String(value||'').replace(/([a-z0-9])([A-Z])/g,'$1_$2')).replace(/[^a-z0-9]+/g,'_')));}
function issueTitle(issue,mode){return sensitiveQuality(issue)?'Contexto histórico de tratamento':(mode==='resolved'?resolvedIssueLabels[issue?.category]:issueCategoryLabels[issue?.category])||'Revisão de qualidade';}
function qualityFallback(issue,mode){
  if(sensitiveQuality(issue))return'O registro histórico permanece guardado.';
  if(mode==='resolved')return'Esta observação foi resolvida. O registro histórico permanece preservado.';
  const details={limited_longitudinal_coverage:'O histórico tem registros em poucas datas, o que limita comparações ao longo do tempo.',metadata_only:'O histórico contém a referência ao documento. O arquivo original ainda não está disponível por essa referência.',migration_integrity:'O histórico foi preservado com uma observação sobre sua conferência.',missing_data:'O registro histórico foi preservado. Parte das informações não está disponível na fonte.',parsing:'A leitura tem uma limitação registrada. Os registros existentes foram preservados.',source_date_conflict_risk:'Há uma diferença entre datas informadas pela fonte; a comparação deve considerar essa limitação.',workout_normalization:'O nome original do exercício foi preservado. A comparação depende de uma identificação compatível.',workout_parsing:'O treino foi preservado. Alguns detalhes não puderam ser lidos com segurança.'};
  return mode==='known'?(details[issue?.category]||'Esta observação foi mantida como limitação conhecida do histórico.'):'Este registro tem uma observação em análise.';
}
function safeIssueText(value,fallback){const text=String(value||'').trim();return text&&!internalTextPattern.test(text)?text:fallback;}
function safeQualityDescription(issue,fallback){const text=sensitiveQuality(issue)?fallback:safeIssueText(issue?.description,fallback);return diagnosticQualityText(text)?fallback:text;}
function previewStatus(status){return({inspected:'processado',ready_for_parser:'arquivo reconhecido',needs_specialized_parser:'aguardando leitura segura',review_required:'aguardando leitura segura',failed:'falha no processamento'})[status]||'situação não detalhada';}
function previewFor(upload,previews){const matches=previews.filter(p=>String(p.upload_id)===String(upload.id));return matches.length===1?matches[0]:null;}
function previewNotice(preview){
  const lab=fleuryPreviewModel(preview);
  if(lab)return lab.complete?'Leitura do laudo conferida com os exames já presentes no histórico.':lab.rows.length?'Prévia disponível abaixo. Os exames do histórico foram preservados.':'Original guardado; este formato ainda precisa de leitura especializada.';
  if(preview?.status==='failed')return'O processamento não foi concluído. O arquivo original continua guardado.';
  if(['review_required','needs_specialized_parser','ready_for_parser'].includes(preview?.status))return'O arquivo está guardado e ainda não entrou nas análises. Você não precisa revisar linha por linha.';
  if(Array.isArray(preview?.warnings)&&preview.warnings.length)return'O arquivo foi preservado com observações para uma leitura posterior.';
  return'';
}
function previewDetail(preview){
  if(!preview)return'<span class="processingMuted">Sem detalhe adicional do processamento.</span>';
  const facts=[preview.detected_format?`Formato: ${String(preview.detected_format).toUpperCase()}`:null,preview.row_count!=null?countLabel(preview.row_count,'registro','registros'):null,preview.date_min||preview.date_max?`${fmtDate(preview.date_min)} → ${fmtDate(preview.date_max)}`:null].filter(Boolean),notice=previewNotice(preview);
  return `<div class="processingDetail"><div>${pill(fleuryPreviewModel(preview)?.rows.length?'prévia do laudo disponível':previewStatus(preview.status),preview.status==='failed'?'warn':preview.status==='inspected'?'ok':'')} ${facts.length?`<span>${esc(facts.join(' · '))}</span>`:''}</div>${notice?`<small>${esc(notice)}</small>`:''}${renderFleuryPreview(preview,fmtDate,failed('labs')?[]:state.data.labs||[])}</div>`;
}
function displayFilename(value){try{return decodeURIComponent(String(value||'Arquivo'));}catch{return String(value||'Arquivo');}}
function uploadRows(uploads,previews){return uploads.slice(0,40).map(u=>{const preview=failed('previews')?null:previewFor(u,previews);return `<div class="uploadAuditRow"><time>${fmtDate(u.created_at)}</time><div><b>${esc(displayFilename(u.original_filename))}</b><small>${esc(sourceLabel(u.source_type))} · ${esc(uploadStatus(u,preview))}</small>${previewDetail(preview)}</div></div>`;}).join('')||empty('Nenhum arquivo corresponde aos filtros.');}

function filteredUploads(uploads){const status=state.ui.dataUploadStatus||'all',source=state.ui.dataUploadSource||'all';return uploads.filter(upload=>(status==='all'||uploadBucket(upload,failed('previews')?null:previewFor(upload,state.data.previews||[]))===status)&&(source==='all'||String(upload.source_type||'other')===source));}
function uploadFilters(uploads){const sources=[...new Set(uploads.map(u=>String(u.source_type||'other')).filter(Boolean))].sort((a,b)=>sourceLabel(a).localeCompare(sourceLabel(b),'pt-BR'));return `<div class="controls"><label>Situação<select id="dataUploadStatus"><option value="all">Todos</option><option value="attention">Precisa de atenção</option><option value="in_progress">Em andamento</option><option value="done">Concluídos</option></select></label><label>Origem<select id="dataUploadSource"><option value="all">Todas</option>${sources.map(source=>`<option value="${esc(source)}">${esc(sourceLabel(source))}</option>`).join('')}</select></label></div>`;}

function processingCounts(uploads,previews){
  const counts={waiting:0,done:0,safeReview:0,failed:0};
  for(const upload of uploads){
    const status=String(upload.status||'').toLowerCase();
    if(!failed('previews')&&isConfirmedFleuryUpload(upload,previewFor(upload,previews)))counts.done++;
    else if(status==='uploaded'||status==='processing')counts.waiting++;
    else if(status==='processed'||status==='imported')counts.done++;
    else if(status==='review_required')counts.safeReview++;
    else if(status==='rejected'||status==='failed')counts.failed++;
  }
  return counts;
}
function actionableIssues(issues){return issues.filter(issue=>['open','in_progress'].includes(String(issue.status||'').toLowerCase()));}
function actionableUploads(uploads){return uploads.filter(upload=>['rejected','failed'].includes(String(upload.status||'').toLowerCase()));}
function reviewRows(rows){return (rows||[]).filter(row=>['candidate','held'].includes(String(row.canonical_status||'').toLowerCase()));}

function reviewTopics(rows){
  const groups=new Map();
  for(const row of reviewRows(rows)){
    const topic=metricTopicLabels[row.metric_type]||'Outras métricas';
    if(!groups.has(topic))groups.set(topic,{count:0,sources:new Set(),latest:null});
    const group=groups.get(topic);group.count++;group.sources.add(sourceFamilyLabel(row.source_family));
    const date=dateValue(row.metric_date);if(date&&(!group.latest||date>group.latest))group.latest=date;
  }
  return [...groups.entries()].sort((a,b)=>b[1].count-a[1].count||a[0].localeCompare(b[0],'pt-BR'));
}
function reviewTopicCards(rows){
  if(failed('sourceMetrics'))return'<div class="errorState"><b>Não foi possível carregar os registros adicionais agora.</b><span>O histórico já disponível continua guardado.</span></div>';
  const groups=reviewTopics(rows);
  if(!groups.length)return empty('Nenhum registro adicional para mostrar agora.');
  return `<div class="reviewTopicGrid">${groups.map(([topic,group])=>`<div class="reviewTopic"><div><b>${esc(topic)}</b><small>${esc([...group.sources].join(' + '))}${group.latest?` · até ${esc(fmtDate(group.latest))}`:''}</small></div><strong>${group.count}</strong></div>`).join('')}</div>`;
}

function complementaryCoverageGroups(rows){
  const groups=new Map();
  for(const row of reviewRows(rows)){
    const family=String(row.source_family||'unknown'),metric=String(row.metric_type||'unknown'),unit=String(row.unit||'').trim()||'unidade não informada',key=`${family}\u0000${metric}\u0000${unit}`;
    if(!groups.has(key))groups.set(key,{family,metric,unit,count:0,first:null,last:null});
    const group=groups.get(key),date=dateValue(row.metric_date);group.count++;
    if(date&&(!group.first||date<group.first))group.first=date;
    if(date&&(!group.last||date>group.last))group.last=date;
  }
  return [...groups.values()].sort((a,b)=>sourceFamilyLabel(a.family).localeCompare(sourceFamilyLabel(b.family),'pt-BR')||(metricCoverageLabels[a.metric]||a.metric).localeCompare(metricCoverageLabels[b.metric]||b.metric,'pt-BR')||a.unit.localeCompare(b.unit,'pt-BR'));
}
function complementaryCoverage(rows){
  const groups=complementaryCoverageGroups(rows);
  if(!groups.length)return '<div class="complementaryCoverage" data-complementary-coverage><div class="coverageHead"><div><h3>Períodos dos registros adicionais</h3><p>Nenhum registro adicional para mostrar agora.</p></div></div></div>';
  return `<div class="complementaryCoverage" data-complementary-coverage><div class="coverageHead"><div><h3>Períodos dos registros adicionais</h3><p>Veja as datas disponíveis em cada origem. Estes registros ficam separados e não entram juntos em médias ou tendências.</p></div>${pill(countLabel(groups.length,'série','séries'))}</div><div class="coverageList">${groups.map(group=>`<div class="coverageRow"><div class="coverageIdentity"><b>${esc(sourceFamilyLabel(group.family))}</b><small>${esc(metricCoverageLabels[group.metric]||'Outra métrica')}</small></div><div class="coveragePeriod"><span>Período</span><b>${group.first&&group.last?`${esc(fmtDate(group.first))} → ${esc(fmtDate(group.last))}`:'data não informada'}</b></div><div class="coverageUnit"><span>Unidade</span><b>${esc(group.unit)}</b></div><div class="coverageCount"><strong>${group.count}</strong><span>${group.count===1?'registro':'registros'}</span></div></div>`).join('')}</div><p class="footerNote">As contagens mostram quantos registros existem em cada origem, sem avaliar os resultados de saúde.</p></div>`;
}

function reviewInbox(uploads,previews,issues,sourceMetrics){
  const uploadCounts=processingCounts(uploads,previews),internalActions=failed('quality')?[]:actionableIssues(issues),uploadActions=failed('uploads')?[]:actionableUploads(uploads),manualCount=uploadActions.length,internalCount=internalActions.length,userActionKnown=!failed('uploads');
  const heldRows=failed('sourceMetrics')?null:reviewRows(sourceMetrics),safeCount=(heldRows?.length||0)+uploadCounts.safeReview;
  const headline=!userActionKnown?'Não foi possível verificar seus arquivos agora':manualCount?`${manualCount} ${manualCount===1?'arquivo precisa':'arquivos precisam'} de atenção`:'Nenhum arquivo precisa ser reenviado';
  const explanation=!userActionKnown?'Os arquivos continuam guardados. Atualize para verificar se algum envio precisa de atenção.':manualCount?'Os arquivos abaixo não puderam ser lidos. Você pode enviá-los novamente para tentar outra leitura.':internalCount?`Há ${internalCount} ${internalCount===1?'observação':'observações'} em análise. Os registros com limitações ficam guardados separadamente, sem alterar seus resumos.`:safeCount?`Há ${safeCount} ${safeCount===1?'registro adicional':'registros adicionais'} fora dos resumos. Eles não entram em médias nem são somados entre fontes.`:'Seus arquivos e registros disponíveis aparecem abaixo.';
  const manualRows=uploadActions.map(upload=>`<div class="reviewActionRow"><div><b>${esc(upload.original_filename||'Arquivo')}</b><small>${esc(sourceLabel(upload.source_type))} · envie novamente se quiser tentar outra leitura.</small></div>${pill('sua atenção','warn')}</div>`);
  const internalRows=internalActions.slice(0,8).map(issue=>`<div class="reviewActionRow"><div><b>${esc(issueTitle(issue))}</b><small>${esc(safeQualityDescription(issue,'Esta observação está em análise. Você não precisa revisar o registro.'))}</small></div>${pill('em análise')}</div>`);
  const userActionBlock=!userActionKnown?'<div class="errorState"><b>Não foi possível verificar seus envios agora.</b><span>Os arquivos já recebidos continuam guardados; atualize para tentar novamente.</span></div>':manualRows.length?`<div class="reviewActionList" data-user-actions><h3>Arquivos para tentar novamente</h3>${manualRows.join('')}</div>`:'';
  const internalBlock=internalRows.length?`<div class="reviewActionList" data-internal-quality><h3>Observações em análise</h3>${internalRows.join('')}</div>`:'';
  return `<section class="card reviewInbox" data-review-inbox>
    <div class="reviewInboxHero"><div><span class="reviewEyebrow">Seus arquivos</span><h2>${esc(headline)}</h2><p>${esc(explanation)}</p></div>${pill(!userActionKnown?'indisponível agora':manualCount?'atenção':'sem reenvio pendente',!userActionKnown||manualCount?'warn':'ok')}</div>
    ${userActionBlock}
    <details class="sourceMore" data-disclosure="data-record-status"><summary>Ver situação dos registros</summary>
    <div class="reviewInboxStats">
      <div class="reviewStat ${userActionKnown&&manualCount?'attention':''}"><span>Reenvio de arquivos</span><strong>${userActionKnown?manualCount:'—'}</strong><small>${!userActionKnown?'não foi possível verificar':manualCount?'arquivos que pedem reenvio':'nenhum reenvio pendente'}</small></div>
      <div class="reviewStat"><span>Em análise</span><strong>${failed('quality')?'—':internalCount}</strong><small>observações sobre os registros</small></div>
      <div class="reviewStat"><span>Registros adicionais</span><strong>${failed('sourceMetrics')||failed('uploads')?'—':safeCount}</strong><small>guardados fora dos resumos</small></div>
      <div class="reviewStat"><span>Em processamento</span><strong>${failed('uploads')?'—':uploadCounts.waiting}</strong><small>arquivos sendo lidos</small></div>
    </div>
    ${internalBlock}
    <div class="reviewQueue"><div class="reviewQueueHead"><div><h3>Registros adicionais por assunto</h3><p>Estes registros continuam separados e não entram juntos nos resumos.</p></div>${heldRows?pill(countLabel(heldRows.length,'registro','registros')):''}</div>${reviewTopicCards(sourceMetrics)}</div>
    </details>
  </section>`;
}

function provenanceOverview(metricRows,workoutEvidenceRows){
  const metricsFailed=failed('sourceMetrics'),evidenceFailed=failed('workoutEvidence');
  if(metricsFailed&&evidenceFailed)return'<div class="errorState"><b>Não foi possível carregar as origens agora.</b><span>O histórico continua guardado. Atualize para tentar novamente.</span></div>';
  const groups=new Map();
  const add=(family,status,date,kind)=>{
    family=String(family||'unknown');
    if(!groups.has(family))groups.set(family,{total:0,confirmed:0,review:0,preserved:0,latest:null,kinds:new Set()});
    const group=groups.get(family);group.total++;group.kinds.add(kind);
    status=String(status||'').toLowerCase();
    if(status==='canonical'||status==='confirmed')group.confirmed++;else if(['candidate','held'].includes(status))group.review++;else group.preserved++;
    date=dateValue(date);if(date&&(!group.latest||date>group.latest))group.latest=date;
  };
  if(!metricsFailed)for(const row of metricRows||[])add(row.source_family,row.canonical_status,row.metric_date,'métricas');
  if(!evidenceFailed)for(const row of workoutEvidenceRows||[])add(row.source_family,row.evidence_status,row.workout_date,'registros do treino');
  const cards=[...groups.entries()].sort((a,b)=>b[1].total-a[1].total||sourceFamilyLabel(a[0]).localeCompare(sourceFamilyLabel(b[0]),'pt-BR')).map(([family,group])=>`<div class="sourceCard provenanceCard"><div><b>${esc(sourceFamilyLabel(family))}</b><small>${group.latest?`dados até ${esc(fmtDate(group.latest))} · `:''}${group.confirmed} com leitura confirmada · ${group.review} registros adicionais${group.preserved?` · ${countLabel(group.preserved,'guardado','guardados')} fora dos resumos`:''} · ${esc([...group.kinds].join(' + '))}</small></div><span>${group.total}</span></div>`).join('');
  const partial=metricsFailed?'<p class="footerNote">As origens das medidas não carregaram agora; os registros adicionais de treino continuam disponíveis.</p>':evidenceFailed?'<p class="footerNote">Os registros adicionais de treino não carregaram agora; as origens das medidas continuam disponíveis.</p>':'';
  const coverage=metricsFailed?'':complementaryCoverage(metricRows);
  return `${partial}<div class="sourceGrid provenanceGrid">${cards||'<div class="sourceCard"><div><b>Sem registros separados por origem</b><small>Nenhum registro desse tipo foi carregado.</small></div><span>0</span></div>'}</div>${coverage}<p class="footerNote">Os registros adicionais ficam separados dos resumos. Uma origem não é somada a outra automaticamente.</p>`;
}

function qualityRow(issue,mode){
  const sensitive=sensitiveQuality(issue),fallback=qualityFallback(issue,mode);
  const detail=safeQualityDescription(issue,fallback),resolution=sensitive?'':safeIssueText(issue?.resolution_notes,'');
  return `<div class="qualityRow"><div><b>${esc(issueTitle(issue,mode))}</b><small>${esc(detail)}</small>${resolution&&!diagnosticQualityText(resolution)?`<em>${esc(resolution)}</em>`:''}</div>${pill(mode==='resolved'?'resolvido':mode==='known'?'limitação conhecida':'em análise',mode==='resolved'?'ok':'')}</div>`;
}
function qualitySections(issues){
  if(failed('quality'))return '<div class="errorState"><b>Não foi possível verificar a qualidade dos dados agora.</b><span>Os registros continuam preservados; atualize para tentar novamente.</span></div>';
  const action=actionableIssues(issues),known=issues.filter(issue=>['accepted','known','ignored'].includes(String(issue.status||'').toLowerCase())),resolved=issues.filter(issue=>String(issue.status||'').toLowerCase()==='resolved');
  return `<div class="sourceGrid"><div class="sourceCard"><div><b>Em análise</b><small>nenhuma ação sua é necessária</small></div><span>${action.length}</span></div><div class="sourceCard"><div><b>Limitações conhecidas</b><small>preservadas no histórico</small></div><span>${known.length}</span></div><div class="sourceCard"><div><b>Resolvidos</b><small>já tratados</small></div><span>${resolved.length}</span></div></div><div class="qualityColumns sectionGap"><div><h3>Em análise</h3>${action.map(issue=>qualityRow(issue,'action')).join('')||empty('Nenhuma observação em análise.')}</div><div><h3>Limitações conhecidas</h3>${known.map(issue=>qualityRow(issue,'known')).join('')||empty('Nenhuma limitação registrada.')}</div><div><h3>Resolvidos</h3>${resolved.map(issue=>qualityRow(issue,'resolved')).join('')||empty('Nenhum item resolvido registrado.')}</div></div>`;
}

function waterSourceBridge(){
  const status=historicalMyFitnessPalWaterStatus(state.data,state.domainStatus);
  const dates=status==='imported'?(state.data.sourceMetrics||[]).filter(row=>norm(row?.source_family)==='myfitnesspal'&&row?.metric_type==='dietary_water_ml'&&norm(row?.canonical_status)==='canonical'&&norm(row?.unit)==='ml'&&norm(row?.confidence)==='account_authenticated_export').map(row=>dateValue(row.metric_date)).filter(Boolean).sort():[];
  const detail=status==='unknown'?'Não foi possível verificar o histórico adicional de água agora. Atualize a tela para tentar novamente.':status==='imported'?`Há um histórico adicional de água do MyFitnessPal${dates.length?' de '+fmtDate(dates[0])+' a '+fmtDate(dates.at(-1)):''}. Ele permanece separado dos registros de outras origens.`:'Ainda não há histórico adicional de água importado diretamente do MyFitnessPal. Os registros enviados pelo Saúde continuam na sua própria origem.';
  return `<section class="card sectionGap waterSourceBridge" ${status==='pending'?'data-water-import-pending':''}><details><summary>Histórico adicional</summary><div><span>Água · MyFitnessPal</span><p>${esc(detail)}</p><p>Esta opção é para acrescentar datas antigas. Não é necessário repetir a importação para consultar os registros já disponíveis, e ela não ativa a sincronização da conta.</p></div>${status==='unknown'?'':'<button type="button" data-entry="water-import">Ver opção de importação</button>'}</details></section>`;
}

function sourceMetricDates(rows,today){
  const dates=new Map();
  function observe(source,label,date,additional=false){
    if(!date||date>today)return;
    if(!dates.has(source))dates.set(source,new Map());
    const metrics=dates.get(source);
    const prior=metrics.get(label);
    if(!prior||date>prior.date||(date===prior.date&&!additional))metrics.set(label,{date,additional});
  }
  const iphone='Saúde do iPhone';
  const received=state.domainStatus.sourceMetrics==='ready'?rows:[];
  for(const row of received){
    const day=validDay(row.metric_date);
    if(!day||num(row.value)==null)continue;
    if(originalMyFitnessPalWater(row))observe('Arquivo MyFitnessPal','Água',day);
    if(!authenticatedAutoExport(row)||!['canonical','candidate','held'].includes(row.canonical_status)||row.metric_type==='dietary_water_ml')continue;
    const label=metricCoverageLabels[row.metric_type];
    if(label)observe(iphone,label,day,row.canonical_status!=='canonical');
  }
  observe(iphone,'Água',latestIPhoneWaterDate(received));
  if(state.domainStatus.nutrition==='ready'){
    const fields={protein_g:'Proteína',carbs_g:'Carboidratos',fat_g:'Gorduras',fiber_g:'Fibra',calories_kcal:'Energia',water_ml:'Água'};
    for(const row of state.data.nutrition||[]){
      if(!directMyFitnessPal(row))continue;
      for(const [key,label] of Object.entries(fields)){
        const value=num(row[key]);
        if(value!=null&&(key==='water_ml'?value>0:value>=0))observe('Arquivo MyFitnessPal',label,validDay(row.nutrition_date));
      }
    }
  }
  if(state.domainStatus.polarSessions==='ready'){
    for(const row of state.data.polarSessions||[]){
      const date=validDay(row.workout_date);
      observe('Polar Flow','Treino',date);
      for(const [key,label] of [['duration_minutes','Duração do treino'],['heart_rate_avg','Frequência cardíaca média'],['heart_rate_max','Frequência cardíaca máxima'],['recorded_calories','Energia do treino']]){
        if(num(row[key])>0)observe('Polar Flow',label,date);
      }
    }
  }
  return dates;
}
function latestMetricDates(dates){
  if(!dates.size)return '';
  return `<details class="card sectionGap dsMetrics" data-metric-dates data-disclosure="indicator-dates"><summary>Último registro por indicador</summary><p>Data da medição ou do diário em cada origem.</p>${[...dates].map(([source,metrics])=>`<h3>${esc(source)}</h3><dl class="sourceMetricDates">${[...metrics].sort(([a],[b])=>a.localeCompare(b,'pt-BR')).map(([label,{date,additional}])=>`<div><dt>${esc(label)}${additional?'<small>Registro adicional</small>':''}</dt><dd><time datetime="${esc(date)}">${fmtDate(date)}</time></dd></div>`).join('')}</dl>`).join('')}</details>`;
}
export function renderDataHub(){
  const today=localDay(),showRenewal=googleHealthNeedsRenewal();
  const dates=sourceMetricDates(state.data.sourceMetrics||[],today);
  const build=typeof document!=='undefined'&&document.querySelector?.('meta[name="lts-build"]')?.content;
  const version=build&&/^health-integrated-\d{8}(\.\d+)$/.exec(build)?.[1];
  const feedback=state.ui.uploadFeedback,busy=feedback?.busy===true,disabled=busy?' disabled':'';
  const uploads=failed('uploads')?[]:[...(state.data.uploads||[])].sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))),previews=failed('previews')?[]:(state.data.previews||[]),issues=failed('quality')?[]:(state.data.quality||[]),sourceMetrics=state.data.sourceMetrics||[],workoutEvidence=state.data.workoutEvidence||[],filtered=filteredUploads(uploads);
  return `<header class="dsHeading"><div><h1>Dados &amp; fontes</h1>
    <small data-source-as-of>Hoje · <time datetime="${today}">${fmtDate(today)}</time></small></div>
    ${version?`<span data-app-version>Versão 2${esc(version)}</span>`:''}
  </header>
  ${polarReadings(state.data,state.domainStatus,state.polarConnection)}
  ${showRenewal?renderGoogleHealthConnection():''}
  <div class="dsOverview">
    ${sourceSummary(today,dates)}
    <div class="dsTasks">
      <div class="dsShortcuts">
        <button type="button" class="allHistoryAction" data-route="timeline" data-all-records aria-label="Ver todos os registros na Timeline">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v5h5M4 8a9 9 0 1 1-.6 7M12 7v5l3 2"/></svg>Ver todos os registros
        </button>
      </div>
    </div>
  </div>
  <div class="sourceArchive">
  <details class="readingDepth" data-disclosure="accounts"><summary>Gerenciar conexões</summary>
  <div id="dsAccounts">
    ${renderConnections()}
    ${showRenewal?'':renderGoogleHealthConnection()}
  </div>

  </details>
  <details class="readingDepth" data-disclosure="files"${busy||feedback?.focusResult?' open':''}><summary>Adicionar arquivo ou criar backup</summary>
    <section class="grid cols2 sectionGap dataActions">
      <div class="card uploadCard"><div class="cardHead"><div><b>Adicionar arquivo</b><small>O original fica em uma área privada. O que puder ser lido com segurança entra no histórico; o restante fica guardado sem inventar informação.</small></div></div><form id="uploadForm" class="uploadForm" aria-busy="${busy}"><label>Origem<select id="uploadType"${disabled}>${Object.entries(sourceLabels).filter(([key])=>key!=='lab').map(([key,label])=>`<option value="${key}"${(state.ui.uploadSource||feedback?.source)===key?' selected':''}>${label}</option>`).join('')}</select></label><label>Arquivo<input id="uploadFile" type="file" required${disabled}></label><button type="submit"${disabled}>${busy?'Enviando…':'Enviar arquivo'}</button><div class="uploadFeedback">${feedback?.filename?`<span class="uploadFeedbackFile">${esc(feedback.filename)}</span>`:''}<p id="uploadMsg" class="footerNote" role="status" aria-live="polite" aria-atomic="true" tabindex="-1">${esc(feedback?.message||'')}</p></div></form></div>
      <div class="card"><div class="cardHead"><div><b>Backup dos dados</b><small>Baixe uma cópia dos registros disponíveis na sua conta. O backup não inclui os arquivos originais nem as informações de acesso.</small></div></div><button type="button" id="backupExportBtn">Criar backup</button><p id="backupExportMsg" class="footerNote" aria-live="polite"></p><p class="footerNote">Se alguma área não carregar, o backup não será criado.</p></div>
    </section>

  </details>
  <details class="readingDepth" data-disclosure="history-files"><summary>Arquivos e inventário</summary>
    <div class="dsFiles">${reviewInbox(uploads,previews,issues,sourceMetrics)}</div>
    <section class="card sectionGap" id="dataHistoryInventory">
      <button type="button" id="inventoryToggle" aria-controls="inventoryRows" aria-expanded="${state.ui.inventoryVisible===true}">O que já está no seu histórico</button>
      <div class="sourceGrid" id="inventoryRows"${state.ui.inventoryVisible===true?'':' hidden'}>${areaDefs.map(([label,key])=>areaCard(label,key)).join('')}</div>
    </section>

    <section class="card sectionGap" id="dsFileHistory"><div class="cardHead"><div><b>Histórico de arquivos</b><small>Veja o que foi recebido e filtre por situação ou origem.</small></div></div>${failed('uploads')?'<div class="errorState"><b>Não foi possível verificar os arquivos agora.</b><span>Atualize para tentar novamente.</span></div>':`${uploadFilters(uploads)}<div class="uploadAuditList">${uploadRows(filtered,previews)}</div>`}</section>

  </details>
  <details class="readingDepth" data-disclosure="source-history"><summary>Histórico das fontes</summary>
    ${latestMetricDates(dates)}
    ${waterPriority(today)}
    ${waterSourceBridge()}
  </details>
  ${sourceAbout(sourceMetrics,workoutEvidence,issues)}
  </div>`;
}
