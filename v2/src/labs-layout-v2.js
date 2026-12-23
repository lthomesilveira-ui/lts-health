import {labResultReading,compareLabResults,knownLabMetadata,labHistoryConflicts} from './health-dashboard-labs.js';
import {selectedCalendar} from './home-period-model.js';
import {renderLabOriginalLink} from './lab-original-link.js';
import {state,esc,fmtDate,fmtNum,num,norm,countLabel} from './core.js';
import {validDay,pageOf,pager,searchField,periodControl,emptyCard,errorCard,failed} from './history-tools.js';

const origin=row=>String(row?.laboratory||row?.source||row?.source_file||'').trim();
const unit=row=>String(row?.unit||'').trim();
const method=row=>String(row?.method||'').trim();
// Expand only this explicitly named abbreviation. Preserve the original label
// in the result; missing methods and other chromatographic methods stay separate.
export function labMethodKey(value){
  const label=norm(value);
  return ['hplc','cromatografia líquida de alta eficiência (hplc)'].map(norm).includes(label)?'hplc':label;
}
const exactNumeric=row=>labResultReading(row).exactValue!=null;
export function labResultText(row){
  const raw=String(row?.result_raw??'').trim(),u=unit(row);
  if(raw)return `${raw}${u&&!norm(raw).includes(norm(u))?` ${u}`:''}`;
  if(num(row?.result_numeric)!=null)return `${fmtNum(row.result_numeric,2)}${u?` ${u}`:''}`;
  return 'Resultado não informado';
}
// Read only one explicit interval from this result's own report. Do not pick a
// range from multiple populations, fasting conditions, risk targets or units.
// This is a numerical position in the printed interval, never a diagnosis.
export function labReferenceStatus(row){
  const reading=labResultReading(row),reference=reading.reference||'';
  if(reading.referencePosition==='unknown')return {status:'unclassified',reference};
  const range=reading.interval;
  // Retain printed decimal precision for display-only consumers. Eligibility
  // and boundaries above come solely from the shared, conservative reader.
  const printed=reference.replace(/^[^:]+:\s*/,'').replace(/;\s*resultado confirmado após diluição$/i,'');
  const rawRange=printed.match(/^([+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+))\s*(?:a|até|to|[-–—])\s*([+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+))(?:\s+.+)?$/i);
  const printedBounds=rawRange&&Number(rawRange[1].replace(',','.'))===range.lower&&Number(rawRange[2].replace(',','.'))===range.upper;
  return {status:reading.referencePosition,reference,low:range.lower,high:range.upper,
    lowRaw:range.lower==null?null:printedBounds?rawRange[1]:String(range.lower),highRaw:range.upper==null?null:printedBounds?rawRange[2]:String(range.upper),
    unit:reading.unit,scope:reading.referenceScope,lowerInclusive:range.lowerInclusive,upperInclusive:range.upperInclusive};
}
export const labReferenceLabel=row=>{
  const reading=labReferenceStatus(row),label=({above:'Acima da faixa exibida no laudo',below:'Abaixo da faixa exibida no laudo',within:'Dentro da faixa exibida no laudo'})[reading.status];
  return label?`${label}${reading.scope?' · '+reading.scope:''}`:'';
};
// Catalogue aliases only. Source labels remain intact for the shared reader,
// which still checks the original identity, laboratory, method, unit and range.
// Only exact, reviewed names share a catalogue entry. Do not collapse
// ferritin, urinary results, oxygen saturation or absolute vs percentage.
const markerNames=[
  ['Ferro sérico','Ferro'],
  ['Saturação da transferrina','Saturação transferrina','Saturação de ferro'],
  ['Volume médio plaquetário','VPM'],
  ['Eritrócitos','Hemácias']
];
const catalogueNames=new Map(markerNames.flatMap(labels=>labels.map(label=>[norm(label),labels])));
const displayMarker=name=>catalogueNames.get(norm(name).replace(/\s+/g,' '))?.[0]||String(name||'Marcador não informado').trim();
export function markerKey(name){
  if(!norm(name))return '';
  return norm(displayMarker(name)).replace(/\s+/g,' ').replace(/\s*[-‐‑–—]\s*/g,'-')
    .replace(/^vitamina b[ -]?12$/,'vitamina b-12')
    .replace(/^(hdl|ldl) colesterol$/,'$1-colesterol')
    .replace(/^gama gt$/,'gama-gt')
    .replace(/^relacao apo ?b ?\/ ?apo ?a1$/,'relacao apob/apoa1');
}
export function labGroups(rows,evidenceRows=rows){
  const map=new Map(),identityConflicts=labHistoryConflicts(evidenceRows);
  for(const [index,row] of rows.entries()){
    const key=markerKey(row.biomarker)||`sem-marcador-${index}`;
    if(!map.has(key))map.set(key,{key,label:displayMarker(row.biomarker),rows:[]});
    map.get(key).rows.push(row);
  }
  return [...map.values()].map(group=>({...group,identityConflicts,rows:group.rows.slice().sort((a,b)=>String(a.collection_date||'').localeCompare(String(b.collection_date||'')))})).sort((a,b)=>a.label.localeCompare(b.label,'pt-BR'));
}
export function labCohorts(group){
  const map=new Map();
  for(const row of group?.rows||[]){
    // Unknown metadata stays available to read, but is never considered comparable.
    const o=origin(row),u=unit(row),m=method(row),key=JSON.stringify([norm(o),u,labMethodKey(m)]);
    if(!map.has(key))map.set(key,{key,origin:o,unit:u,method:m,all:[]});
    map.get(key).all.push(row);
  }
  return [...map.values()].map(c=>{
    const byDate=new Map();
    for(const row of c.all){const d=validDay(row.collection_date);if(!d)continue;if(!byDate.has(d))byDate.set(d,[]);byDate.get(d).push(row);}
    const contextDates=new Map();
    for(const row of group?.rows||[]){const date=validDay(row.collection_date);if(date&&norm(origin(row))===norm(c.origin)&&unit(row)===c.unit){if(!contextDates.has(date))contextDates.set(date,[]);contextDates.get(date).push(row);}}
    const ambiguousDates=[...contextDates].filter(([,list])=>list.length>1||list.some(row=>group?.identityConflicts?.has(row))).map(([d])=>d);
    const rows=knownLabMetadata(c.origin)&&knownLabMetadata(c.unit)&&norm(group?.label)&&!String(group?.key||'').startsWith('sem-marcador-')?[...byDate].filter(([date,list])=>!ambiguousDates.includes(date)&&list.length===1&&exactNumeric(list[0])).map(([,list])=>list[0]).sort((a,b)=>validDay(a.collection_date).localeCompare(validDay(b.collection_date))):[];
    return{...c,rows,ambiguousDates,identityConflicts:group?.identityConflicts||new Set(),collectionRows:group?.rows||c.all};
  }).sort((a,b)=>String(b.all.at(-1)?.collection_date||'').localeCompare(String(a.all.at(-1)?.collection_date||''))||b.rows.length-a.rows.length||a.key.localeCompare(b.key));
}
// Keep line segments bound to adjacent readable collections. A note, limit,
// ambiguity or incompatible reference breaks the segment instead of being
// silently skipped. Original rows remain in cohort.all and the full history.
export function labCohortPoints(cohort){
  const byDate=new Map();
  for(const row of cohort?.collectionRows||cohort?.all||[]){const date=validDay(row.collection_date);if(!date)continue;if(!byDate.has(date))byDate.set(date,[]);byDate.get(date).push(row);}
  const eligible=new Set(cohort?.rows||[]),points=[];let previous=null,segment=0;
  for(const [date,rows] of [...byDate].sort(([a],[b])=>a.localeCompare(b))){
    const selected=rows.filter(row=>cohort.all.includes(row)),row=selected.length===1?selected[0]:null;
    if(!row||!eligible.has(row)){previous=null;segment++;continue;}
    const reading=labResultReading(row),comparison=previous?compareLabResults(row,previous):null;
    if(!comparison?.comparable)segment++;
    const metadata=[row.biomarker,row.laboratory,row.unit,row.method,row.reference_range].every(knownLabMetadata);
    points.push({date,value:reading.exactValue,cohort:metadata?JSON.stringify([cohort.key,segment]):null,
      context:`${cohort.origin} · ${cohort.method||'método não informado'} · Referência: ${row.reference_range||'não informada'}`,
      raw:labResultText(row),row});
    previous=row;
  }
  return points;
}
export function labCohortComparison(cohort){
  const all=(cohort?.all||[]).slice().sort((a,b)=>String(a.collection_date||'').localeCompare(String(b.collection_date||'')));
  const first=all[0],last=all.at(-1);
  if(all.some(row=>cohort?.identityConflicts?.has(row))||(cohort?.ambiguousDates||[]).some(date=>all.some(row=>validDay(row.collection_date)===date)))return {...compareLabResults(last,first,{ambiguous:true}),first,last};
  if(all.length<2)return {...compareLabResults(last,null),first,last};
  const selectedDates=new Set(all.map(row=>validDay(row.collection_date)));
  const intervening=(cohort.collectionRows||[]).filter(row=>validDay(row.collection_date)>validDay(first.collection_date)&&validDay(row.collection_date)<validDay(last.collection_date)&&!selectedDates.has(validDay(row.collection_date))).sort((a,b)=>String(a.collection_date).localeCompare(String(b.collection_date)));
  if(intervening.length){const row=intervening[0],prior=all.filter(x=>validDay(x.collection_date)<validDay(row.collection_date)).at(-1);const pair=compareLabResults(row,prior);return {...pair,comparable:false,rangeComparable:false,delta:null,comparisonReason:'intervening_collection',comparisonReasonLabel:labComparisonText('intervening_collection'),label:'sem comparação',status:'sem comparação',comparisonLabel:'Valores separados; comparação não estabelecida',first,last};}
  const dates=all.map(row=>validDay(row.collection_date));
  const ambiguous=dates.some((date,i)=>date&&dates.indexOf(date)!==i);
  if(ambiguous)return {...compareLabResults(last,first,{ambiguous:true}),first,last};
  for(let i=1;i<all.length;i++){
    const pair=compareLabResults(all[i],all[i-1]);
    if(!pair.comparable)return {...pair,first,last};
  }
  return {...compareLabResults(last,first),first,last};
}
// Laboratory-only visual scale. Shared clinical eligibility remains unchanged.
// A band describes one finite interval printed in every result, not a target.
// Partial, conditional, one-sided or incompatible references never become a band.
export function labChartModel(cohort){
  const comparison=labCohortComparison(cohort);
  const points=(cohort?.rows||[]).map(row=>({row,date:validDay(row.collection_date),value:labResultReading(row).exactValue}))
    .filter(point=>point.date&&point.value!=null).sort((a,b)=>a.date.localeCompare(b.date));
  if(!points.length)return {points,comparison,band:null,axis:null};
  const readings=points.map(point=>labResultReading(point.row));
  const complete=points.length===(cohort?.all||[]).length&&comparison.comparable&&comparison.rangeComparable;
  const bounded=readings.every(reading=>reading.interval&&Number.isFinite(reading.interval.lower)&&Number.isFinite(reading.interval.upper)&&reading.interval.lower<reading.interval.upper);
  const equal=readings.slice(1).every((reading,index)=>compareLabResults(points[index+1].row,points[index].row).rangeComparable);
  const band=complete&&bounded&&equal?{...readings[0].interval}:null;
  const values=points.map(point=>point.value);
  const low=Math.min(...values,...(band?[band.lower]:[])),high=Math.max(...values,...(band?[band.upper]:[]));
  // Small movements must not fill the whole plot. Include the verified report
  // range when possible; otherwise retain at least 10% of the value magnitude.
  // Do not force a zero baseline or imply that the displayed scale is a goal.
  const magnitude=Math.max(Math.abs(low),Math.abs(high)),span=Math.max(high-low,magnitude?magnitude*.1:1);
  const center=low+(high-low)/2,min=center-span*.6,max=center+span*.6;
  const digits=Math.min(20,Math.max(1,Math.ceil(-Math.log10(span/4))));
  return {points,comparison,band,axis:{min,max,ticks:[max,center,min],digits}};
}
const labChartValue=(value,u)=>`${Number(value).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:20})}${u?` ${u}`:''}`;
const labDeltaText=(value,u)=>`${value>0?'+':''}${Number(value).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:20})}${u?` ${u==='%'?'p.p.':u}`:''}`;
function labSeriesDetails(cohort){
  return `<details class="ltsLabSeriesDetails" id="productLabMethodDetails"><summary>Método e contexto</summary><dl class="ltsLabSeriesContext" id="productLabSeriesContext"><div><dt>Laboratório</dt><dd>${esc(cohort?.origin||'Não informado')}</dd></div><div><dt>Unidade</dt><dd>${esc(cohort?.unit||'Não informada')}</dd></div><div><dt>Método registrado</dt><dd>${esc(cohort?.method||'Não informado')}</dd></div></dl></details>`;
}
export function labPointChart(cohort,{label='Evolução',selected=null}={}){
  const m=labChartModel(cohort),clean=m.points,u=cohort?.unit||'';
  if(!clean.length)return `${emptyCard('Não há pontos numéricos exatos nesta série e período. Os resultados continuam disponíveis no histórico.')}${labSeriesDetails(cohort)}`;
  const {min,max,ticks,digits}=m.axis,w=660,h=210,l=12,r=12,t=12,b=12;
  const time=point=>Date.parse(`${point.date}T12:00:00Z`),start=time(clean[0]),end=time(clean.at(-1));
  const x=point=>start===end?w/2:l+(time(point)-start)/(end-start)*(w-l-r),y=value=>t+(max-value)/(max-min)*(h-t-b);
  const index=selected!=null&&Number.isInteger(Number(selected))&&Number(selected)>=0&&Number(selected)<clean.length?Number(selected):clean.length-1;
  const focus=clean[index],line=m.comparison.comparable&&clean.length>=2?clean.map((point,i)=>`${i?'L':'M'}${x(point).toFixed(2)} ${y(point.value).toFixed(2)}`).join(' '):'';
  const endpoints=clean.length>1?[[clean[0],'Primeiro ponto'],[clean.at(-1),'Último ponto']]:[[clean[0],'Coleta disponível']];
  const reference=m.band?`<div class="ltsLabReferenceLegend" data-lab-reference-band><span aria-hidden="true"></span><div><b>Faixa do laudo · ${esc(m.band.reference)}</b><small>Mesma faixa e unidade em todas as coletas exibidas. Não é uma meta individual.</small></div></div>`:'<p class="ltsLabScaleNote">Sem faixa de referência comum validada para sombrear. Consulte a referência original de cada coleta.</p>';
  return `<div class="ltsDepthChart ltsLabTrendPlot" data-chart-scope="productLab" data-lab-axis-min="${min}" data-lab-axis-max="${max}">
    <div class="ltsLabEndpoints">${endpoints.map(([point,title])=>`<div><span>${title}</span><b>${esc(labChartValue(point.value,u))}</b><time datetime="${point.date}">${esc(fmtDate(point.date))}</time></div>`).join('')}</div>
    ${reference}
    <div class="ltsDepthPlot"><div class="ltsDepthScale">${ticks.map(value=>`<span>${fmtNum(value,digits)}</span>`).join('')}</div><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${esc(label)}; ${clean.length} pontos; ${esc(u)}; escala de ${fmtNum(min,digits)} a ${fmtNum(max,digits)}${m.band?`; faixa do laudo: ${esc(m.band.reference)}`:''}">
      ${m.band?`<rect class="ltsLabReferenceBand" x="${l}" y="${y(m.band.upper).toFixed(2)}" width="${w-l-r}" height="${(y(m.band.lower)-y(m.band.upper)).toFixed(2)}"/><path class="ltsLabReferenceBounds" d="M${l} ${y(m.band.upper).toFixed(2)}H${w-r}M${l} ${y(m.band.lower).toFixed(2)}H${w-r}"/>`:''}
      <path class="ltsDepthGrid" d="${ticks.map(value=>`M${l} ${y(value).toFixed(2)}H${w-r}`).join(' ')}"/>${line?`<path class="ltsDepthLine" d="${line}"/>`:''}${clean.map((point,i)=>`<circle class="${i===index?'selected':''}" cx="${x(point).toFixed(2)}" cy="${y(point.value).toFixed(2)}" r="${i===index?5:3}"><title>${esc(fmtDate(point.date))}: ${esc(labChartValue(point.value,u))}</title></circle>`).join('')}</svg></div>
    <div class="ltsDepthAxis"><span>${esc(fmtDate(clean[0].date))}</span><b>${esc(u)}</b><span>${esc(fmtDate(clean.at(-1).date))}</span></div>
    ${labSeriesDetails(cohort)}
    <p class="ltsLabScaleNote">Escala ajustada aos valores${m.band?' e à faixa do laudo':''}. O eixo não precisa começar em zero. A altura da curva não indica melhora ou piora.</p>
    <div class="ltsPointReadout"><label class="ltsField">Consultar ponto<select id="productLabPoint" data-depth-field="productLabPoint">${clean.map((point,i)=>`<option value="${i}" ${i===index?'selected':''}>${esc(fmtDate(point.date))}</option>`).join('')}</select></label><p role="status"><b>${esc(labChartValue(focus.value,u))}</b><span>${esc(fmtDate(focus.date))} · ${esc(focus.row.reference_range?`Referência da coleta: ${focus.row.reference_range}`:'Referência não informada')}</span><span>Resultado original: ${esc(labResultText(focus.row))}</span></p>${renderLabOriginalLink(focus.row)}</div>
  </div>`;
}

