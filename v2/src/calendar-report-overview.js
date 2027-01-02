import {dayCoverage as rawCoverage} from './health-data-quality-view.js';
const dayCoverage=(...args)=>rawCoverage(...args).replace(/^(\d+)\/(\d+) dias/,'$1 de $2 dias');
import {esc,countLabel} from './core.js';
import {sourceDisplayLabel} from './source-display.js';

// Presentation only. Every number belongs to the existing calendar model.
// Charts retain gaps, recorded zero, source identity and closed-day eligibility.
const list=value=>Array.isArray(value)?value:[];
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const number=(value,digits=0)=>finite(value)?value.toLocaleString('pt-BR',{maximumFractionDigits:digits}):'—';
const date=day=>/^\d{4}-\d{2}-\d{2}$/.test(day||'')?day.split('-').reverse().join('/'):'Data não informada';
const short=day=>day?.slice(8,10)+'/'+day?.slice(5,7);
const names={energy:'Energia',protein:'Proteína',carbs:'Carboidratos',fat:'Gorduras',fiber:'Fibras',water:'Água',steps:'Passos',activeEnergy:'Calorias ativas',sleep:'Sono'};
const source=metric=>sourceDisplayLabel(metric?.source,list(metric?.sources));
const usable=metric=>metric&&!metric.coverageUnavailable&&metric.available!==false&&!['error','loading','unavailable'].includes(metric.availability)&&finite(metric.value);
const visibleMetric=metric=>metric&&!(metric.readError&&metric.coverageUnavailable);
const coverage=metric=>metric?.coverageUnavailable?'Cobertura indisponível':dayCoverage(metric?.count,metric?.expectedDays)+(metric?.readComplete===false?' · parcial':'');
const points=(metric,c)=>list(metric?.points).filter(p=>p.date>=c.bounds.start&&p.date<=c.bounds.closedEnd&&p.date<c.today&&p.eligible===true&&!p.open&&!p.ambiguous&&!p.knownPartial&&!p.excludeFromClosedMeans&&!p.reviewInvalid&&finite(p.value)&&p.value>=0);
const icon=(kind)=>`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${kind==='food'?'<path d="M7 3v7m-3-7v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-3 3-4 8 0 9v9m0-18v9"/>':kind==='training'?'<path d="M3 8v8m4-11v14m10-14v14m4-11v8M7 12h10"/>':'<path d="M12 3c-3 4-7 8-7 12a7 7 0 0 0 14 0c0-4-4-8-7-12Z"/>'}</svg>`;

