import {bioNote,nextMeasurement} from './body-guidance.js';
import {selectedCalendar} from './home-period-model.js';
import {state,esc,fmtDate,fmtNum,num,norm,countLabel} from './core.js';
import {validDay,rowKey,pageOf,pager,years,yearFilter,seriesWindow,periodControl,pointChart,emptyCard,errorCard,failed,valueText,differenceText} from './history-tools.js';
import {localHealthDay,bodySourceLabel,bodyMetricSeries,bodyEvidenceCohort,contextChart} from './health-context.js';
import {renderBodyOriginals} from './body-original-link.js';
import {progressPhotosControl} from './progress-photos.js';

export const compositionMetrics={
  body_fat_pct:{label:'Gordura corporal',short:'Gordura',unit:'%',deltaUnit:'p.p.'},
  skeletal_muscle_mass_kg:{label:'Massa muscular',short:'Músculo',unit:'kg'},
  weight_kg:{label:'Peso',short:'Peso',unit:'kg'},
  fat_mass_kg:{label:'Massa de gordura',short:'Gordura kg',unit:'kg'}
};
const identity=bodyEvidenceCohort;
const unknown=new Set(['unknown','unknown model','unknown source','not informed','not provided','not available','not recorded','unspecified','não especificado','nao especificado','não informado','não informada','não disponível','origem não informada','modelo não informado','desconhecido','desconhecida','n/a','na','null','none','—','-'].map(norm));
const known=v=>typeof v==='string'&&Boolean(norm(v)&&!unknown.has(norm(v))&&!/^(unknown(?: |$)|nao (?:informad|identificad|registrad)|sem informacao|unreported$|not documented$)/.test(norm(v)));
const documentedSeries=rows=>rows.length>1&&rows.every(r=>known(r.device_name)&&known(r.source)&&norm(r.device_name)===norm(rows[0].device_name)&&norm(r.source)===norm(rows[0].source));
const sourceDisplay=row=>{
  const raw=String(row?.source_name||row?.source||row?.source_family||'').trim();
  return bodySourceLabel(row);
};
export function compositionModel(){
  const all=(state.data.body||[]).map((r,i)=>({...r,__key:rowKey(r,i)})).sort((a,b)=>String(a.measured_at||'').localeCompare(String(b.measured_at||'')));
  const counts=new Map();for(const row of all){const d=validDay(row.measured_at);if(d)counts.set(d,(counts.get(d)||0)+1);}
  const unique=all.filter(row=>validDay(row.measured_at)&&counts.get(validDay(row.measured_at))===1);
  const {period,bounds}=selectedCalendar(state.data,state.domainStatus,state.ui.productCompositionPeriod||'365');
  const inWindow=r=>validDay(r.measured_at)>=bounds.start&&validDay(r.measured_at)<=bounds.end;
  const windowRows=all.filter(inWindow),latest=unique.filter(inWindow).at(-1)||null,origins=[...new Map(all.map(r=>[identity(r),sourceDisplay(r)])).entries()];
  const requested=state.ui.productCompositionSource;
  const source=origins.some(([id])=>id===requested)?requested:'all';
  const series=unique.filter(r=>(source==='all'||identity(r)===source)&&inWindow(r));
  const recent=series;
  const year=state.ui.productCompositionYear||'all',visible=all.filter(r=>year==='all'||validDay(r.measured_at).slice(0,4)===year).reverse();
  const history=pageOf(visible,state.ui.productCompositionPage,8);
  const matching=all.filter(r=>r.__key===state.ui.productCompositionRecord),record=matching.length===1?matching[0]:null;
  for(const row of all)row.__linkable=all.filter(other=>other.__key===row.__key).length===1;
  return{all,windowRows,bounds,counts,unique,latest,origins,source,series,period,recent,year,history,record};
}
const metricTile=(label,value,unit,change)=>`<div class="ltsCompositionMetric"><span>${esc(label)}</span><b>${num(value)==null?'—':fmtNum(value,1)}${num(value)==null?'':` <small>${esc(unit)}</small>`}</b>${change?`<small class="compositionMetricDelta">${esc(change)}</small>`:''}</div>`;
function header(detail=false,verdict='Medições do histórico corporal'){
  return `<header class="ltsPageHeader"><h1 tabindex="-1" id="productCompositionTitle">${detail?'Detalhes da medição':'Progresso'}</h1>
    <button class="ltsRoundAction" data-entry="body" aria-label="Registrar bioimpedância">+</button>
    <p>${detail?'Valores registrados e análise segmentar':esc(verdict)}</p>
    ${detail?'<button class="ltsBack" data-depth-composition-back>‹ Voltar ao histórico</button>':'<button class="ltsBack" data-route="hoje" data-route-back aria-label="Voltar">‹</button>'}</header>`;
}
function detailValue(label, value, unit='', digits=1, maxDigits=digits){
  return `<div><span>${esc(label)}</span><b>${esc(valueText(value,unit,digits,maxDigits))}</b></div>`;
}
export function linkedSegmental(record,bodyRows,segmentalRows){
  const date=validDay(record?.measured_at),source=identity(record);
  if(!date||!source)return{row:null,reason:'Não foi possível confirmar a data e a origem das medidas por região.'};
  // Same original file and date link domains even when their editorial labels differ.
  // A file-less legacy match still requires the same source and unambiguous date.
  const sameDay=segmentalRows.filter(r=>validDay(r.measured_at)===date);
  const explicit=record.source_record_id?sameDay.filter(r=>r.body_source_record_id===record.source_record_id):[];
  if(explicit.length){
    const linkedBodies=bodyRows.filter(r=>validDay(r.measured_at)===date&&r.source_record_id===record.source_record_id);
    return explicit.length===1&&linkedBodies.length===1?{row:explicit[0],reason:''}:{row:null,reason:'Mais de um registro pode pertencer a esta medição; as medidas por região não foram escolhidas automaticamente.'};
  }
  const exactFile=record.source_file?sameDay.filter(r=>r.source_file===record.source_file):[];
  const candidates=exactFile.length?exactFile:sameDay.filter(r=>identity(r)===source&&(!record.source_file||!r.source_file));
  const bodySameDay=bodyRows.filter(r=>validDay(r.measured_at)===date);
  const sameFile=bodySameDay.filter(r=>record.source_file&&r.source_file===record.source_file);
  if(sameFile.length>1||(!exactFile.length&&bodySameDay.length>1))return{row:null,reason:'Há mais de uma medição nesta data; não é possível saber a qual delas pertencem as medidas por região.'};
  return candidates.length===1?{row:candidates[0],reason:''}:{row:null,reason:candidates.length?'Há mais de um registro segmentar compatível; nenhum foi escolhido automaticamente.':'Não há medidas por região confirmadas para esta medição.'};
}
function renderRecordDetail(model){
  const r=model.record,seg=linkedSegmental(r,model.all,state.data.segmental||[]);
  const parts=[['Braço direito','right_arm'],['Braço esquerdo','left_arm'],['Tronco','trunk'],['Perna direita','right_leg'],['Perna esquerda','left_leg']];
  const ambiguous=model.counts.get(validDay(r.measured_at))>1;
  const measuredValues=[
    detailValue('Peso',r.weight_kg,'kg'),
    detailValue('Massa muscular esquelética',r.skeletal_muscle_mass_kg,'kg'),
    detailValue('Massa de gordura',r.fat_mass_kg,'kg'),
    detailValue('Gordura corporal',r.body_fat_pct,'%'),
    detailValue('Água corporal',r.body_water_l,'L'),
    detailValue('Nível de gordura visceral',r.visceral_fat_level,'',0,20),
    detailValue('Relação cintura/quadril',r.waist_hip_ratio,'',2,20),
    detailValue('Metabolismo basal estimado',r.bmr_kcal,'kcal',0,20)
  ].join('');
  const fileLabel=/\.[jt]sx? \(SEED_BIO\)$/i.test(r.source_file||'')
    ? 'Medição importada do histórico anterior' : (r.source_file||'Arquivo de origem não informado');
  return `<section class="ltsCompositionV2 bodyVisual" data-composition-view="detail">${header(true)}<div class="ltsHistoryContext"><b>${esc(fmtDate(r.measured_at))} · ${esc(sourceDisplay(r))}</b>${esc(fileLabel)}${ambiguous?'<br>Data com múltiplos registros: leitura individual, fora das comparações automáticas.':''}</div><section class="ltsRecordDetails"><h2>Valores da medição</h2><div class="ltsDetailGrid">${measuredValues}</div></section>${renderBodyOriginals(r,model.all,state.data.bodyOriginals||[],state.domainStatus.bodyOriginals)}<section class="ltsRecordDetails"><h2>Análise segmentar</h2>${failed(state,'segmental')?errorCard('Os dados segmentares não carregaram agora.'):seg.row?`<p class="ltsDepthNote">Massa magra e massa de gordura, em kg. Valores da mesma data e origem; massa magra segmentar não é sinônimo de músculo esquelético.</p><table class="ltsSegmentTable"><thead><tr><th scope="col">Segmento</th><th scope="col">Magra · kg</th><th scope="col">Gordura · kg</th></tr></thead><tbody>${parts.map(([name,key])=>`<tr><th scope="row">${esc(name)}</th><td>${num(seg.row[`lean_${key}_kg`])==null?'—':fmtNum(seg.row[`lean_${key}_kg`],2)}</td><td>${num(seg.row[`fat_${key}_kg`])==null?'—':fmtNum(seg.row[`fat_${key}_kg`],2)}</td></tr>`).join('')}</tbody></table>`:emptyCard(seg.reason)}</section><button class="ltsDepthLink" data-depth-composition-back>Voltar ao histórico de medições</button></section>`;
}
function comparison(model){
  if(model.source==='all'||model.series.length<2||!documentedSeries(model.series))return '';
  const a=model.series.find(r=>r.__key===state.ui.productCompareA)||model.series.at(-2),b=model.series.find(r=>r.__key===state.ui.productCompareB)||model.series.at(-1);
  const select=(key,label,chosen)=>`<label class="ltsField">${label}<select id="${key}" data-depth-field="${key}">${model.series.map(r=>`<option value="${esc(r.__key)}" ${chosen.__key===r.__key?'selected':''}>${esc(fmtDate(r.measured_at))}</option>`).join('')}</select></label>`;
  return `<details class="ltsCompareDisclosure" data-disclosure="product-composition-compare"><summary>Comparar duas medições desta origem</summary><div class="ltsFilters">${select('productCompareA','De',a)}${select('productCompareB','Até',b)}</div>${a.__key===b.__key?emptyCard('Escolha duas medições diferentes.'):validDay(a.measured_at)>validDay(b.measured_at)?emptyCard('A data inicial precisa vir antes da data final.'):`<div class="ltsDetailGrid">${Object.entries(compositionMetrics).map(([key,meta])=>`<div><span>${esc(meta.label)}</span><b>${esc(differenceText(b[key],a[key],meta.deltaUnit||meta.unit))}</b></div>`).join('')}</div>${bioNote}`}</details>`;
}