export function labComparisonText(reason){
  return ({
    intervening_collection:'Há uma coleta intermediária em outro contexto. Os valores permanecem separados para não pular esse resultado.',
    no_previous:'Uma coleta disponível nesta série. Os resultados originais estão no histórico.',
    non_exact_value:'Há resultado com nota, limite ou formato que não permite uma diferença automática. Consulte o resultado original no histórico.',
    unknown_method:'O método não está informado em uma das coletas. Os valores permanecem separados.',
    different_method:'Os métodos das coletas são diferentes. Os valores permanecem separados.',
    different_or_missing_reference:'As referências das coletas são diferentes ou não estão informadas. Os valores permanecem separados.',
    ambiguous_collection:'Há mais de um resultado na mesma coleta. Consulte cada resultado no histórico.',
    unknown_laboratory:'O laboratório não está informado em uma das coletas. Os valores permanecem separados.',
    different_laboratory:'As coletas são de laboratórios diferentes. Os valores permanecem separados.',
    unknown_unit:'A unidade não está informada em uma das coletas. Os valores permanecem separados.',
    different_unit:'As unidades são diferentes. Os valores permanecem separados.',
    unknown_biomarker:'O nome do marcador não está informado. Consulte o resultado original.',
    different_biomarker:'Os nomes dos marcadores são diferentes. Os valores permanecem separados.',
    invalid_collection_date:'A data de uma coleta não está disponível para comparar. Consulte o histórico.',
    non_chronological_collections:'As datas não permitem ordenar essas coletas para comparar.'
  })[reason]||'Esta série não permite uma diferença automática. Consulte os resultados originais no histórico.';
}

