import {renderPlanOriginalLink} from './plan-original-link.js';
import {sourceDisplayLabel,sourceDisplayNote} from './source-display.js';
// Read-only documentary view. Values and source text are escaped at the boundary.
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const list=value=>Array.isArray(value)?value:[];
const number=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
const format=value=>number(value)==null?'Não informado':value.toLocaleString('pt-BR',{maximumSignificantDigits:21});
const percent=value=>number(value)==null?'Não informado':value.toLocaleString('pt-BR',{maximumFractionDigits:1});
const amount=(value,unit)=>number(value)==null?'Sem dado':`${format(value)} ${esc(unit||'')}`.trim();
const date=value=>{const text=String(value||'');return /^\d{4}-\d{2}-\d{2}$/.test(text)?text.split('-').reverse().join('/'):'Data não informada';};
const updated=value=>{if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)||!Number.isFinite(Date.parse(value)))return null;return new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)).replace(',','');};
const pages=value=>list(value).map(page=>esc(page)).join(', ');
const targetFields=[['calories_kcal','Energia ingerida','kcal'],['protein_g','Proteína','g'],['carbs_g','Carboidratos','g'],['fat_g','Gorduras','g'],['fiber_g','Fibras','g'],['water_ml','Água','mL']];
const signed=(value,unit)=>number(value)==null?'Sem comparação':`${value>0?'+':''}${amount(value,unit)}`;
const rounded=value=>number(value)!=null&&Number(value.toFixed(2))!==value;
const observed=(value,unit,isDelta=false)=>{if(number(value)==null)return 'Sem dado';const changed=rounded(value),formatted=value.toLocaleString('pt-BR',{maximumFractionDigits:2}),display=`${changed?'≈ ':''}${isDelta&&value>0?'+':''}${formatted} ${esc(unit||'')}`;return changed?`<span title="${esc(`Valor sem arredondamento: ${isDelta&&value>0?'+':''}${format(value)} ${unit||''}`)}">${display}</span>`:display;};
const paragraphs=values=>list(values).map(text=>`<p>${esc(text)}</p>`).join('');
const statusMessages={loading:'Carregando seu plano alimentar.',error:'O plano alimentar não carregou nesta atualização. A comparação está indisponível.',empty:'Nenhum plano alimentar está disponível até esta data.',invalid:'Não foi possível confirmar os dados do plano mais recente. Nenhum plano anterior foi escolhido para substituí-lo.'};

function recordedMetric(metric,model){
  const day=model.calendar?.mode==='day',known=number(metric.value)!=null;
  const update=updated(metric.updatedAt),exportTime=updated(metric.exportedAt);
  const today=model.calendar.date===model.calendar.today;
  const coverage=day
    ? (today?(known?'Hoje':'Sem registro hoje'):(known?'Com registro neste dia':'Sem registro neste dia'))
    : metric.expectedDays>=7?`${format(metric.days??0)}/${format(metric.expectedDays)} dias com registro`
    : metric.days?`${format(metric.days)} ${metric.days===1?'dia':'dias'} com registro`:'Sem registro no período';
  const detail=known&&number(metric.percent)!=null?`${percent(metric.percent)}% da referência · diferença ${observed(metric.delta,metric.unit,true)}`:esc(metric.reason||'Sem valor registrado neste diário e período.');
  return `<div class="nutritionPlanMetric" data-plan-metric="${esc(metric.key)}"><div><strong>${esc(metric.label)}</strong><span>Referência diária: ${amount(metric.target,metric.unit)}</span></div><div><b>${observed(metric.value,metric.unit)}</b><span>${day?'Valor registrado no dia':'Média dos dias observados'}</span></div><p>${detail}</p>${known&&metric.reason?`<p>${esc(metric.reason)}</p>`:''}<small>${esc(coverage)}${metric.partial?' · parcial':''}${metric.latestDate?` · último registro: ${date(metric.latestDate)}`:''}${update?` · registro atualizado em ${esc(update)} (Brasília)`:''}${exportTime?` · arquivo da origem exportado em ${esc(exportTime)} (Brasília)`:''}</small></div>`;
}

function meal(entry,index,kind,plan){
  const replaces=list(plan.meals).find(item=>item.id===entry.replaces_meal_id);
  const values=targetFields.slice(0,5).map(([key,label,unit])=>`${label}: ${number(entry.totals?.[key])==null?'não informado':format(entry.totals[key])+' '+unit}`).join(' · ');
  return `<section class="nutritionPlanMeal"><h4>${esc(entry.name||'Refeição documentada')}${entry.time?` · ${esc(entry.time)}`:''}</h4>${kind==='alternative'?`<p>Alternativa a ${esc(replaces?.name||'refeição identificada no documento')}; não somada à refeição principal.</p>`:''}<ul>${list(entry.items).map(item=>`<li>${esc(item.name)} · ${amount(item.quantity,item.unit)}${item.note?` · ${esc(item.note)}`:''}</li>`).join('')}</ul><p>${esc(values)}</p>${paragraphs(entry.notes)}<small>Página(s) ${pages(entry.source_pages)}</small></section>`;
}

