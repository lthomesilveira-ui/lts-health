import {nutritionWaterCard} from './week-view.js';
import {dailyDecision} from './progress-home.js';
import {diaryReadings} from './week-model.js';
import {mealSlot} from './meal-blocks-model.js';
import {mealJournal,mealActionButton,blockMacros} from './native-meal.js';
import {quickMarkup,slots} from '../meal-pilot/meal-fast.js';
import {state,esc,fmtNum,fmtDate,num} from './core.js';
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
  const quantities = values => values.length ? values.map(value => fmtNum(value, 0)).join(' · ') : 'Sem registro';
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
  return `<section class="ltsCockpitPanel ltsNutritionArchive" aria-label="Histórico alimentar salvo">${a.unavailable.length?`<p role="status">Parte do histórico não carregou. Tente atualizar para consultar ${a.unavailable.map(key=>({nutrition:'o diário alimentar',sourceMetrics:'os registros sincronizados',meals:'as refeições'})[key]).join(', ')}.</p>`:''}<label class="ltsEvolutionSource">Diário<select id="nutritionArchiveSource" data-nutrition-archive-field="source">${!source?`<option value="" selected disabled>${a.requestedSource?'Diário escolhido indisponível':'Nenhum diário disponível'}</option>`:''}${a.sources.map(item=>`<option value="${esc(item.key)}" ${item.key===source?.key?'selected':''}>${esc(nutritionArchiveSourceLabel(item,a.sources))} · ${item.dates.length} ${item.dates.length===1?'dia':'dias'}</option>`).join('')}</select></label>${source?`<p class="ltsNutritionArchiveCoverage">${esc(nutritionArchiveSourceLabel(source,a.sources))} · ${source.dates.length} ${source.dates.length===1?'dia':'dias'} com registros · ${fmtDate(a.firstDate)} a ${fmtDate(a.lastDate)}.</p>`:''}<div class="ltsNutritionArchiveControls"><label class="ltsEvolutionSource">Ano<select id="nutritionArchiveYear" data-nutrition-archive-field="year" ${a.years.length?'':'disabled'}>${archiveOptions(a.years,a.year)}</select></label><label class="ltsEvolutionSource">Mês<select id="nutritionArchiveMonth" aria-label="Mês do histórico alimentar de ${esc(a.year)}" data-nutrition-archive-field="month" ${a.months.length?'':'disabled'}>${archiveOptions(a.months,a.month,monthLabel)}</select></label><label class="ltsEvolutionSource">Dia registrado<select id="nutritionDateProduct" data-nutrition-archive-field="date" ${a.dates.length?'':'disabled'}>${archiveOptions(a.dates,a.date,fmtDate)}</select></label><label class="ltsEvolutionSource">Ir para uma data<input id="nutritionArchiveDate" data-nutrition-archive-field="date" type="date" max="${a.today}" value="${a.date||''}"></label></div>${source?`<div class="ltsNutritionArchiveActions">${archiveOpen(source,a.firstDate,'Primeiro dia deste diário')}${archiveOpen(source,a.lastDate,'Último dia deste diário')}<button type="button" data-report-section="nutritionArchiveDiary">Abrir diário selecionado</button></div>`:''}<details data-disclosure="nutrition-archive-origins"><summary>Diários disponíveis</summary><p>Cada diário é consultado separadamente. Mudar o diário mantém a data escolhida; registros de outras versões não são somados.</p>${a.sources.map(item=>`<p><b>${esc(nutritionArchiveSourceLabel(item,a.sources))}</b><br>${esc(sourceDisplayNote(item))}<br>${item.dates.length} ${item.dates.length===1?'dia':'dias'} · ${fmtDate(item.dates[0])} a ${fmtDate(item.dates.at(-1))} ${archiveOpen(item,item.dates[0],'Abrir primeiro registro')}</p>`).join('')||'<p>Nenhum diário está disponível agora.</p>'}</details></section>`;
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
  const sameDay=a.date===a.today&&a.hasDate;
  if(sameDay){
    const target=num(goal?.protein_g)>0?'<p>Proteína · Meta vigente: '+referenceValue(goal.protein_g,'g')+'</p>':'';
    const sourceNote=a.meals.length&&a.meals.some(row=>!String(row.source_record_id||'').startsWith('native-meal:'))?
      '<p>Consulte os itens de outra origem no diário do dia.</p>':'';
    return header+warning+alternate+target+conflicts+raw+sourceNote+
      '<button type="button" class="openDiaryDay" data-current-meals>Voltar a Refeições de hoje ↑</button>';
  }
  const meals=a.meals.length?`<div class="ltsNutritionMeals">${archiveMealBlocks(a.meals)}</div><p>Refeições deste diário e desta data. Entradas repetidas não são somadas.</p>`:`<p>${a.unavailable.includes('meals')?'Não foi possível carregar as refeições. Tente atualizar.':'Não há detalhes das refeições neste diário para esta data.'}</p>`;
  return `${header}${a.date&&a.date<=a.today?`<button class="openDiaryDay" type="button" data-diary-open="${esc(a.date)}">Abrir e editar o dia no LTS</button>`:''}${warning}${alternate}${metrics}${conflicts}${raw}<h3>Refeições desse dia</h3>${meals}<details data-disclosure="nutrition-diary-about"><summary>Sobre estes dados</summary><p>Consulta do dia e do diário selecionados. ${esc(sourceDisplayNote(a.source))}</p><p>Dias sem registro não são consumo zero. Um total diário não confirma que todas as refeições foram registradas.</p></details>`;
}