export function labsModel(){
  const asOf=validDay(state.ui.productLabAsOf);
  const allRows=(state.data.labs||[]).filter(row=>!asOf||validDay(row.collection_date)<=asOf);
  const selected=selectedCalendar(state.data,state.domainStatus,state.ui.productLabPeriod||'all');
  const period=selected.period,bounds=asOf?{...selected.bounds,start:selected.bounds.start<asOf?selected.bounds.start:asOf,end:asOf}:selected.bounds;
  const rows=allRows.filter(r=>validDay(r.collection_date)>=bounds.start&&validDay(r.collection_date)<=bounds.end),groups=labGroups(rows,allRows.filter(row=>validDay(row.collection_date)&&validDay(row.collection_date)<=bounds.end));
  // Ranking only provides shortcuts. A cohort belongs to the marker that was explicitly selected.
  const ranked=groups.slice().sort((a,b)=>String(b.rows.at(-1)?.collection_date||'').localeCompare(String(a.rows.at(-1)?.collection_date||''))||a.label.localeCompare(b.label,'pt-BR'));
  const key=markerKey(state.ui.productLabMarker);
  const group=groups.find(g=>g.key===key);
  const query=norm(state.ui.productLabQuery);
  const matches=groups.filter(g=>!query||g.key.includes(markerKey(query))||
    catalogueNames.get(g.key)?.some(name=>norm(name).includes(query))||g.rows.some(r=>norm(r.biomarker).includes(query)));
  if(!group)return{allRows,rows,groups,ranked,matches,item:null,period,bounds,asOf};
  const item={group,cohorts:labCohorts(group)};
  const cohort=item.cohorts.find(c=>c.key===state.ui.productLabCohort)||item.cohorts[0];
  const lastDate=validDay(cohort?.all.at(-1)?.collection_date);
  const latestRows=lastDate?cohort.all.filter(row=>validDay(row.collection_date)===lastDate):cohort?.all||[];
  const latest=latestRows.length===1&&!cohort?.identityConflicts?.has(latestRows[0])&&!cohort?.ambiguousDates?.includes(lastDate)?latestRows[0]:null;
  const recent=cohort?.rows||[];
  const history=pageOf([...(labGroups(allRows).find(g=>g.key===item.group.key)?.rows||[])].reverse(),state.ui.productLabPage,10);
  return{allRows,rows,bounds,groups,ranked,item,cohort,latestRows,latest,lastDate,period,recent,history,matches,asOf};
}
const header=()=>`<header class="ltsPageHeader"><button class="ltsBack" data-route="hoje" data-route-back aria-label="Voltar">‹</button><div><h1 tabindex="-1" id="productLabsTitle">Exames</h1></div><button class="ltsRoundAction" data-route="dados" aria-label="Dados e fontes"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.2"/></svg></button></header>`;
// Translate the importer flag without changing its stored value or free-form source text.
function labFlagText(flag){
  if(flag===true)return 'Sinalizado no laudo';
  const raw=String(flag??'');
  return raw.trim()==='reported_outside_reference'?'Fora da referência no laudo':raw;
}
function resultMeta(row){return [origin(row)||'Origem não informada',unit(row)||'Unidade não informada',row.reference_range?`Referência: ${row.reference_range}`:'Referência não informada',method(row)?`Método: ${method(row)}`:''].filter(Boolean).join(' · ');}

