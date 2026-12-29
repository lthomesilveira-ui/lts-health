import {nutritionWaterCard} from './week-view.js';
import {renderNutritionVerdict,weekNotes} from './nutrition-verdict.js';
import {dailyDecision} from './progress-home.js';
import {diaryReadings} from './week-model.js';
import {mealSlot} from './meal-blocks-model.js';
import {mealJournal,mealActionButton,blockMacros} from './native-meal.js';
import {quickMarkup,slots} from '../meal-pilot/meal-fast.js';
import {diaryHydration} from './diary-hydration.js';
import {state,esc,fmtNum,fmtDate,num,norm} from './core.js';
import {homeCockpitModel,nutritionPanel,waterPanel} from './home-cockpit.js';
import {renderGoals,goalForDate,dailyReferences} from './personal-goals.js';
import {nutritionPlanComparison} from './nutrition-plan-comparison.js';
import {renderNutritionPlanComparison} from './nutrition-plan-view.js';
import {nutritionArchiveModel,nutritionArchiveSourceLabel} from './nutrition-archive.js';
import {sourceDisplayLabel,sourceDisplayNote} from './source-display.js';
import {waterSourceReview,originalMyFitnessPalWater,latestIPhoneWaterDate} from './water-source-review.js';

const v=(n,unit)=>num(n)==null?'Não informado':`${fmtNum(n,0)} ${unit}`;
const referenceValue=(value,unit)=>`${fmtNum(value,0,1)} ${unit}`;
const originalValue=(value,unit)=>value==null||!['string','number'].includes(typeof value)||String(value).trim()===''?'Não informado':`${esc(String(value))} ${esc(unit)}`;

function waterHistoryBySource(data, status) {
  if (status.sourceMetrics !== 'ready') return '';
  const rows = waterSourceReview(data.sourceMetrics);
  const originals = (data.sourceMetrics || []).filter(originalMyFitnessPalWater);
  const days = new Set(originals.map(row => row.metric_date)).size;
  const latest = originals.reduce((last,row) => !last || row.metric_date > last.metric_date ? row : last, null);
  const archive = latest ? `<p class="ltsWaterArchiveSummary">O arquivo do MyFitnessPal tem água em <b>${fmtNum(days,0)} ${days === 1 ? 'dia' : 'dias'}</b>. Último registro em ${fmtDate(latest.metric_date)} · <b>${fmtNum(latest.value,0)} mL</b>. Esta importação atualiza o histórico.</p>` : '';
  const iphoneDay = latestIPhoneWaterDate(data.sourceMetrics);
  if (!archive && !iphoneDay && !rows.length) return '';
  const receipt = iphoneDay ? `O registro de água mais recente recebido do iPhone é de <b>${fmtDate(iphoneDay)}</b>.` : 'Ainda não há registro de água recebido do iPhone.';
  const summary = `<header><h2>Histórico de água por origem</h2></header>${archive}<p>${receipt}</p>`;
  if (!rows.length) return `<section class="ltsCockpitPanel" aria-label="Histórico de água por origem">${summary}</section>`;
  const quantities = values => values.length ? values.map(value => fmtNum(value, 0)).join(' / ') : 'Sem registro';
  const divergent = rows.filter(row => row.conflict);
  const note = divergent.length
    ? `Os totais de ${divergent.map(row => fmtDate(row.date)).join(', ')} diferem por origem. Esses dias ficam fora das médias de água.`
    : 'Cada coluna preserva o valor recebido daquela origem.';
  const lines = rows.map(row => {
    const entries = row.events.map(amount => `<tr><td colspan="3">Lançamento do app Google em ${fmtDate(row.date)} · ${fmtNum(amount, 0)} mL</td></tr>`).join('');
    return `<tr><th scope="row">${fmtDate(row.date)}${row.original ? `<small>Original MyFitnessPal · ${quantities(row.original)} mL</small>` : ''}${row.conflict ? '<small>Totais diferentes</small>' : ''}</th><td>${quantities(row.mfp)}</td><td>${quantities(row.iphone)}</td></tr>${entries}`;
  }).join('');
  return `<section class="ltsCockpitPanel" aria-label="Histórico de água por origem">${summary}<p>${note}</p><details data-disclosure="water-source-history"><summary>Comparar registros de ${rows.length} ${rows.length === 1 ? 'dia' : 'dias'}</summary><div class="ltsEvolutionTableWrap"><table class="ltsEvolutionTable ltsWaterSourceTable"><caption>Totais diários em mL. Cada coluna tem uma origem e os valores podem ser parciais.</caption><thead><tr><th scope="col">Data</th><th scope="col">MyFitnessPal no Google</th><th scope="col">Recebido do iPhone</th></tr></thead><tbody>${lines}</tbody></table></div></details></section>`;
}