const consult=(name,label,html,open=false)=>html?`<details class="nvConsult" data-disclosure="nutrition-${name}"${open?' open':''}><summary>${label}</summary>${html}</details>`:'';

export function renderProductNutrition(){
  const week=diaryReadings(state.data,state.domainStatus);
  const goals=state.domainStatus.goals==='ready'?state.data.goals||[]:[];
  // The diary compares an individual day to the documented plan.
  // Period comparisons use the single calendar in Tendências.
  const planUi={...state.ui,dashboardCalendar:undefined,dashboardMode:'day',dashboardDate:week.today};
  const plan=nutritionPlanComparison(state.data,state.domainStatus,planUi,week.today);
  const nutritionPlan=plan.plan?renderNutritionPlanComparison(plan,{expanded:true}):'';
  const archive=nutritionArchiveModel(state.data,state.domainStatus,state.ui,week.today);
  const diary=renderArchiveDiary(archive,goals);
  // Enter through Timeline or the source links with the selected diary open.
  // Subsequent updates retain the disclosure state through the shared shell.
  const openDiary=Boolean(state.ui.nutritionDate&&!globalThis.document?.querySelector?.('.ltsNutritionProduct'));
  const history=renderArchiveControls(archive)+`<section id="nutritionArchiveDiary" class="ltsCockpitPanel ltsNutritionDiary"><header><h2>${archive.date===week.today?'Registro de hoje':'Diário alimentar selecionado'}</h2></header>${diary}</section>`;
  const store={data:state.data,status:state.domainStatus};
  const points={energy:week.metrics.energy.today,protein:week.metrics.protein.today};
  const refs=dailyReferences(store,week.today),decision=dailyDecision(store,week,refs);
  const imported=points.energy?.mealMerged?points.energy.mealSlots||[]:[];
  const journalNote=points.energy?.mealMerged?'No mesmo tipo de refeição, vale o lançamento do LTS.'+
    (imported.length?' Do MyFitnessPal entram '+esc(imported.join(', '))+'.':''):
    'O total soma as refeições registradas. Se os diários se sobrepõem, o mesmo lançamento entra uma vez.';
  const daySources=[...new Set([points.energy,points.protein,week.metrics.water.today]
    .map(p=>p?.source).filter(Boolean).map(s=>sourceDisplayLabel(s)))];
  const origins=[...new Set(Object.values(refs.sources||{}).map(s=>s?.origin).filter(Boolean))];
  const note=daySources.length?'<p>Registros de hoje · '+esc(daySources.join(', '))+'</p>':'';

  return `<section class="ltsHomeV2 ltsHomeReference ltsEvolutionHome ltsNutritionProduct">
  <header class="ltsCockpitHeading"><div><h1>Nutrição</h1><small class="areaDay">Hoje · ${fmtDate(week.today)}</small></div>${mealActionButton(store,'Mais opções')}</header>
  <div class="dayFoodAction"><h2 data-nutrition-verdict>${esc(decision.text)}</h2></div>
  ${quickMarkup()}
  ${nutritionWaterCard(week,refs)}
  ${mealJournal(store,week.today,points,true,true)}
  <div class="nvDetails">
    ${consult('archive','Histórico alimentar',history,openDiary)}
    ${consult('document','Plano alimentar',nutritionPlan)}
    ${renderGoals()}
    <details class="nvConsult" data-disclosure="nutrition-about" data-reading-about><summary>Sobre estes dados</summary>
      ${note}<p>${journalNote}</p>
      ${origins.length?'<p data-reference-origin>'+esc(origins.join(' · '))+'</p>':''}
      ${consult('water-history','Histórico de água',waterHistoryBySource(state.data,state.domainStatus))}
    </details>
  </div></section>`;
}