export function labSeriesChoice(cohort,index){
  const dates=[...new Set((cohort.all||[]).map(row=>validDay(row.collection_date)).filter(Boolean))].sort();
  const period=dates.length?dates[0]===dates.at(-1)?fmtDate(dates[0]):`${fmtDate(dates[0])}–${fmtDate(dates.at(-1))}`:'Data não informada';
  return `${index+1}. ${cohort.origin||'Origem não informada'} · ${cohort.unit||'Sem unidade'} · ${cohort.method||'Método não informado'} · ${period} (${cohort.all.length})`;
}

// The previous collection is the preceding date in the selected window,
// never an older, more convenient result for a particular marker.
export function labCollectionSummary(groups){
  const dates=new Set();
  for(const group of groups)for(const row of group.rows){
    const date=validDay(row.collection_date);
    if(date)dates.add(date);
  }
  const [date,previousDate]=[...dates].sort().reverse();
  const markers=[],changes=[];
  for(const group of groups){
    const onDay=day=>group.rows.filter(row=>validDay(row.collection_date)===day);
    const latest=onDay(date);
    if(!latest.length)continue;
    const single=rows=>rows.length===1&&!group.identityConflicts.has(rows[0])&&!rows[0].ambiguous?rows[0]:null;
    const current=single(latest),previous=previousDate?single(onDay(previousDate)):null;
    const item={key:group.key,label:group.label,position:'unknown',movement:null};
    markers.push(item);
    if(!current)continue;
    const reading=labResultReading(current);
    if(!reading.markerKnown)continue;
    item.label=displayMarker(reading.biomarker);
    item.position=reading.referencePosition;
    if(!previous)continue;
    const pair=compareLabResults(current,previous);
    if(!pair.rangeComparable)continue;
    const before=labResultReading(previous);
    const inside=item.position==='within',wasInside=before.referencePosition==='within';
    item.movement=inside?(wasInside?'inside':'returned'):wasInside?'left':
      item.position!==before.referencePosition?'crossed':
      pair.label==='aproximou da referência'?'closer':pair.label==='afastou da referência'?'farther':'unchanged';
    if(before.exactValue===0||pair.delta===0)continue;
    const percent=100*(pair.delta/Math.abs(before.exactValue));
    if(Number.isFinite(percent))changes.push({...item,percent,previous:before.exactValue,current:reading.exactValue,unit:reading.unit});
  }
  changes.sort((a,b)=>Math.abs(b.percent)-Math.abs(a.percent)||a.label.localeCompare(b.label,'pt-BR'));
  return {date,previousDate,markers,total:markers.length,classified:markers.filter(m=>m.position!=='unknown').length,
    outside:markers.filter(m=>m.position==='above'||m.position==='below'),
    compared:markers.filter(m=>m.movement).length,
    closer:markers.filter(m=>m.movement==='closer'||m.movement==='returned'),
    farther:markers.filter(m=>m.movement==='farther'||m.movement==='left'),
    largest:changes.slice(0,3)};
}