function documentDetails(plan){
  const meals=list(plan.meals),alternatives=list(plan.alternatives),substitutions=list(plan.substitutions);
  return `<details data-disclosure="nutrition-plan-meals"><summary>Refeições prescritas, alternativas e substituições</summary><p>Transcrição do plano recebido. Quantidades e totais declarados são preservados; alternativas e substituições não são somadas entre si.</p>${meals.map((entry,index)=>meal(entry,index,'meal',plan)).join('')}${alternatives.length?`<h3>Alternativas documentadas</h3>${alternatives.map((entry,index)=>meal(entry,index,'alternative',plan)).join('')}`:''}${substitutions.length?`<h3>Substituições documentadas</h3><ul>${substitutions.map(item=>`<li>${esc(item.text)} <small>· página(s) ${pages(item.source_pages)}</small></li>`).join('')}</ul>`:''}${list(plan.arithmetic_notes).length?`<h3>Notas sobre os totais declarados</h3>${paragraphs(plan.arithmetic_notes)}`:''}</details><details data-disclosure="nutrition-plan-provenance"><summary>Sobre estes dados · documento e referências</summary><p>Arquivo: ${esc(plan.source_file||'não informado')}. Origem: ${esc(plan.source||'não informada')}.</p><p>Data documental: ${date(plan.documented_on||plan.document_date)}. Recebido em ${date(plan.received_on||plan.receivedOn)}. Início de uso não informado; estas datas não estabelecem vigência clínica.</p><p>Identificação no logotipo impresso: ${esc(plan.author?.name||'não informada')} · página(s) ${pages(plan.author?.source_pages)}. Assinatura não verificada.</p><p>Conteúdo conferido nas páginas ${pages(plan.verification?.pages)}.</p><ul>${targetFields.map(([key,label,unit])=>`<li>${label}: ${amount(plan.daily_targets?.[key]?.value,unit)} · página(s) ${pages(plan.daily_targets?.[key]?.pages)}</li>`).join('')}</ul></details>`;
}

function sourceNotes(plan){
  return list(plan.notes).length?`<details data-disclosure="nutrition-plan-notes"><summary>Observações e condições registradas no documento</summary><p>Notas transcritas com suas condições e limites. Esta apresentação não confirma o início de uso nem avalia a situação clínica atual.</p>${plan.notes.map(note=>`<p>${esc(note.text)} <small>· página(s) ${pages(note.source_pages)}</small></p>`).join('')}</details>`:'';
}

function precisionDetails(metrics){
  const values=metrics.filter(metric=>rounded(metric.value)||rounded(metric.delta));
  return values.length?`<details data-disclosure="nutrition-plan-precision"><summary>Precisão dos valores calculados</summary><p>O sinal ≈ indica arredondamento visual para até duas casas decimais. Os valores numéricos completos são preservados abaixo; as referências documentais não foram arredondadas.</p><ul>${values.map(metric=>`<li>${esc(metric.label)}: ${amount(metric.value,metric.unit)} · diferença ${signed(metric.delta,metric.unit)}</li>`).join('')}</ul></details>`:'';
}