function kpi(metric){
  if(!visibleMetric(metric))return '';
  const ok=usable(metric),value=ok?number(metric.value):metric?.readPending?'…':'—';
  return `<div class="ltsReportKpi" data-report-kpi="${esc(metric?.key||'missing')}"><span>${esc(names[metric?.key]||metric?.label||'Indicador')}</span><p><b>${value}</b>${ok?`<small>${esc(metric.unit)}/dia</small>`:''}</p><small>${ok?coverage(metric)+(metric.sourceSelectionMode==='explicit'?' · origem escolhida':''):metric?.coverageUnavailable?'Carregando':metric?.ambiguousDays||metric?.knownPartial?'Sem média':'Sem registro'}</small></div>`;
}
function graph(metric,c,{print=false,peak}={}){
  const observed=points(metric,c),days=c.bounds.closedDays;
  if(!observed.length||!days){
    const reason=metric?.coverageUnavailable?'Não foi possível carregar esta série.':!days?'O período ainda não tem dias encerrados.':'Sem dias completos para exibir nesta origem.';
    return `<div class="ltsReportPlotEmpty"><p>${reason}</p>${print?'<small>Lacunas não são zero.</small>':''}</div>`;
  }
  const maximum=Math.max(1,...observed.map(p=>p.value)),ceiling=Math.ceil(maximum/(maximum>1000?1000:maximum>100?100:maximum>10?10:1))*(maximum>1000?1000:maximum>100?100:maximum>10?10:1);
  const canvas=print?620:340,plotWidth=canvas-52;
  const x=day=>36+((Date.parse(day+'T12:00:00Z')-Date.parse(c.bounds.start+'T12:00:00Z'))/86400000+.5)*plotWidth/days;
  const y=value=>148-value/ceiling*112,width=Math.min(print?30:23,plotWidth/days*.62),mean=usable(metric)?metric.value:null;
  const tickGap=Math.ceil(days*42/plotWidth);
  const labels=Array.from({length:days},(_,i)=>new Date(Date.parse(c.bounds.start+'T12:00:00Z')+i*86400000).toISOString().slice(0,10)).filter((day,i)=>days<=7||i===0||i===days-1||i%7===0&&days-1-i>=tickGap);
  return `<figure class="ltsReportPlot"><svg viewBox="0 0 ${canvas} 180" role="img" aria-label="${esc(names[metric.key])} em ${esc(metric.unit)}, por dia. Escala de zero a ${number(ceiling)}. Média ${number(mean,1)}. Lacunas não são zero; datas e valores completos em Dados e origens.">${[0,.5,1].map(r=>`<g><path class="ltsReportGrid" d="M36 ${y(ceiling*r)}H${canvas-14}"/><text x="29" y="${y(ceiling*r)+4}" text-anchor="end">${number(ceiling*r)}</text></g>`).join('')}${finite(mean)?`<path class="ltsReportMean" d="M36 ${y(mean)}H${canvas-14}"/>`:''}${observed.map(p=>`<g data-report-plot-date="${esc(p.date)}"${peak===p.date?' data-peak':''}><title>${date(p.date)}: ${number(p.value,5)} ${esc(metric.unit)}</title>${p.value===0?`<circle cx="${x(p.date)}" cy="148" r="2.5"/>`:`<rect x="${x(p.date)-width/2}" y="${y(p.value)}" width="${width}" height="${148-y(p.value)}" rx="3"/>`}</g>`).join('')}${labels.map(day=>`<text class="ltsReportDateTick" x="${x(day)}" y="169" text-anchor="middle">${short(day)}</text>`).join('')}</svg><figcaption><span><i></i>Valor diário · ${esc(metric.unit)}</span>${finite(mean)?`<span><i class="mean"></i>Média ${number(mean,print||metric.key==='fiber'?1:0)}</span>`:''}</figcaption></figure>`;
}
function nutrition(model,{print=false,selected='energy'}={}){
  const metrics=['energy','protein','carbs','fat','fiber'].map(key=>model.metricsByKey[key]).filter(visibleMetric),metric=metrics.find(m=>m.key===selected)||metrics[0];
  if(!metric)return '';
  const recovery=!print&&!usable(metric)&&!metric.coverageUnavailable&&metric.otherSourcesWithData>0?`<p class="ltsReportSourceRecovery">Há registros em outra origem neste período. <button type="button" data-calendar-source-jump="${esc(metric.key)}">Escolher diário para este relatório</button></p>`:'';
  const header=print?`<header class="ltsReportPanelHeading"><div class="ltsReportDomainIcon">${icon('food')}</div><div><h3>Alimentação</h3><p>O registro de cada dia</p></div><span class="ltsReportCoverage">${coverage(metric)}</span></header><div class="ltsReportChartReading"><span>${esc(names[metric.key])} · média por dia com valor</span><p><b>${usable(metric)?number(metric.value,metric.key==='fiber'?1:0):'—'}</b><small>${esc(metric.unit)}</small></p></div>`:`<div class="ltsReportChartTabs" role="group" aria-label="Indicador do gráfico de alimentação">${metrics.map(m=>`<button type="button" data-calendar-chart="${m.key}" aria-pressed="${m.key===metric.key}" aria-label="${names[m.key]}">${({energy:'Energia',protein:'Prot.',carbs:'Carbo.',fat:'Gord.',fiber:'Fibras'})[m.key]}</button>`).join('')}</div>`;
  const caveat=metric.source?.status==='candidate'?' · origem adicional':metric.source?.status==='held'?' · origem com limitações':'';
  const context=`<p class="ltsReportChartSource">${esc(source(metric))}${!metric.readComplete?' · dados parciais':''}${caveat}</p><div class="ltsReportNutrients">${metrics.filter(m=>m.key!=='energy').map(m=>`<div><span>${names[m.key]}</span><b>${usable(m)?number(m.value,1)+' <small>'+esc(m.unit)+'</small>':'—'}</b><small>${coverage(m)}</small></div>`).join('')}</div><p class="ltsReportFootnote">Médias dos dias encerrados com valor. Não comprovam todas as refeições.</p>`;
  const range=list(model.highlights?.ranges).find(item=>item.key===metric.key);
  const unit=esc(metric.unit),digits=metric.key==='fiber'?1:0;
  const reading=!usable(metric)?'':range?.maximum.dates.length===1
    ?`Maior registro em ${short(range.maximum.dates[0])} · ${number(range.maximum.value,digits)} ${unit}`
    :range&&range.maximum.value===range.minimum.value
      ?`${number(metric.value,digits)} ${unit} em todos os dias registrados`
      :`Média de ${number(metric.value,digits)} ${unit} por dia registrado`;
  return `<section class="ltsReportNutrition ltsReportPanel" data-report-chart="${esc(metric.key)}" aria-label="Alimentação">
    ${header}
    ${!print&&reading?`<p class="ltsReportReading" aria-live="polite">${reading}</p>`:''}
    ${graph(metric,model.calendar,{print,peak:!print&&range?.maximum.dates.length===1?range.maximum.dates[0]:null})}${recovery}
    ${print?context:`<details class="ltsReportNutrientDetail" data-disclosure="calendar-nutrients"><summary>Origem e nutrientes <span>${coverage(metric)}${caveat}</span></summary>${context}</details>`}
  </section>`;
}
function insights(model){
  const ranges=list(model.highlights?.ranges),energy=ranges.find(r=>r.key==='energy'),fiber=ranges.find(r=>r.key==='fiber'),coincidence=model.highlights?.coincidence,water=model.metricsByKey.water;
  const items=[];
  if(energy&&energy.minimum.value!==energy.maximum.value)items.push({title:'A média esconde a variação',text:`Energia entre ${number(energy.minimum.value)} e ${number(energy.maximum.value)} kcal nos ${energy.count} dias com valor.`,detail:`Menor em ${energy.minimum.dates.map(short).join(', ')}; maior em ${energy.maximum.dates.map(short).join(', ')}.`});
  if(coincidence)items.push({title:'Dois extremos no mesmo dia',text:`Em ${short(coincidence.date)}, o maior registro de energia coincidiu com o menor de fibras: ${number(coincidence.fiber,1)} g.`,detail:'Mesma origem e mesmos dias comparados. Coincidência não estabelece causa.'});
  else if(fiber)items.push({title:'Fibras ao longo do período',text:fiber.minimum.value===fiber.maximum.value?`${number(fiber.minimum.value,1)} g nos ${fiber.count} dias com valor.`:`De ${number(fiber.minimum.value,1)} a ${number(fiber.maximum.value,1)} g nos ${fiber.count} dias com valor.`,detail:'Valores registrados; não indicam adequação alimentar.'});
  if(!usable(water)&&!water?.coverageUnavailable&&water?.lastReceivedDate)items.push({title:'Água sem média disponível',text:'Faltam dias encerrados com valores utilizáveis para esta leitura.',detail:water?.lastReceivedDate?`Último registro desta origem: ${date(water.lastReceivedDate)}. Ausência não é zero.`:'Ausência não é zero.'});
  if(!items.length)return '';
  return `<section class="ltsReportInsights"><h3>Vale observar</h3><div>${items.slice(0,3).map((item,i)=>`<article class="ltsReportInsight"><span class="ltsReportInsightIndex">0${i+1}</span><div><h4>${esc(item.title)}</h4><p>${esc(item.text)}</p><small>${esc(item.detail)}</small></div></article>`).join('')}</div></section>`;
}
function training(model){
  const t=model.training||{},groups=list(t.recordedGroups),maximum=Math.max(0,...groups.map(g=>finite(g.primary)?g.primary:0)),valid=t.setsAvailable&&!t.partial&&!t.detailsPartial&&groups.every(g=>finite(g.primary)&&g.primary>=0)&&maximum>0;
  const total=valid?groups.reduce((n,g)=>n+g.primary,0):null;
  const duration=finite(t.recordedMinutes)?`<p><b>${number(t.recordedMinutes)}</b><span>${t.recordedMinutes===1?'min registrado':'min registrados'}</span></p>`:'';
  return `<section class="ltsReportTraining ltsReportPanel"><header class="ltsReportPanelHeading"><div class="ltsReportDomainIcon">${icon('training')}</div><div><h3>Treinos</h3><p>Seu diário no período</p></div><a href="#treinos" data-route="treinos" data-return-route="analise" class="ltsReportAreaLink">Ver treinos <span aria-hidden="true">↗</span></a></header>${!t.available?'<p class="ltsReportFootnote">Não foi possível carregar o diário de treinos.</p>':!t.sessions?'<p class="ltsReportFootnote">Sem treino registrado no período.</p>':`<div class="ltsReportTrainingStats"><p><b>${number(t.sessions)}</b><span>${t.sessions===1?'sessão':'sessões'}</span></p>${duration}<p><b>${number(total)}</b><span>${total===1?'série principal':'séries principais'}</span></p></div>${valid?`<div class="ltsReportGroupChart" aria-label="Séries principais por grupo registrado">${groups.map(g=>`<div><span>${esc(g.label)}</span><svg viewBox="0 0 180 8" role="img" aria-label="${esc(g.label)}: ${countLabel(g.primary,'série principal','séries principais')}. Escala comum de 0 a ${maximum}."><rect class="ltsReportGroupTrack" width="180" height="8" rx="4"/><rect width="${180*g.primary/maximum}" height="8" rx="4"/></svg><b>${number(g.primary)}</b></div>`).join('')}</div>`:`<p class="ltsReportFootnote">${t.partial?'Há detalhes incompletos; contagens por grupo suspensas.':'Sem séries por grupo disponíveis nesta janela.'}</p>`}<p class="ltsReportFootnote">${t.durationCoverage?.sessions?countLabel(t.durationCoverage.sessions,'sessão','sessões')+' com duração.':'Sem duração registrada.'}${valid?' Séries incluem aquecimentos quando registrados. Prolongamentos separados nos detalhes.':''} Rótulos de grupo não estimam estímulo muscular.</p>`}</section>`;
}
function signals(model){
  const keys=['water','steps','activeEnergy','sleep'].filter(key=>visibleMetric(model.metricsByKey[key]));
  if(!keys.length)return '';
  return `<section class="ltsReportSignals" aria-label="Outros registros do período">${keys.map(key=>{const m=model.metricsByKey[key];return `<div data-report-signal="${key}"><span>${names[key]}</span><b>${usable(m)?number(m.value,key==='sleep'?1:0)+' <small>'+esc(m.unit)+'</small>':m?.coverageUnavailable?'Carregando':'Sem média'}</b><small>${coverage(m)}</small>${(key==='sleep'||m.sourceSelectionMode==='explicit')&&m.source?`<small>${esc(source(m))}</small>`:''}</div>`;}).join('')}</section>`;
}
export function renderCalendarOverview(model,{print=false,selected='energy',showSummary=true}={}){
  const t=model.training,showTraining=t?.status!=='error';
  const trainingKpi=showTraining?`<div class="ltsReportKpi" data-report-kpi="training"><span>Treinos</span><p><b>${t?.available&&t.sessions?number(t.sessions):'—'}</b>${t?.available&&t.sessions?`<small>${t.sessions===1?'sessão':'sessões'}</small>`:''}</p><small>${t?.partial?'Detalhes parciais':t?.available?t.sessions?'No período':'Sem registro':'Carregando'}</small></div>`:'';
  const kpis=kpi(model.metricsByKey.energy)+kpi(model.metricsByKey.protein)+trainingKpi;
  const overview=showSummary&&kpis?`<div class="ltsReportKpis">${kpis}</div>`:'';
  const chart=nutrition(model,{print,selected}),more=(showTraining?training(model):'')+insights(model);
  if(print)return `<div class="ltsReportOverview">${overview}<div class="ltsReportOverviewGrid">${chart}<div class="ltsReportTrainingColumn">${more}</div></div>${signals(model)}</div>`;
  return `<div class="ltsReportOverview">
    ${overview||chart?`<div class="ltsReportFocus">${overview}${chart}</div>`:''}
    ${signals(model)}
    ${more?`<details class="ltsReportExtra" data-disclosure="calendar-balance"><summary>${showTraining?'Treinos e destaques':'Destaques do período'}</summary>${more}</details>`:''}
  </div>`;
}
export function renderCalendarSummaryPrint(model){
  const c=model.calendar,range=`${date(c.bounds.start)} a ${date(c.bounds.end)}`;
  return `<article class="ltsCalendarReport ltsCalendarSummaryDocument"><header class="ltsReportPrintHeading"><p>LTS HEALTH · RELATÓRIO ${c.mode==='month'?'MENSAL':'SEMANAL'}</p><h2>${range}</h2><span>${c.mode==='week'?c.name+(c.partial?' · parcial':''):c.partial?'Em andamento · parcial':'Período encerrado'} · Preparado em ${date(c.today)}</span></header>${renderCalendarOverview(model,{print:true})}<section class="ltsReportPrintSources"><h3>Valores, cobertura e origens</h3><p>Médias por dia encerrado com valor; cada indicador mantém sua própria origem. Ausência não é zero.</p><table><thead><tr><th>Indicador</th><th>Média diária</th><th>Dias</th><th>Origem</th></tr></thead><tbody>${list(model.metrics).map(m=>`<tr><th>${esc(names[m.key]||m.label)}</th><td>${usable(m)?number(m.value,1)+' '+esc(m.unit):m.coverageUnavailable?'Não carregou':'Sem média'}</td><td>${coverage(m)}</td><td>${esc(source(m))}${!m.readComplete?' · leitura parcial':''}${m.source?.status==='candidate'?' · origem adicional':m.source?.status==='held'?' · com limitações':''}</td></tr>`).join('')}</tbody></table><p>Resumo descritivo, sem diagnóstico ou ajuste de conduta. Comparações, dias individuais, exames, protocolos e limites completos permanecem no aplicativo e na exportação “Dados completos”.</p></section><footer class="ltsCalendarPrintFooter">LTS Health · ${range} · Arquivo criado localmente. Nada é enviado automaticamente.</footer></article>`;
}
