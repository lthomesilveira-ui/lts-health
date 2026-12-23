import {weightAge} from './body-guidance.js';
import {evolutionBodyModel,renderEvolutionBodyChart} from './evolution-body-chart.js';
import {state,esc,fmtDate,fmtNum,num,workoutRows} from './core.js';
import {validDay,rowKey,errorCard,emptyCard} from './history-tools.js';
import {bodySourceLabel,localHealthDay} from './health-context.js';
import {exerciseDirectoryModel} from './training-history.js';

const metrics={weight_kg:['Peso','kg'],body_fat_pct:['Gordura corporal','%'],skeletal_muscle_mass_kg:['Músculo estimado','kg'],fat_mass_kg:['Gordura estimada','kg']};
export function descriptiveBodyPoints(rows,key,today=localHealthDay()){
 return rows.filter(r=>validDay(r.measured_at)&&validDay(r.measured_at)<=today&&num(r[key])!=null).map(r=>({date:validDay(r.measured_at),value:num(r[key]),cohort:null,context:bodySourceLabel(r)})).sort((a,b)=>a.date.localeCompare(b.date));
}
export function renderEvolutionOverview(){
 const body=state.data.body||[],workouts=workoutRows(),labs=state.data.labs||[],exercises=exerciseDirectoryModel();
 const metric=metrics[state.ui.evolutionOverviewMetric]?state.ui.evolutionOverviewMetric:'weight_kg',[label,unit]=metrics[metric];
 const points=descriptiveBodyPoints(body,metric),bodyFailed=state.domainStatus.body!=='ready',trainingFailed=['workouts','exercises','sets'].some(k=>state.domainStatus[k]!=='ready'),labFailed=state.domainStatus.labs!=='ready';
 const today=localHealthDay();
 const weights=bodyFailed?[]:descriptiveBodyPoints(body,'weight_kg',today).filter(p=>p.value>0);
 const last=weights.at(-1),age=weightAge(last?.date,today);
 const verdict=last?age.label+' · '+(weights.at(-2)?.date===last.date?'mais de um registro':fmtNum(last.value,1,2)+' kg')+' em '+fmtDate(last.date)+'.'
   :bodyFailed?'Peso indisponível nesta leitura.':'Ainda não há peso registrado.';
 const chart=evolutionBodyModel(body,metric,{period:state.ui.evolutionOverviewPeriod,selected:state.ui.evolutionOverviewPoint});
 return `<section class="ltsEvolutionOverview ltsCompositionV2"><header class="ltsPageHeader"><button class="ltsBack" data-route="hoje" data-route-back aria-label="Voltar">‹</button><div><h1 tabindex="-1">Evolução</h1><p data-weight-verdict>${esc(verdict)}</p>${age.stale?'<button class="weightEntry" data-entry="body">Atualizar peso ›</button>':''}</div></header>
 <section class="ltsSection ltsEvolutionBody"><div class="ltsEvolutionChartHeading"><h2>Composição corporal</h2><div class="ltsEvolutionPeriods" aria-label="Janela das medições">${[['6m','6 meses'],['12m','1 ano'],['all','Tudo']].map(([key,name])=>`<button id="evolution-period-${key}" data-evolution-period="${key}" aria-pressed="${chart.period===key}">${name}</button>`).join('')}</div></div><div class="ltsCompositionTabs">${Object.entries(metrics).map(([key,[name]])=>`<button id="evolution-metric-${key}" data-evolution-overview-metric="${key}" aria-pressed="${key===metric}" class="${key===metric?'active':''}">${esc(name)}</button>`).join('')}</div>${bodyFailed?errorCard(state.domainStatus.body==='error'?'Medições indisponíveis. Tente atualizar.':'Carregando medições…'):renderEvolutionBodyChart(chart,{label,unit})}<button class="ltsDepthLink" data-route="bio">Todas as métricas e medições ${bodyFailed?'':`(${body.length})`} ›</button></section>
 <div class="ltsEvolutionAccess"><button data-route="bio"><b>Composição corporal</b><span>${bodyFailed?(state.domainStatus.body==='error'?'Leitura indisponível':'Carregando medições'):`${body.length} medições preservadas`}</span></button><button data-evolution-training><b>Por exercício</b><span>${trainingFailed?(['workouts','exercises','sets'].some(k=>state.domainStatus[k]==='error')?'Leitura indisponível':'Carregando sessões'):`${exercises.length} exercícios · ${workouts.length} sessões`}</span></button><button data-route="saude"><b>Exames</b><span>${labFailed?(state.domainStatus.labs==='error'?'Leitura indisponível':'Carregando exames'):`${labs.length} resultados preservados`}</span></button></div>
 <section class="ltsSection"><div class="ltsSectionHead"><div><h2>Seus exercícios</h2></div></div>${trainingFailed?errorCard('As sessões ou séries não carregaram por completo.'):`<div class="ltsWorkoutList">${exercises.slice(0,6).map(g=>`<button data-evolution-exercise="${esc(g.entry?.exercise.source_record_id||'')}" ${g.entry?'':'disabled'}><span><b>${esc(g.label)}</b><small>${g.occurrences.length} registros · ${g.setCount} séries</small></span><em>Ver séries ›</em></button>`).join('')||emptyCard('Nenhum exercício nomeado disponível.')}</div>`}<button class="ltsDepthLink" data-evolution-training>Buscar exercício</button><details class="ltsEvolutionLimits"><summary>Sobre as comparações de treino</summary><p>As séries originais continuam visíveis quando equipamento, técnica ou esforço não permitem comparar. Cargas isoladas não comprovam ganho de força.</p></details></section>
 <section class="ltsSection"><h2>Exames ao longo do tempo</h2><button class="ltsDepthLink" data-route="saude">Escolher marcador e ver gráfico ›</button><button class="ltsDepthLink" data-route="analise">Relatórios por semana e mês ›</button></section></section>`;
}