export function renderNutritionPlanComparison(model={}, {expanded=false}={}){
  const state=model.state||'loading',plan=model.plan,hasPlan=plan&&(state==='ready'||state==='retrospective_required');
  const label=model.comparisonLabel||(hasPlan?`Comparação com o plano recebido ${date(plan.received_on||plan.receivedOn)}`:'Plano alimentar recebido');
  if(!hasPlan)return `<section class="nutritionPlanCard" data-nutrition-plan data-plan-state="${esc(state)}" aria-label="Plano alimentar recebido"><h2>Plano alimentar recebido</h2><p role="status">${esc(statusMessages[state]||statusMessages.invalid)}</p>${paragraphs(model.notes)}</section>`;
  const metrics=list(model.metrics),sources=list(model.foodSources),calendar=model.calendar||{};
  const lastUpdated=updated(model.lastUpdatedAt);
  const week=calendar.mode==='period'&&calendar.period==='7'?'Últimos 7 dias encerrados · ':'';
  const window=calendar.bounds?.start===calendar.bounds?.end?date(calendar.bounds?.start):`${week}${date(calendar.bounds?.start)} a ${date(calendar.bounds?.end)}`;
  const preview=targetFields.map(([key,label,unit])=>{const metric=metrics.find(item=>item.key===key),reference=metric?.target??plan.daily_targets?.[key]?.value;return `<span><b>${label}</b> ${amount(reference,unit)}${state==='ready'&&number(metric?.percent)!=null?` <small>· ${percent(metric.percent)}% da referência</small>`:''}</span>`;}).join('');
  const automatic=model.canSelectDiary?`<option value="" ${model.diaryFood?'selected':''}>Automático · diário consolidado</option>`:'';
  const foodLabel=esc(sourceDisplayLabel(model.foodSource,sources)),waterLabel=esc(sourceDisplayLabel(model.waterSource));
  const foodContext=model.diaryFood?`Energia e proteína no diário consolidado. Demais nutrientes em ${foodLabel}.`:`Alimentação: ${foodLabel}.`;
  const waterContext=model.diaryWater?'Água no diário consolidado.':`Água: ${waterLabel}, conforme a seleção de água do painel.`;
  const select=sources.length?`<label class="nutritionPlanSource" for="nutrition-plan-food-source">Diário usado nesta comparação<select id="nutrition-plan-food-source" data-plan-food-source>${automatic}${!model.foodSource&&!model.diaryFood?'<option value="" selected disabled>Diário escolhido indisponível</option>':''}${sources.map(source=>`<option value="${esc(source.key)}" ${!model.diaryFood&&source.key===model.foodSource?.key?'selected':''}>${esc(sourceDisplayLabel(source,sources))}</option>`).join('')}</select></label>`:'';
  const retrospective=state==='retrospective_required'?`<div class="nutritionPlanNotice"><p>Este período inclui datas anteriores ao recebimento do plano. O início de uso não foi informado. Para comparar esses registros com a referência recebida, ative uma comparação retrospectiva; ela não indica adesão passada.</p><button type="button" id="nutrition-plan-retrospective" data-plan-retrospective="true" aria-pressed="false">Comparar retrospectivamente</button></div>`:model.isRetrospective?`<div class="nutritionPlanNotice"><p>Retrospectiva com o plano recebido ${date(plan.received_on||plan.receivedOn)}; não indica adesão passada. Uma única referência documental é usada, sem combinar versões.</p><button type="button" id="nutrition-plan-retrospective" data-plan-retrospective="false" aria-pressed="true">Ocultar comparação retrospectiva</button></div>`:'';
  const details=model.detailAvailability||{};
  return `<section class="nutritionPlanCard" data-nutrition-plan data-plan-state="${esc(state)}" aria-label="Comparação com o plano alimentar recebido">${expanded?'<div class="nutritionPlanExpanded"><header>':'<details data-disclosure="nutrition-plan-comparison"><summary>'}<span class="nutritionPlanTitle"><strong>${esc(label)}</strong><span>${esc(model.clinicalStartNote||'Início de uso não informado')}</span><span>${window} · ${calendar.mode==='day'?(calendar.date===calendar.today?'hoje parcial':'registro do dia; o diário pode estar incompleto'):'médias por dia observado'}</span>${lastUpdated?`<span>Registros atualizados em ${esc(lastUpdated)} (Brasília)</span>`:''}</span><span class="nutritionPlanTargets">${preview}</span><span class="nutritionPlanExpand">${expanded?'Valores registrados x plano':'Abrir valores e refeições'}</span>${expanded?'</header>':'</summary>'}<div class="nutritionPlanBody">${renderPlanOriginalLink(plan)}<p class="nutritionPlanWindow">${window} · ${calendar.mode==='day'?(calendar.date===calendar.today?'hoje parcial; os registros podem mudar':'dia observado; o diário pode estar incompleto'):'média por dia observado; hoje e registros sabidamente parciais ficam fora'}</p>${retrospective}${select}<p class="nutritionPlanMeta">${foodContext} ${waterContext}</p><div class="nutritionPlanMetrics">${metrics.map(metric=>recordedMetric(metric,model)).join('')}</div><p class="nutritionPlanMeta">Percentuais descrevem a razão entre registro e referência documental. Diferenças são numéricas; não confirmam cumprimento do plano. Dias ausentes não são zero e dias observados não comprovam diário completo.</p><div class="nutritionPlanDetailNotice"><p>${esc(details.note||'Comparação por alimentos e refeições indisponível nesta origem e janela.')}</p>${details.latestMealDate?`<p>Última data com detalhes das refeições: ${date(details.latestMealDate)}.</p>`:''}</div><details data-disclosure="nutrition-plan-about"><summary>Sobre estes dados</summary><p>${esc(sourceDisplayNote(model.foodSource))}</p>${paragraphs(model.notes)}</details>${precisionDetails(metrics)}${documentDetails(plan)}${sourceNotes(plan)}</div>${expanded?'</div>':'</details>'}</section>`;
}