function renderCollectionSummary(summary){
  const {date,previousDate,total,classified,outside,compared,closer,farther,largest,markers}=summary;
  if(!date)return '';
  const verdict=!classified?'Coleta sem classificação pela faixa do laudo.':
    outside.length?`${outside.length} de ${classified} fora da faixa do laudo.`:
    `${countLabel(classified,'marcador dentro','marcadores dentro')} da faixa do laudo.`;
  const coverage=countLabel(total,'marcador','marcadores')+' na coleta'+(total>classified?' · '+(total-classified)+' sem classificação':'');
  const comparison=!previousDate?'Sem coleta anterior no período.':
    !compared?`Sem pares comparáveis com a coleta de ${fmtDate(previousDate)}.`:
    `vs. ${fmtDate(previousDate)} · ${compared} de ${total} ${compared===1?'comparável':'comparáveis'}`;
  const movement={returned:'Voltou à faixa',left:'Saiu da faixa',closer:'Mais perto da faixa',farther:'Mais longe da faixa',inside:'Na faixa em ambas',crossed:'Mudou de lado da faixa',unchanged:'Mesma distância da faixa'};
  const direction=m=>m.position==='above'?'Acima':m.position==='below'?'Abaixo':'';
  const attention=markers.filter(m=>(direction(m)||m.movement==='returned')&&!largest.some(change=>change.key===m.key));
  const otherOutside=attention.filter(direction).length;
  const position=m=>[direction(m),movement[m.movement]].filter(Boolean).join(' · ');
  // Only an established crossing from within the report interval merits the alert.
  const alert=m=>m.movement==='left'?' data-lab-alert="left"':'';
  const icon=m=>m.movement==='left'?`<svg class="clRangeAlert" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="8" r="6.8"/><path d="M8 4.5v4M8 11.2v.1"/></svg>`:'';
  const closerText=closer.length&&closer.every(m=>m.movement==='returned')?(closer.length===1?'voltou à faixa':'voltaram à faixa'):'mais perto ou de volta à faixa';
  const fartherText=farther.length&&farther.every(m=>m.movement==='left')?(farther.length===1?'saiu da faixa':'saíram da faixa'):'mais longe da faixa';
  const value=n=>n.toLocaleString('pt-BR',{maximumSignificantDigits:12});
  const relative=n=>Math.abs(n)<.1?`${n>0?'↑':'↓'} &lt;0,1%`:`${n>0?'+':'−'}${fmtNum(Math.abs(n),0,1)}%`;
  const arc=classified?100*outside.length/classified:null;
  const summaryTitle=classified?`<strong>${outside.length} <span>de ${classified}</span></strong>fora da faixa do laudo`:esc(verdict);
  return `<section class="ltsLabVerdict" aria-labelledby="labVerdictTitle" data-lab-total="${total}" data-lab-classified="${classified}" data-lab-outside="${outside.length}">
    <div class="ltsLabVerdictDate">Última coleta <time datetime="${date}">${fmtDate(date)}</time></div>
    <div class="clReading">
      <h2 id="labVerdictTitle" aria-label="${esc(verdict)}">${summaryTitle}</h2>
      ${classified?`<svg class="clRing" viewBox="0 0 76 76" aria-hidden="true" fill="none" stroke-width="7">
        <circle cx="38" cy="38" r="33" stroke="var(--hs-soft)"/>
        ${arc?`<circle cx="38" cy="38" r="33" pathLength="100" stroke="currentColor" stroke-dasharray="${arc} 100" stroke-linecap="round" transform="rotate(-90 38 38)"/>`:''}
        <path d="M34 25h8m-7 0v9l-7 12q-2 4 3 4h14q5 0 3-4l-7-12v-9M32 40h12" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>
      </svg>`:''}
    </div>
    ${total>classified?`<p>${esc(coverage)}</p>`:''}
    <div class="ltsLabVerdictCompare">
      <p>${esc(comparison)}</p>
      ${compared?`<div><span><strong>${closer.length}</strong> ${closerText}</span><span><strong>${farther.length}</strong> ${fartherText}</span></div>`:''}
    </div>
    ${largest.length?`<h3>${largest.length===1?'Maior variação':'Maiores variações'}</h3>
    <div class="ltsLabVerdictChanges">${largest.map(m=>`<button type="button" data-lab-marker="${esc(m.key)}"${alert(m)}><span>${esc(m.label)}</span><b>${icon(m)}${relative(m.percent)}</b><small>${value(m.previous)} → ${value(m.current)} ${esc(m.unit)} · ${position(m)}</small></button>`).join('')}</div>`:''}
    <details data-disclosure="lab-verdict"><summary>${otherOutside?`Ver ${largest.some(direction)?'mais ':''}${otherOutside} fora da faixa e critérios`:attention.length?'Ver retornos à faixa e critérios':'Como ler a coleta'}</summary>
      ${total===classified?`<p>${esc(coverage)}</p>`:''}
      ${attention.map(m=>`<button type="button" data-lab-summary-marker="${esc(m.key)}"${alert(m)}><span>${esc(m.label)}</span><small>${icon(m)}${position(m)}</small></button>`).join('')}
      <p>A faixa é a do próprio laudo. Resultados ambíguos ou sem faixa aplicável ficam sem classificação. Só há comparação quando marcador, laboratório, método, unidade e faixa coincidem nas duas coletas. Variações dentro da faixa e mudanças de um extremo ao outro não entram na contagem de aproximações ou afastamentos.</p>
      <p>Mostramos até três mudanças por ordem de variação percentual absoluta. Se o valor anterior era zero, não há cálculo percentual. A ordem não indica gravidade.</p>
    </details>
  </section>`;
}