const archiveFields=[['calories_kcal','Energia','kcal'],['protein_g','Proteína','g'],['carbs_g','Carboidratos','g'],['fat_g','Gorduras','g'],['fiber_g','Fibra','g']];
const monthLabel=date=>new Intl.DateTimeFormat('pt-BR',{month:'long',timeZone:'UTC'}).format(new Date(`${date}-01T12:00:00Z`));
const archiveOpen=(source,date,label)=>date?`<button type="button" data-nutrition-archive-open="${esc(source.key)}" data-nutrition-archive-date="${date}">${esc(label)}</button>`:'';
function archiveOptions(values,selected,label=value=>value){
  return `${selected&&!values.includes(selected)?`<option value="${esc(selected)}" selected disabled>${esc(label(selected))} · sem registro</option>`:''}${values.map(value=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(label(value))}</option>`).join('')}`;
}
function renderArchiveControls(a){
  const source=a.source;
  return `<section class="ltsCockpitPanel ltsNutritionArchive" aria-label="Histórico alimentar salvo">${a.unavailable.length?`<p role="status">Parte do histórico não carregou. Tente atualizar para consultar ${a.unavailable.map(key=>({nutrition:'o diário alimentar',sourceMetrics:'os registros sincronizados',meals:'as refeições'})[key]).join(', ')}.</p>`:''}<label class="ltsEvolutionSource">Diário<select id="nutritionArchiveSource" data-nutrition-archive-field="source">${!source?`<option value="" selected disabled>${a.requestedSource?'Diário escolhido indisponível':'Nenhum diário disponível'}</option>`:''}${a.sources.map(item=>`<option value="${esc(item.key)}" ${item.key===source?.key?'selected':''}>${esc(nutritionArchiveSourceLabel(item,a.sources))} · ${item.dates.length} dias</option>`).join('')}</select></label>${source?`<p class="ltsNutritionArchiveCoverage">${esc(nutritionArchiveSourceLabel(source,a.sources))} · ${source.dates.length} dias com registros · ${fmtDate(a.firstDate)} a ${fmtDate(a.lastDate)}.</p>`:''}<div class="ltsNutritionArchiveControls"><label class="ltsEvolutionSource">Ano<select id="nutritionArchiveYear" data-nutrition-archive-field="year" ${a.years.length?'':'disabled'}>${archiveOptions(a.years,a.year)}</select></label><label class="ltsEvolutionSource">Mês<select id="nutritionArchiveMonth" aria-label="Mês do histórico alimentar de ${esc(a.year)}" data-nutrition-archive-field="month" ${a.months.length?'':'disabled'}>${archiveOptions(a.months,a.month,monthLabel)}</select></label><label class="ltsEvolutionSource">Dia registrado<select id="nutritionDateProduct" data-nutrition-archive-field="date" ${a.dates.length?'':'disabled'}>${archiveOptions(a.dates,a.date,fmtDate)}</select></label><label class="ltsEvolutionSource">Ir para uma data<input id="nutritionArchiveDate" data-nutrition-archive-field="date" type="date" max="${a.today}" value="${a.date||''}"></label></div>${source?`<div class="ltsNutritionArchiveActions">${archiveOpen(source,a.firstDate,'Primeiro dia deste diário')}${archiveOpen(source,a.lastDate,'Último dia deste diário')}<button type="button" data-report-section="nutritionArchiveDiary">Abrir diário selecionado</button></div>`:''}<details data-disclosure="nutrition-archive-origins"><summary>Diários disponíveis</summary><p>Cada diário é consultado separadamente. Mudar o diário mantém a data escolhida; registros de outras versões não são somados.</p>${a.sources.map(item=>`<p><b>${esc(nutritionArchiveSourceLabel(item,a.sources))}</b><br>${esc(sourceDisplayNote(item))}<br>${item.dates.length} dias · ${fmtDate(item.dates[0])} a ${fmtDate(item.dates.at(-1))} ${archiveOpen(item,item.dates[0],'Abrir primeiro registro')}</p>`).join('')||'<p>Nenhum diário está disponível agora.</p>'}</details></section>`;
}
// Keep the source identity selected in the archive. Preserve meal names and
// notes verbatim. Only a native slot, never the food name, determines its group.
function archiveMealBlocks(rows){
  const groups=new Map();
  for(const row of rows){
    const native=String(row.source_record_id||'').startsWith('native-meal:');
    const key=native?(row.meal_slot||'unspecified'):mealSlot(row.meal_name)||'other';
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  return [...Object.keys(slots),'unspecified','other'].map(key=>{
    const list=groups.get(key);
    if(!list)return '';
    const label=slots[key]||'Sem categoria';
    const showSubtotal=list.length>1&&list.every(r=>String(r.source_record_id||'').startsWith('native-meal:'))&&
      new Set(list.map(r=>r.source_record_id)).size===list.length;
    const subtotal=showSubtotal?['calories_kcal','protein_g','carbs_g','fat_g'].map(field=>
      list.every(r=>num(r[field])!=null)?list.reduce((s,r)=>s+num(r[field]),0):null):null;
    const heading=list.length===1&&list[0].meal_name===label?'':`<h4>${esc(label)}${subtotal?'<span>'+v(subtotal[0],'kcal')+'</span>':''}</h4>`;
    return `<div class="mbHistory" role="group" aria-label="${esc(label)}" data-archive-slot="${key}">${heading}
      ${subtotal?blockMacros({protein:subtotal[1],carbs:subtotal[2],fat:subtotal[3]}):''}
      ${list.map(row=>`<article><b>${esc(row.meal_name||'Refeição')}</b><p>${v(row.calories_kcal,'kcal')} · ${v(row.protein_g,'g proteína')} · ${v(row.carbs_g,'g carboidratos')} · ${v(row.fat_g,'g gorduras')}</p>${row.record_status==='quarantined'?'<p>Este registro precisa de conferência; o valor original está mantido.</p>':''}${row.notes?`<p>${esc(row.notes)}</p>`:''}</article>`).join('')}</div>`;
  }).join('');
}
function renderArchiveDiary(a,goals){
  const food=a.food,goal=goalForDate(goals,a.date);
  const header=`<p class="ltsNutritionDiaryContext">${a.date?fmtDate(a.date):'Escolha um dia'} · ${a.source?esc(nutritionArchiveSourceLabel(a.source,a.sources)):'Diário alimentar'}.</p>`;
  const warning=!a.source?(a.requestedSource?'<p role="status">Não foi possível abrir o diário escolhido. Sua escolha foi preservada; tente atualizar ou escolha outro diário.</p>':a.unavailable.length?'<p role="status">O histórico alimentar não carregou. Tente atualizar.</p>':'<p>Ainda não há um diário alimentar para consultar.</p>'):!a.hasDate?`<p role="status">Sem registro de alimentação em ${fmtDate(a.date)} neste diário. A data escolhida foi preservada.</p>`:'';
  const alternate=a.otherSources.length?`<p>Há outros diários para esta data. Escolha qual consultar: ${a.otherSources.map(source=>archiveOpen(source,a.date,nutritionArchiveSourceLabel(source,a.sources))).join(' ')}</p>`:'';
  const metrics=food?`<div class="ltsNutritionDiaryMetrics">${archiveFields.map(([key,label,unit])=>`<article><span>${label}</span><b>${v(food[key],unit)}</b>${num(goal?.[key])>0?`<small>Meta vigente: ${referenceValue(goal[key],unit)}</small>`:''}</article>`).join('')}</div>${food.knownPartial?'<p>Este diário está incompleto e fica fora das médias e comparações.</p>':a.date===a.today?'<p>Diário em andamento; fica fora das médias e comparações.</p>':''}`:a.hasDate?'<p>Não há um único total disponível para este dia. As refeições abaixo não são somadas para formar um total.</p>':'';
  const conflicts=a.duplicates.length?'<p role="status">Há totais repetidos ou conflitantes para este dia. Eles ficam fora das médias; você pode conferir cada valor abaixo.</p>':'';
  const raw=a.dailyRecords.length>1?`<details data-disclosure="nutrition-archive-raw"><summary>Conferir os totais deste dia</summary>${a.dailyRecords.map(row=>`<p>${archiveFields.map(([key,label,unit])=>`${label}: ${originalValue(row[key],unit)}`).join(' · ')}${row.source_file?` · ${esc(row.source_file)}`:''}</p>`).join('')}</details>`:a.duplicates.length&&a.metricRecords.length?`<details data-disclosure="nutrition-archive-raw"><summary>Conferir os valores deste dia</summary>${a.metricRecords.map(row=>`<p>${esc(({dietary_energy_kcal:'Energia',dietary_protein_g:'Proteína',dietary_carbohydrates_g:'Carboidratos',dietary_carbs_g:'Carboidratos',dietary_fat_g:'Gorduras',dietary_fiber_g:'Fibra'})[row.metric_type]||row.metric_type)}: ${esc(row.value??'Não informado')} ${esc(row.unit||'')}${row.source_file?` · ${esc(row.source_file)}`:''}</p>`).join('')}</details>`:'';
  const meals=a.meals.length?`<div class="ltsNutritionMeals">${archiveMealBlocks(a.meals)}</div><p>Refeições deste diário e desta data. Entradas repetidas não são somadas.</p>`:`<p>${a.unavailable.includes('meals')?'Não foi possível carregar as refeições. Tente atualizar.':'Não há detalhes das refeições neste diário para esta data.'}</p>`;
  return `${header}${warning}${alternate}${metrics}${conflicts}${raw}<h3>Refeições desse dia</h3>${meals}<details data-disclosure="nutrition-diary-about"><summary>Sobre estes dados</summary><p>Consulta de um dia, independente da janela de médias acima. ${esc(sourceDisplayNote(a.source))}</p><p>Dias sem registro não são consumo zero. Um total diário não confirma que todas as refeições foram registradas.</p></details>`;
}

// Keep the historical diary and its selected period independent from the
// seven closed days. Read the latter through the same resolver as Hoje.
function closedWeekSummary(week){
  const readings=[['energy','Energia','kcal'],['protein','Proteína','g'],['water','Água','mL']].map(([key,label,unit])=>{
    const m=week.metrics[key];
    if(m.value==null&&m.incomplete)return '';
    const hasPending=m.points.some(point=>point.ambiguous||point.mealPending||point.needsReview);
    const result=m.value!=null?`${v(m.value,unit)} (${m.count}/${week.bounds.days} dias)`
      :hasPending?'aguarda conferência':m.points.some(point=>point.partial)?'só registros parciais':'sem registro';
    return `<span data-week-intake="${key}">${label} <b>${result}</b>${m.incomplete?' · parcial':''}</span>`;
  }).filter(Boolean);
  if(!readings.length)return '';
  return `<p data-nutrition-week><b>Últimos 7 dias encerrados</b> · ${fmtDate(week.bounds.start)} a ${fmtDate(week.bounds.end)}<br>Médias diárias · ${readings.join(' · ')}</p>`;
}

function personalReferences(goal){
  if(!goal)return '';
  const values=[['calories_kcal','kcal'],['protein_g','g de proteína'],['water_ml','mL de água']]
    .filter(([key])=>num(goal[key])>0).map(([key,unit])=>referenceValue(goal[key],unit));
  return values.length?`<p data-intake-targets><b>Referências diárias desde ${fmtDate(goal.effective_from)}</b> · ${values.join(' · ')}</p>`:'';
}

function historicalIntake(period,week,controls){
  const c=homeCockpitModel(state.data,state.domainStatus,period,state.ui,week.today),n=c.r.nutrition;
  const comparisons=c.evo.insights.nutrition.rows.filter(r=>r.comparable);
  const contrast=comparisons.length?`<section class="ltsCockpitPanel"><header><h2>Alimentação e dias de treino</h2></header><div class="ltsNutritionDiaryMetrics">${comparisons.map(r=>`<article><span>${esc(r.label)}</span><b>${v(r.withMean,r.unit)}</b><small>Nos dias com treino registrado</small><b>${v(r.withoutMean,r.unit)}</b><small>Nos dias sem treino registrado</small></article>`).join('')}</div><p>Mesma origem alimentar; ${esc(sourceDisplayLabel(n.source,n.sources))}. Comparações de dias encerrados, com ao menos 5 valores por grupo. Descrevem o registro; não provam efeito do treino nem adequação do plano.</p></section>`:'';
  const latestWater=c.evo.latestWater,w=c.r.water;
  const nutrients=[['Proteína','protein_g','g'],['Energia','calories_kcal','kcal']].map(([label,key,unit])=>{
    const count=n.counts?.[key]||0,mean=count>=5,food=n.rows.findLast(row=>num(row[key])!=null);
    return {label,unit,mean,amount:mean?n.means[key]:food?.[key],
      caption:mean?`Média de ${count} dias`:food&&num(food[key])!=null?`${food.knownPartial?'Diário parcial':'Último diário'} · ${fmtDate(food.date)}`:'Sem registro no período'};
  });
  const historicalWater=!latestWater&&w.available?diaryHydration(state.data,state.domainStatus).rows.filter(row=>row.date<c.m.current.start&&(!state.ui.reviewWaterSource||norm(row.source)===state.ui.reviewWaterSource)).sort((a,b)=>b.date.localeCompare(a.date))[0]:null;
  const water={label:w.partial?'Água · parcial':'Água',unit:'mL',amount:c.evo.waterMean??latestWater?.value,
    caption:c.evo.waterMean!=null?`Média de ${w.closedRows.length} dias · último registro em ${fmtDate(latestWater.date)}`:latestWater?`Último registro · ${fmtDate(latestWater.date)}`:historicalWater?`Último registro em ${fmtDate(historicalWater.date)} · ${sourceDisplayLabel(historicalWater.source)}`:'Sem registro no período'};
  const nutrition=n.available?nutritionPanel(c,{inlineDetails:true})
    :'<button type="button" data-home-refresh aria-label="Atualizar Consumo e plano alimentar">Tentar carregar a alimentação</button>';
  const hydration=w.available?waterPanel(c,{inlineDetails:true})
    :'<button type="button" data-home-refresh aria-label="Atualizar Água consumida">Tentar carregar a água</button>';
  const visibleIntake=[...(w.available?[water]:[]),...(n.available?nutrients:[])];
  const averages=nutrients.filter(r=>n.available&&r.mean&&r.amount!=null).map(r=>r.label.toLowerCase());
  if(w.available&&c.evo.waterMean!=null)averages.push('água');
  const insight=averages.length?'Há registros suficientes para calcular '+(averages.length===1?'a média':'as médias')+' de '+new Intl.ListFormat('pt-BR').format(averages)+'.':
    !n.available&&!w.available?'Não foi possível carregar o período.':
    visibleIntake.some(r=>r.amount!=null)?'Há registros isolados, sem base para uma média.':'Ainda não há registros neste período.';
  const intake=`<h2 data-week-verdict>${esc(insight)}</h2>${controls}<section class="nutritionIntake" aria-label="Consumo no período">${visibleIntake.length?`<p>${fmtDate(c.m.current.start)} a ${fmtDate(c.m.current.end)}</p><dl>${visibleIntake.map(item=>`<div><dt>${esc(item.label)}</dt><dd>${num(item.amount)==null?'—':v(item.amount,item.unit)}<small>${esc(item.caption)}</small></dd></div>`).join('')}</dl>`:''}</section>`;
  const panels=consult('period','Consumo e fontes do período',`<div class="ltsCockpitGrid nutrition">${nutrition}${hydration}</div>`)+
    consult('compare-week','Semana e referências',closedWeekSummary(week)+personalReferences(c.evo.currentGoal));
  const diagnostics=`<div class="ltsEvolutionDiagnostics"><p>Diário usado nas médias: ${esc(sourceDisplayLabel(n.source,n.sources))}. Último diário: ${n.rows.length?fmtDate(n.rows.at(-1).date):'nenhum'}. Dias ausentes não representam consumo zero. Dias com totais repetidos ou conflitantes ficam fora das comparações.</p><p>A água mostra o consumo registrado em cada data. Uma atualização não confirma que a sincronização continuará automaticamente.</p><button data-route="dados">Conferir integrações ↗</button></div>`;
  return {intake,panels,contrast,diagnostics};
}

const consult=(name,label,html,open=false)=>html?`<details class="nvConsult" data-disclosure="nutrition-${name}"${open?' open':''}><summary>${label}</summary>${html}</details>`:'';

export function renderProductNutrition(){
  const period=state.ui.nutritionPeriod||'7';
  const week=diaryReadings(state.data,state.domainStatus);
  const goals=state.domainStatus.goals==='ready'?state.data.goals||[]:[];
  const comparisonPeriod=state.ui.nutritionPlanPeriod||'7';
  const planUi={...state.ui,dashboardCalendar:undefined,dashboardMode:'period',dashboardPeriod:comparisonPeriod};
  const plan=nutritionPlanComparison(state.data,state.domainStatus,planUi,week.today,week.metrics);
  const nutritionPlan=plan.plan?`<label class="nutritionPlanSource">Janela do comparativo<select id="nutritionPlanPeriodProduct" data-nutrition-plan-period>${[['7','Últimos 7 dias encerrados'],['30','30 dias'],['60','60 dias'],['90','90 dias'],['6m','6 meses'],['1y','1 ano']].map(([value,label])=>`<option value="${value}" ${value===comparisonPeriod?'selected':''}>${label}</option>`).join('')}</select></label>`+renderNutritionPlanComparison(plan,{expanded:true}):'';
  const archive=nutritionArchiveModel(state.data,state.domainStatus,state.ui,week.today);
  const diary=renderArchiveDiary(archive,goals);
  // Enter through Timeline or the source links with the selected diary open.
  // Subsequent updates retain the disclosure state through the shared shell.
  const openDiary=Boolean(state.ui.nutritionDate&&!globalThis.document?.querySelector?.('.ltsNutritionProduct'));
  const history=renderArchiveControls(archive)+`<section id="nutritionArchiveDiary" class="ltsCockpitPanel ltsNutritionDiary"><header><h2>Diário alimentar selecionado</h2></header>${diary}</section>`;
  const controls=`<div class="ltsCockpitWindow"><div class="ltsHomePeriod" role="group" aria-label="Janela de análise">${[['7','7 dias'],['30','30 dias'],['90','90 dias'],['365','1 ano'],['all','Histórico']].map(([key,label])=>`<button type="button" data-nutrition-window data-period="${key}" aria-pressed="${period===key}">${label}</button>`).join('')}</div></div>`;
  const {intake,panels='',contrast='',diagnostics=''}=period==='7'
    ?{intake:renderNutritionVerdict(week,goals,state.domainStatus,plan.plan,controls)}
    :historicalIntake(period,week,controls);
  const store={data:state.data,status:state.domainStatus};
  const points={energy:week.metrics.energy.today,protein:week.metrics.protein.today};
  const refs=dailyReferences(store,week.today),decision=dailyDecision(store,week,refs);
  const imported=points.energy?.mealMerged?points.energy.mealSlots||[]:[];
  const journalNote=points.energy?.mealMerged?'No mesmo tipo de refeição, vale o lançamento do LTS.'+
    (imported.length?' Do MyFitnessPal entram '+esc(imported.join(', '))+'.':''):
    'O total soma as refeições registradas. Se os diários se sobrepõem, o mesmo lançamento entra uma vez.';
  const daySources=[...new Set([points.energy,points.protein,week.metrics.water.today]
    .map(p=>p?.source).filter(Boolean).map(s=>sourceDisplayLabel(s)))];
  const note=daySources.length?'<p>Registros de hoje · '+esc(daySources.join(', '))+'</p>':'';
  const preview=decision.key&&refs.sources?.[decision.key==='protein'?'protein_g':'calories_kcal']?.preview;
  const trends=`<details class="nvConsult nvTrends" data-disclosure="nutrition-trends" data-nutrition-week>
    <summary>Médias por período</summary>${intake}${panels}${consult('training','Alimentação e treino',contrast)}
  </details>`;
  return `<section class="ltsHomeV2 ltsHomeReference ltsEvolutionHome ltsNutritionProduct">
  <header class="ltsCockpitHeading"><div><h1>Nutrição</h1></div>${mealActionButton(store,'Foto ou código')}</header>
  <div class="dayFoodAction"><h2 data-nutrition-verdict>${esc(decision.text)}${preview?'<small>Plano a confirmar</small>':''}</h2></div>
  ${quickMarkup()}
  ${nutritionWaterCard(week,refs)}
  ${mealJournal(store,week.today,points,true,true)}
  <div class="nvDetails">
    ${trends}
    ${consult('archive','Histórico alimentar',history,openDiary)}
    ${consult('document','Plano alimentar',nutritionPlan)}
    ${renderGoals()}
    <details class="nvConsult" data-disclosure="nutrition-about" data-reading-about><summary>Sobre estes dados</summary>
      ${note}<p>${journalNote}</p>
      ${weekNotes(week,goals,state.domainStatus,plan.plan)}
      ${diagnostics}
      ${consult('water-history','Histórico de água',waterHistoryBySource(state.data,state.domainStatus))}
    </details>
  </div></section>`;
}
