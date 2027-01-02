import {foodInsights} from './insight-food.js';
import {progressInsights} from './insight-view.js';
import {progressSummary} from './progress-insights.js';
import {currentGoal} from './progress-goal.js';
import {weightAge} from './body-guidance.js';
import {evolutionBodyModel,renderEvolutionBodyChart} from './evolution-body-chart.js';
import {state,esc,fmtDate,fmtNum,num} from './core.js';
import {validDay,rowKey,errorCard} from './history-tools.js';
import {bodySourceLabel,localHealthDay} from './health-context.js';

const metrics={weight_kg:['Peso','kg'],body_fat_pct:['Gordura corporal','%'],skeletal_muscle_mass_kg:['Músculo estimado','kg'],fat_mass_kg:['Gordura estimada','kg']};
export function descriptiveBodyPoints(rows,key,today=localHealthDay()){
 return rows.filter(r=>validDay(r.measured_at)&&validDay(r.measured_at)<=today&&num(r[key])!=null).map(r=>({date:validDay(r.measured_at),value:num(r[key]),cohort:null,context:bodySourceLabel(r)})).sort((a,b)=>a.date.localeCompare(b.date));
}
export function renderEvolutionOverview(){
 const body=state.data.body||[],labs=state.data.labs||[];
 const metric=metrics[state.ui.evolutionOverviewMetric]?state.ui.evolutionOverviewMetric:'weight_kg',[label,unit]=metrics[metric];
 const points=descriptiveBodyPoints(body,metric),bodyFailed=state.domainStatus.body!=='ready',trainingFailed=['workouts','exercises','sets'].some(k=>state.domainStatus[k]!=='ready'),labFailed=state.domainStatus.labs!=='ready';
 const today=localHealthDay();
 const food=foodInsights(state.data,state.domainStatus,today);
 const weights=bodyFailed?[]:descriptiveBodyPoints(body,'weight_kg',today).filter(p=>p.value>0);
 const last=weights.at(-1),age=weightAge(last?.date,today);
 const verdict=last?age.label+' · '+fmtDate(last.date)+(weights.at(-2)?.date===last.date?' · mais de um registro':'')
   :bodyFailed?'Peso indisponível nesta leitura.':'Ainda não há peso registrado.';
 const chart=evolutionBodyModel(body,metric,{period:state.ui.evolutionOverviewPeriod,selected:state.ui.evolutionOverviewPoint});
 const short={weight_kg:'Peso',body_fat_pct:'Gordura (%)',skeletal_muscle_mass_kg:'Músculo',fat_mass_kg:'Gordura (kg)'};
 return `<section class="ltsEvolutionOverview ltsCompositionV2 bodyVisual">
 <header class="ltsPageHeader"><h1 tabindex="-1">Progresso</h1>${age.stale?'<button class="weightEntry" data-entry="body">Atualizar peso</button>':''}</header>
 ${progressSummary(today,food.find(i=>i.monthComparison)?.monthComparison)}
 ${progressInsights(today,food)}
 <div class="pgMeasurements"><p data-weight-verdict>${esc(verdict)}</p>
 <button data-route="bio">Medições e fotos ›</button></div>
 <section class="ltsSection ltsEvolutionBody">
   <div class="ltsCompositionTabs" role="group" aria-label="Métrica de composição">${Object.entries(metrics).map(([key,[name,u]])=>`<button id="evolution-metric-${key}" data-evolution-overview-metric="${key}" aria-label="${esc(name)} · ${esc(u)}" aria-pressed="${key===metric}" class="${key===metric?'active':''}">${short[key]}</button>`).join('')}</div>
   <div class="bodySurface">
     ${bodyFailed?errorCard(state.domainStatus.body==='error'?'Medições indisponíveis. Tente atualizar.':'Carregando medições…'):renderEvolutionBodyChart(chart,{label,unit,band:currentGoal()?.bands[metric]})}
     <div class="ltsEvolutionPeriods" role="group" aria-label="Janela das medições">${[['6m','6 meses'],['12m','1 ano'],['all','Tudo']].map(([key,name])=>`<button id="evolution-period-${key}" data-evolution-period="${key}" aria-pressed="${chart.period===key}">${name}</button>`).join('')}</div>
   </div>
 </section>
 <div class="ltsEvolutionAccess">
   <button data-route="analise"><b>Relatórios</b><span>Ver período</span></button>
   <button data-route="saude"><b>Exames</b><span>${labFailed?(state.domainStatus.labs==='error'?'Leitura indisponível':'Carregando exames…'):labs.length?'Ver última coleta':'Sem exames'}</span></button>
  
 </div>
 <section class="ltsSection ltsExerciseAccess"><h2>Treinos</h2>
 ${trainingFailed?errorCard('As sessões ou séries não carregaram por completo.'):''}
 <button class="ltsDepthLink" data-evolution-training>Ver todos os registros ›</button>
 </section><details data-reading-about data-disclosure="progress-about"><summary>Sobre estes dados</summary></details><button class="ltsBack" data-route="hoje" data-route-back aria-label="Voltar">‹ Voltar</button></section>`;
}