function collectionOverview(rows,identityConflicts=new Set()){
  const dates=[...new Set(rows.map(r=>validDay(r.collection_date)).filter(Boolean))].sort().reverse();
  const date=dates.includes(state.ui.productLabCollection)?state.ui.productLabCollection:dates[0];
  const panels=[['Metabolismo e lipídios',['Hemoglobina Glicada (A1C)','Glicose','LDL-Colesterol','HDL-Colesterol','Triglicérides','Apolipoproteína B']],['Hemograma e reservas',['Hemoglobina','Hematócrito','Leucócitos','Ferritina','Vitamina B-12','25-OH Vitamina D Total']],['Hormônios e contexto',['Testosterona Total','Testosterona livre','Estradiol','SHBG','TSH','T4 Livre']]];
  const values=rows.filter(r=>validDay(r.collection_date)===date);
  const listed=new Set(panels.flatMap(([,names])=>names.map(markerKey)));
  const otherNames=[...new Map(values.map(row=>String(row.biomarker||'').trim()).filter(name=>norm(name)&&!listed.has(markerKey(name))).map(name=>[markerKey(name),displayMarker(name)])).values()].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  if(otherNames.length)panels.push(['Outros resultados da coleta',otherNames]);
  return `<section class="ltsLabCollection" id="productLabsCollection"><div class="ltsSectionHead"><div><span>RESULTADOS JUNTOS</span><h2 tabindex="-1">Coleta de ${esc(fmtDate(date))}</h2></div></div><label class="ltsField">Consultar coleta<select id="productLabCollection" data-depth-field="productLabCollection">${dates.map(d=>`<option value="${d}" ${d===date?'selected':''}>${fmtDate(d)}</option>`).join('')}</select></label>${panels.map(([title,names])=>{const cards=names.map(name=>{const matches=values.filter(r=>markerKey(r.biomarker)===markerKey(name));if(!matches.length)return '';return `<button type="button" class="ltsLabValueCard" data-lab-marker="${esc(markerKey(name))}"><span>${esc(name)}</span><strong>${esc(matches.length===1?labResultText(matches[0]):'Resultados distintos')}</strong>${matches.length===1&&!identityConflicts.has(matches[0])&&labReferenceLabel(matches[0])?`<small class="ltsLabReferencePosition">${esc(labReferenceLabel(matches[0]))} · ${esc(fmtDate(date))}</small>`:''}<small>${esc(matches.length===1?matches[0].reference_range?`Referência do laudo: ${matches[0].reference_range}`:'Sem referência registrada':'Consulte cada resultado no histórico.')}</small><em>Histórico e detalhes ›</em></button>`;}).join('');return cards?`<h3>${esc(title)}</h3><div class="ltsLabValueGrid">${cards}</div>`:'';}).join('')}<p class="ltsDepthNote">A posição na faixa usa somente um intervalo explícito do próprio laudo, na mesma unidade. Referências não são metas individuais; estar dentro da faixa não garante saúde, e estar fora não define diagnóstico. Faixas com múltiplas condições exigem leitura do laudo. Outros marcadores, métodos e resultados textuais continuam disponíveis na busca por marcador.</p></section>`;
}