export function renderProductComposition(){
  const photos=progressPhotosControl();
  if(failed(state,'body'))return `<section class="ltsCompositionV2 bodyVisual">${header()}${photos}${errorCard('As medições corporais não carregaram agora.')}</section>`;
  const m=compositionModel();
  if(m.record)return renderRecordDetail(m);
  if(!m.all.length)return `<section class="ltsCompositionV2 bodyVisual">${header()}${photos}${emptyCard('Registre sua primeira medição com o botão +.')}</section>`;
  const metric=compositionMetrics[state.ui.productCompositionMetric]?state.ui.productCompositionMetric:'body_fat_pct',meta=compositionMetrics[metric];
  const observed=m.windowRows.filter(r=>m.source==='all'||identity(r)===m.source);
  const newest=observed.at(-1),last=newest&&m.counts.get(validDay(newest.measured_at))===1?newest:null;
  const previous=last&&observed.findLast(row=>validDay(row.measured_at)<validDay(last.measured_at)&&identity(row)===identity(last));
  const baseline=previous&&m.counts.get(validDay(previous.measured_at))===1&&documentedSeries([previous,last])?previous:null;
  const changedKey=baseline&&['body_fat_pct','skeletal_muscle_mass_kg','weight_kg'].find(key=>num(last[key])!=null&&num(baseline[key])!=null);
  const verdict=changedKey
    ?compositionMetrics[changedKey].label+' '+(num(last[changedKey])===num(baseline[changedKey])?'sem mudança':differenceText(last[changedKey],baseline[changedKey],compositionMetrics[changedKey].deltaUnit||'kg'))+' desde '+fmtDate(baseline.measured_at)
    :last?'Sem par comparável.':newest?'Há mais de uma medição na última data.':'Sem medição no período selecionado.';
  const guidance=(last?bioNote:'')+nextMeasurement(m.all,localHealthDay());
  const measuredTile=(label,key,unit)=>{
    const change=baseline&&num(baseline[key])!=null&&num(last[key])!=null?differenceText(last[key],baseline[key],compositionMetrics[key].deltaUnit||unit):'';
    return metricTile(label,last[key],unit,change);
  };
  const first=m.recent[0],end=m.recent.at(-1),originName=m.source==='all'?'Todas as origens, sem comparação entre elas':m.origins.find(([key])=>key===m.source)?.[1]||'Origem não informada';
  const chartRows=observed.filter(r=>num(r[metric])!=null).sort((a,b)=>validDay(a.measured_at).localeCompare(validDay(b.measured_at)));
  const pointIndex=state.ui.productCompositionPoint;
  const selectedPoint=pointIndex!=null&&/^\d+$/.test(String(pointIndex))?chartRows[Number(pointIndex)]||null:null;
  const detailRecord=selectedPoint||(m.source==='all'?last:end);
  return `<section class="ltsCompositionV2 bodyVisual" data-composition-view="overview">${header(false,verdict)}
    <div class="pgBack"><button type="button" data-route="evolucao">‹ Voltar ao resumo</button><b>Medições</b></div>
    ${last?`<section class="ltsCompositionHero ltsCompositionHeroCompact"><div class="ltsCompositionHeroTop"><div><span>${esc(sourceDisplay(last))}</span><small>${esc(fmtDate(last.measured_at))}</small></div></div><div class="ltsCompositionMetrics">${measuredTile('Peso','weight_kg','kg')}${measuredTile('Gordura','body_fat_pct','%')}${measuredTile('Músculo','skeletal_muscle_mass_kg','kg')}</div>${baseline?`<p class="compositionBaseline">Comparação com ${esc(fmtDate(baseline.measured_at))} · mesmo modelo e origem</p>`:''}</section>`:emptyCard('Sem medição única na data mais recente desta seleção. O histórico completo continua disponível abaixo.')}
    ${changedKey?bioNote:''}
    <section class="ltsSection ltsCompositionTrend" id="productCompositionTrend"><div class="ltsCompositionTabs" role="group" aria-label="Métrica de composição">${Object.entries(compositionMetrics).map(([key,v])=>`<button type="button" data-composition-metric="${key}" class="${key===metric?'active':''}" aria-pressed="${key===metric}">${key==='body_fat_pct'?'Gordura %':esc(v.short)}</button>`).join('')}</div><div class="bodySurface"><h2 tabindex="-1">${esc(meta.label)} <small>· ${esc(meta.unit)}</small></h2><div class="ltsCompositionChart">${pointChart(observed.map(r=>({date:r.measured_at,value:r[metric],context:sourceDisplay(r)})),{unit:meta.unit,label:meta.label,scope:'productComposition',selected:state.ui.productCompositionPoint,connect:m.source!=='all'&&observed.length===m.recent.length&&documentedSeries(m.recent)})}</div>${periodControl('productCompositionPeriod',m.period).replace('Todo o histórico','Tudo')}</div><label class="ltsField ltsSourceSelect">Origem da série<select id="productCompositionSource" data-depth-field="productCompositionSource"><option value="all" ${m.source==='all'?'selected':''}>Todas as origens · pontos separados</option>${m.origins.map(([key,label])=>`<option value="${esc(key)}" ${key===m.source?'selected':''}>${esc(label)}</option>`).join('')}</select></label><details class="bodyHelp" data-disclosure="composition-chart-guide"><summary>Sobre o gráfico</summary><p class="ltsDepthNote">${countLabel(observed.filter(r=>num(r[metric])!=null).length,'valor registrado','valores registrados')} · ${esc(originName)}. ${esc(fmtDate(m.bounds.start))}–${esc(fmtDate(m.bounds.end))}, janela própria desta área. Datas ausentes não são preenchidas. Sem o modelo do aparelho informado, os pontos ficam separados; diferenças são descritivas, sem confirmar mudança de tecido.</p></details></section>
    ${changedKey?nextMeasurement(m.all,localHealthDay()):guidance}
    <div class="ltsHistoryContext" data-composition-overview><b>${m.all.length} medições no histórico · ${m.windowRows.length} nesta janela</b>Janela independente da Visão geral.</div><div class="ltsFilters"><button class="ltsDepthLink" data-ux-scroll="productCompositionHistory">Ver todas as medições</button><button class="ltsDepthLink" data-ux-scroll="productCompositionTrend">Explorar por métrica</button></div>${detailRecord?`<button class="ltsDepthLink" data-depth-composition-record="${esc(detailRecord.__key)}" ${detailRecord.__linkable?'':'disabled title="Identidade documental ambígua"'}>Detalhes da medição de ${esc(fmtDate(detailRecord.measured_at))} ›</button>`:""}

    ${m.source==='all'&&baseline?'':`<section class="ltsSection ltsCompositionChange"><div class="ltsSectionHead"><div><span>Período selecionado</span><h2>Diferenças na origem selecionada</h2></div></div><div class="ltsCompositionChangeCard">${m.source!=='all'&&m.recent.length>1&&documentedSeries(m.recent)?`<p>${esc(fmtDate(first.measured_at))} → ${esc(fmtDate(end.measured_at))} · ${esc(originName)}</p><div class="ltsCompositionChangeGrid">${['body_fat_pct','skeletal_muscle_mass_kg','weight_kg'].map(key=>`<div><span>${esc(compositionMetrics[key].label)}</span><b>${esc(differenceText(end[key],first[key],compositionMetrics[key].deltaUnit||compositionMetrics[key].unit))}</b></div>`).join('')}</div>${bioNote}`:baseline?'<p>O topo compara as duas últimas medições compatíveis. O restante do período inclui modelos ou origens diferentes.</p>':'<p>Sem par comparável nesta seleção. Confira as datas, a origem e o modelo do aparelho no histórico.</p>'}</div>${comparison(m)}</section>`}

    <section class="ltsSection ltsCompositionHistory" id="productCompositionHistory"><div class="ltsSectionHead"><div><span>Consultar</span><h2 tabindex="-1">Histórico completo</h2></div><small>${m.all.length} medições preservadas</small></div>${yearFilter('productCompositionYear',m.year,years(m.all,'measured_at'))}<div class="ltsCompositionHistoryList" data-composition-history-total="${m.history.total}">${m.history.rows.map(r=>`<button type="button" class="ltsCompositionHistoryRow" data-depth-composition-record="${esc(r.__key)}" ${r.__linkable?'':'disabled title="Identidade documental ambígua"'}><time>${esc(fmtDate(r.measured_at))}</time><div><b>${num(r.weight_kg)==null?'Medição corporal':`${fmtNum(r.weight_kg,1)} kg`}</b><small>${num(r.body_fat_pct)!=null?`${fmtNum(r.body_fat_pct,1)}% gordura`:'Gordura não informada'}${m.counts.get(validDay(r.measured_at))>1?' · data com múltiplos registros':''}</small></div><span>${esc(sourceDisplay(r))} ›</span></button>`).join('')||emptyCard('Nenhuma medição corresponde ao ano escolhido.')}</div>${pager(m.history,'productCompositionPage')}</section>
    ${photos}<section class="ltsCompositionTrust"><span>i</span><details><summary>Sobre estes dados</summary><p>Os detalhes incluem todas as medições, mesmo quando não podem formar uma curva. Comparações usam somente datas sem conflito da mesma origem. Registros segmentares precisam de vínculo seguro; nenhuma medida é estimada ou classificada esteticamente.</p></details></section>
  </section>`;
}