export function renderProductLabs(){
  if(failed(state,'labs'))return `<section class="ltsLabsV2">${header()}${errorCard('Os resultados laboratoriais não carregaram agora.')}</section>`;
  const m=labsModel();
  const windowControl=`${m.asOf?`<p class="ltsDepthNote" data-lab-asof>Consulta até ${esc(fmtDate(m.asOf))}, data da leitura selecionada. <button type="button" data-lab-clear-asof>Ver histórico sem este corte</button></p>`:''}<div class="ltsLabsWindow" role="group" aria-label="Período de Exames, independente da Visão geral">${periodControl('productLabPeriod',m.period)}<p class="ltsDepthNote">${esc(fmtDate(m.bounds.start))}–${esc(fmtDate(m.bounds.end))} · ${m.asOf?'corte da leitura selecionada':'Exames'}</p></div>`;
  if(!m.groups.length)return `<section class="ltsLabsV2">${header()}${windowControl}${emptyCard('Nenhum resultado laboratorial nesta janela. Selecione Histórico para consultar coletas anteriores.')}</section>`;
  const selected=m.item?.group.key;
  const shortcuts=(state.ui.productLabQuery?m.matches:m.ranked).filter(g=>g.key!==selected).slice(0,8);
  const all=m.period==='all'&&!m.asOf;
  return `<section class="ltsLabsV2">
    ${header()}${windowControl}
    ${renderCollectionSummary(labCollectionSummary(m.groups))}
    <nav class="ltsLabsJump" aria-label="Navegar pelos exames"><button type="button" data-ux-scroll="productLabsMarkers">Buscar marcador</button>${selected?'<button type="button" data-ux-scroll="productLabsTrend">Gráfico e evolução</button><button type="button" data-ux-scroll="productLabsHistory">Histórico do marcador</button>':''}<button type="button" data-ux-scroll="productLabsCollection">Coletas completas</button></nav>
    ${selected?renderSelectedMarker(m):''}
    <section class="ltsSection ltsLabsMarkers" id="productLabsMarkers" data-lab-catalogue data-marker-count="${m.groups.length}" data-result-count="${m.rows.length}"><div class="ltsSectionHead"><div><h2>Todos os marcadores</h2></div></div>
      <p class="ltsLabCatalogueScope">${all?'Histórico completo':'Período selecionado'} · ${countLabel(m.groups.length,'marcador único','marcadores únicos')} · ${countLabel(m.rows.length,'resultado','resultados')}</p>
      ${searchField('productLabQuery',state.ui.productLabQuery,'Nome do marcador','Buscar em todos os marcadores')}
      <label class="ltsField ltsSourceSelect">Marcador · ${countLabel(m.matches.length,'encontrado','encontrados')}<select id="productLabMarkerSelect" data-depth-field="productLabMarkerSelect"><option value="">Selecione um marcador</option>${m.matches.map(g=>`<option value="${esc(g.key)}" ${g.key===selected?'selected':''}>${esc(g.label)} (${g.rows.length})</option>`).join('')}</select></label>
      <div class="ltsLabsMarkerRail">${shortcuts.map(g=>`<button type="button" data-lab-marker="${esc(g.key)}"><b>${esc(g.label)}</b><small>${g.rows.length} ${g.rows.length===1?'resultado':'resultados'}</small></button>`).join('')||(!m.matches.length?emptyCard('Nenhum marcador corresponde à busca. Apague a busca para ver todos.'):'')}</div>
      <p class="ltsDepthNote">Cada marcador aparece uma vez na lista. O número ao lado do nome indica quantos resultados foram registrados.</p>
    </section>

    ${selected?renderMarkerHistory(m):''}
    ${collectionOverview(m.rows,m.groups[0].identityConflicts)}


    <section class="ltsLabsTrust"><span>i</span><details><summary>Sobre estes dados</summary><p>O histórico preserva cada resultado. Curvas e diferenças usam somente números com leitura exata, no mesmo laboratório, unidade, método e referência registrados, em datas sem conflito. Notas, limites e coletas incompatíveis interrompem a comparação. Sem conversão automática, diagnóstico ou interpretação clínica.</p></details></section>
  </section>`;
}

function renderSelectedMarker(m){
  const group=m.item.group,c=m.cohort,comparison=labCohortComparison(c),first=comparison.first,last=comparison.last;
  const change=comparison.comparable?`${fmtDate(first.collection_date)} → ${fmtDate(last.collection_date)}: ${labDeltaText(comparison.delta,c.unit)}`:labComparisonText(comparison.comparisonReason);
  const latestValue=m.latest?labResultText(m.latest):m.latestRows.length===1?'Resultado com registros divergentes':`${m.latestRows.length} resultados na mesma data`;
  return `
    <section class="ltsLabsHero"><div class="ltsLabsHeroTop" tabindex="-1"><div><span>${esc(group.label)}</span><strong>${esc(latestValue)}</strong><small>${esc(m.lastDate?fmtDate(m.lastDate):'Data não informada')} · ${esc(c.origin||'Origem não informada')}</small></div><button type="button" class="ltsLabClose" data-lab-dismiss aria-label="Fechar marcador">×</button></div><div class="ltsLabsHeroContext"><div><span>Último resultado desta origem</span><b>${m.latest?'Resultado como aparece no laudo.':'Nenhum resultado foi escolhido automaticamente.'}</b></div><div><span>Referência registrada</span><b>${esc(m.latest?.reference_range||'Consulte o contexto de cada resultado no histórico.')}</b></div></div></section>
    <section class="ltsSection ltsLabsTrend" id="productLabsTrend"><div class="ltsSectionHead"><div><span>Evolução</span><h2 tabindex="-1">${esc(group.label)}</h2></div></div>
      <label class="ltsField ltsSourceSelect">Série · laboratório e unidade<select id="productLabCohort" data-depth-field="productLabCohort" aria-describedby="productLabSeriesContext">${m.item.cohorts.map((co,index)=>`<option value="${esc(co.key)}" ${co.key===c.key?'selected':''}>${esc(labSeriesChoice(co,index))}</option>`).join('')}</select></label>

      <div class="ltsLabsChart">${labPointChart(c,{label:group.label,selected:state.ui.productLabPoint})}</div>
            <div class="ltsHistoryContext ltsLabDelta"><b>Diferença na série selecionada</b><span>${esc(change)}</span>${comparison.comparable?'<small>Diferença numérica entre coletas; não é uma avaliação clínica.</small>':''}</div>

      <p class="ltsDepthNote">${countLabel(m.recent.length,'ponto exibido','pontos exibidos')} de ${countLabel(c.all.length,'resultado','resultados')} desta série. Os demais resultados permanecem no histórico, com suas notas, limites e referências originais. A janela usa o período de Exames; os intervalos do gráfico representam o tempo entre as coletas.${c.ambiguousDates.length?` ${c.ambiguousDates.length} data(s) com múltiplos resultados fica(m) fora da curva.`:''}</p>
    </section>`;
}

function renderMarkerHistory(m){
  return `
    <section class="ltsSection ltsLabsHistory" id="productLabsHistory"><div class="ltsSectionHead"><div><span>Consultar</span><h2 tabindex="-1">Histórico completo do marcador</h2></div><small>Todas as origens e unidades</small></div>${m.allRows.some(row=>row.original_pdf_status==='error')?'<p class="ltsDepthNote" role="status" data-lab-original-read-error>Os resultados estão disponíveis, mas os laudos originais não carregaram agora.</p>':''}<div class="ltsLabsHistoryList" data-lab-history-total="${m.history.total}">${m.history.rows.map(row=>`<article class="ltsLabsHistoryRow"><time>${esc(fmtDate(row.collection_date))}</time><div><b>${esc(labResultText(row))}</b><small>${esc(resultMeta(row))}</small>${row.biomarker&&row.biomarker!==m.item.group.label?`<small>Nome no laudo · ${esc(row.biomarker)}</small>`:''}${renderLabOriginalLink(row)}</div>${row.flag?`<span class="ltsRecordFlag" title="Sinalização transcrita da fonte">${esc(labFlagText(row.flag))}</span>`:''}</article>`).join('')}</div>${pager(m.history,'productLabPage')}</section>`;
}
