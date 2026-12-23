import {bioNote} from './body-guidance.js';
import {sourceDisplayLabel,sourceDisplayNote} from './source-display.js';
import {esc,fmtDate,fmtNum,num} from './core.js';
import {bodyIntervalModel} from './body-interval-model.js';
import {isApproximateTrainingLoad} from './training-load-qualifier.js';
import {labResultText} from './labs-layout-v2.js';
const val=(n,unit='',digits=1)=>num(n)==null?'—':`${fmtNum(n,digits)}${unit?` ${unit}`:''}`;
const delta=(n,unit='',digits=1)=>num(n)==null?'Sem dois valores':`${n>0?'+':''}${val(n,unit,digits)}`;
const missing=text=>`<div class="ltsIntervalUnavailable" role="status">${esc(text)}</div>`;
const section=(eyebrow,title,subtitle,content)=>`<section class="ltsIntervalSection"><header><div><span class="ltsIntervalEyebrow">${eyebrow}</span><h3>${title}</h3><small>${esc(subtitle)}</small></div></header>${content}</section>`;
const route=(key,label)=>`<button type="button" data-route="${key}">${label} ›</button>`;
const phases=[['working','Trabalho','#438eb1'],['warmup','Aquecimento','#72b7a6'],['other','Outra fase','#cfaa6a'],['unknown','Fase ausente','#b4bec8']];
function comparableTraining(m){
 const groups=new Map(),clean=value=>String(value??'').trim().toLowerCase().replace(/\s+/g,' ');
 const venues=new Map((m.training?.rows||[]).filter(row=>row.source_record_id).map(row=>[row.source_record_id,clean(row.location)]));
 for(const group of m.training?.groupRows||[]){
  for(const e of group.exerciseDetails||[]){
   const name=clean(e.exercise),machine=clean(e.machine),venue=venues.get(e.workout_source_record_id);
   if(!name||!machine||!venue||!e.date||e.date>=m.selection.end)continue;
   for(const s of e.recordedSets||[]){
    const unit=clean(s.weight_unit), reps=num(s.reps_numeric), weight=num(s.weight);
    const phase=clean(s.phase);
    if(phase!=='working'||isApproximateTrainingLoad(s)||clean(s.technique)||unit!=='kg'||!Number.isInteger(reps)||reps<1||weight==null||weight<=0)continue;
    const key=JSON.stringify([name,venue,machine,reps,clean(s.load_basis??e.load_basis),clean(e.equipment_id)]), dates=groups.get(key)||new Map();
    const row=dates.get(e.date);
    if(!row||row.weight<weight)dates.set(e.date,{label:e.exercise,machine:e.machine,reps,date:e.date,weight});
    groups.set(key,dates);
   }
  }
 }
 const pairs=[...groups.values()].map(g=>[...g.values()].sort((a,b)=>a.date.localeCompare(b.date))).filter(g=>g.length>=2).map(g=>({from:g[0],to:g.at(-1)}));
 const order=(a,b)=>Math.abs(b.to.weight-b.from.weight)/b.from.weight-Math.abs(a.to.weight-a.from.weight)/a.from.weight;
 const distinct=(items,used)=>items.sort(order).filter(({from})=>{const key=clean(from.label)+'|'+clean(from.machine);if(used.has(key))return false;used.add(key);return true;});
 const used=new Set();
 const rising=distinct(pairs.filter(p=>p.to.weight>p.from.weight),used).slice(0,2);
 const falling=distinct(pairs.filter(p=>p.to.weight<p.from.weight),used).slice(0,1);
 return {rising,falling,comparable:pairs.length>0};
}
function intervalInterpretation(m){
 const changes=m.body.changes||{},fat=changes.body_fat_pct,muscle=changes.skeletal_muscle_mass_kg,weight=changes.weight_kg;
 const known=(x)=>typeof x==='number'&&Number.isFinite(x);
 const report=(label,x,unit)=>known(x)?`${label}: ${x===0?'sem mudança no valor':delta(x,unit)}`:null;
 const body=[report('Gordura estimada',fat,'p.p.'),report('Músculo esquelético estimado',muscle,'kg'),report('Peso',weight,'kg')].filter(Boolean).join(' · ');
 const reading=!m.body.comparability?.sameModel?'Considere a diferença de origem ou a identificação incompleta do aparelho antes de comparar.':
  known(fat)&&fat<0&&known(muscle)&&muscle>=0?'A leitura é compatível com menos gordura estimada sem queda na estimativa muscular. Ainda não confirma recomposição corporal.':
  known(muscle)&&muscle<0?'A estimativa muscular caiu. Uma leitura isolada não confirma perda de músculo; confira a tendência e o desempenho.':
  'As diferenças são estimativas. Confirme a direção em medições feitas em condições semelhantes.';
 const t=m.training,p=comparableTraining(m);
 const example=({from,to})=>`${from.label} (${from.machine}): ${val(from.weight,'kg')} → ${val(to.weight,'kg')} com ${from.reps} repetições, de ${fmtDate(from.date)} a ${fmtDate(to.date)}.`;
 const evidence=!t?.available?'Os treinos da janela não carregaram.':!p.comparable?'Não há séries de trabalho suficientemente documentadas em datas distintas para avaliar a progressão de carga. Registre local, aparelho, fase e repetições para comparar.':
 !p.rising.length&&!p.falling.length?'Nas séries comparáveis, não apareceu mudança de carga para o mesmo número de repetições.':'Foram comparadas as maiores cargas registradas em séries de trabalho do mesmo exercício, local e rótulo de aparelho, com repetições iguais, antes do exame final. Isso não confirma o aparelho físico nem o esforço. Aquecimentos, cargas aproximadas e prolongamentos ficaram de fora.';
 const tracked=t?.available?`${t.structureCoverage?.sessionsWithSets??'—'} de ${t.sessions??'—'} ${t.sessions===1?'sessão':'sessões'} com séries detalhadas. A contagem da janela pode incluir o dia do exame; as comparações de desempenho não o incluem.`:'';
 const source=(m.nutrition?.sources||[]).filter(s=>Number.isFinite(s.means?.calories_kcal)||Number.isFinite(s.means?.protein_g)).sort((a,b)=>(b.counts?.calories_kcal||0)-(a.counts?.calories_kcal||0) || (b.counts?.protein_g||0)-(a.counts?.protein_g||0))[0];
 const cov=(key,label,unit)=>Number.isFinite(source?.means?.[key])?`${label}: ${val(source.means[key],unit,0)} em ${source.counts?.[key]??'—'}/${m.interval.closedDays} dias encerrados`:null;
 const food=[cov('calories_kcal','Energia','kcal/dia'),cov('protein_g','Proteína','g/dia')].filter(Boolean).join(' · ');
 // The detailed routine section remains the authority for all sources.
 return section('Relatório da bioimpedância','O que os dados indicam','Resultados, desempenho e próximos passos',
  `<p><b>Composição.</b> ${esc(body||'Sem medidas suficientes para comparar.')} ${esc(reading)}</p>${bioNote}
  <p><b>O treino teve efeito?</b> ${esc(evidence)} ${esc(tracked)}${p.rising.length?' Houve avanço de carga registrada nos exemplos abaixo. Sem controle do esforço e das condições, isso não prova ganho de força nem que o treino causou a mudança no exame.':' Os registros não permitem atribuir ao treino a mudança no exame.'}</p>
  ${p.rising.length||p.falling.length?`<ul>${[...p.rising,...p.falling].map(pair=>`<li>${esc(example(pair))}</li>`).join('')}</ul>`:''}
  <p>${esc(food?`Alimentação (${sourceDisplayLabel(source,m.nutrition.sources)}): ${food}. A média vale para os dias com registro.`:'Não há cobertura alimentar suficiente para contextualizar esta leitura.')} Consulte as origens de água e sono mais abaixo; dias sem registro não contam como zero.</p>
  <p><b>Próximos passos.</b> Acompanhe carga, repetições e esforço percebido nos mesmos exercícios e aparelhos em condições parecidas. Na próxima bioimpedância, repita aparelho, horário e condições de hidratação, alimentação e treino. Não ajuste o plano só pela variação de um exame.</p>
  ${route('treinos','Conferir histórico de treino')}`);
}

function comparison(m){
 const measures=m.body.measurements||[];
 return section('Observado no corpo','Duas avaliações, lado a lado',`${fmtDate(m.selection.start)} → ${fmtDate(m.selection.end)} · diferenças entre valores registrados`,
 `<div class="ltsIntervalMetrics">${measures.map(r=>`<article class="ltsIntervalMetric"><span>${esc(r.label)}</span><strong>${delta(r.delta,r.unit==='%'?'p.p.':r.unit)}</strong><small>${val(r.previous,r.unit)} → ${val(r.current,r.unit)}</small></article>`).join('')}</div>
 <p class="ltsIntervalFootnote">${m.body.comparability?.sameModel?'Mesmo modelo documentado; aparelho físico e condições de medição ainda importam.':'Aparelho ou origem sem comparação confirmada.'} Diferenças não confirmam ganho ou perda de tecido.</p>${bioNote}
 <details data-disclosure="interval-body-source"><summary>Sobre estes dados</summary><p>${esc(m.body.comparability?.previousLabel||'Origem anterior não informada')} → ${esc(m.body.comparability?.currentLabel||'Origem atual não informada')}.</p><p>Bioimpedância estima tecidos e água. Não atribuímos a mudança ao treino ou à alimentação e não corrigimos os valores pela água corporal.</p>${route('bio','Consultar medições')}</details>`);
}
function regional(m){
 const s=m.segmental;
 const content=!s?.available?missing('Medições regionais não carregaram nesta atualização.'):s.reason!=='linked_pair'?missing(s.reason==='ambiguous'?'Há mais de um vínculo possível para uma medição regional; nenhuma origem foi escolhida.':'Uma das avaliações não tem vínculo comprovado com a medição regional.') : '';
 return section('Medidas regionais','Massa magra por região','Direita e esquerda preservadas · evidência independente do treino',
 `${content}${s?.parts?.length?`<details data-disclosure="interval-segmental"><summary>Ver as cinco regiões nas duas avaliações</summary><div class="ltsIntervalTable"><table><thead><tr><th>Região</th><th>${fmtDate(m.selection.start)}</th><th>${fmtDate(m.selection.end)}</th><th>Diferença</th></tr></thead><tbody>${s.parts.map(p=>`<tr><th scope="row">${esc(p.label)}</th><td>${val(p.previous,'kg',2)}</td><td>${val(p.current,'kg',2)}</td><td>${delta(p.delta,'kg',2)}</td></tr>`).join('')}</tbody></table></div><p>${esc(s.comparability?.previousLabel||'Origem anterior não informada')} → ${esc(s.comparability?.currentLabel||'Origem atual não informada')}.</p><p>Vínculo por identificação do registro ou arquivo e data, nunca apenas pela coincidência da data. Condições de medição não confirmadas.</p>${bioNote}</details>`:''}<p class="ltsIntervalFootnote">Massa magra inclui água e outros tecidos; não equivale a músculo isolado. Um grupo principal de exercício não representa todo o estímulo de uma região, e as diferenças não são atribuídas às séries registradas.</p>`);
}
function training(m){
 const t=m.training;if(!t?.available)return section('Treinos registrados','O que foi registrado','Mesma janela das avaliações',missing('Treinos não carregaram nesta atualização.'));
 const groups=t.groupRows||[],max=Math.max(1,...groups.map(g=>g.primary||0));
 const ambiguity=t.identityAmbiguities||{};
 return section('Treinos registrados','Distribuição dos registros',`${fmtDate(m.interval.start)}–${fmtDate(m.interval.end)} · ${m.interval.days} dias`,
 `<div class="ltsIntervalFacts"><div><b>${t.sessions??'—'}</b><small>sessões registradas</small></div><div><b>${t.sets??'—'}</b><small>séries sem prolongamentos</small></div><div><b>${t.extensions??'—'}</b><small>drops / rest-pause</small></div></div>
 ${(t.duplicates||[]).length?missing(`${ambiguity.sessions?.length||0} registros de sessão, ${ambiguity.exercises?.length||0} de exercício e ${ambiguity.sets?.length||0} de série com informações diferentes foram excluídas das contagens, junto com os registros dependentes. Não foi escolhida uma cópia.`):''}
 ${t.sets==null?missing('Séries ou exercícios indisponíveis; as sessões não foram convertidas em séries estimadas.'):`<p class="ltsIntervalFootnote">Há séries detalhadas em ${t.structureCoverage?.sessionsWithSets??'—'} de ${t.sessions} ${t.sessions===1?'sessão':'sessões'}. ${t.structureCoverage?.sessionsWithoutSetRecords||0} sessões sem séries sem conflito não equivalem a treino de zero séries.</p><div class="ltsIntervalGroups">${groups.map((g,index)=>`<article class="ltsIntervalGroup"><div><span>${esc(g.label)}</span><b>${g.primary} séries${g.extensions?` + ${g.extensions} prolong.`:''}</b></div><div class="ltsIntervalBar" role="img" aria-label="${esc(`${g.label}: ${phases.map(([k,l])=>`${g.phases?.[k]||0} ${l}`).join(', ')}`)}">${phases.map(([key])=>`<i class="${key}" style="width:${100*(g.phases?.[key]||0)/max}%"></i>`).join('')}</div><details data-disclosure="interval-training-group-${index}"><summary>Datas e exercícios de ${esc(g.label)}</summary>${(g.exerciseDetails||[]).map(e=>`<p><b>${esc(e.exercise||'Exercício não informado')}</b> · ${fmtDate(e.date)}<br>${esc(e.machine||'Aparelho não informado')} · ${e.recordedSets?.length??'—'} registros de séries, incluindo prolongamentos.<br>${phases.map(([key,label])=>`${label}: ${(e.recordedSets||[]).filter(s=>key==='unknown'?!s.phase||s.phase==='unknown':key==='other'?s.phase&&!['working','warmup','drop','rest_pause','unknown'].includes(s.phase):s.phase===key).length}`).join(' · ')}</p>`).join('')}</details></article>`).join('')}</div><div class="ltsIntervalLegend">${phases.map(([key,label,color])=>`<span style="--key-color:${color}">${label}: ${t.phases?.[key]||0}</span>`).join('')}</div><p class="ltsIntervalFootnote">Prolongamentos: ${t.extensionPhases?.drop||0} drops e ${t.extensionPhases?.rest_pause||0} rest-pause, separados das séries principais.</p>`}
 <p class="ltsIntervalFootnote">Fases conforme registradas. Inclui aquecimentos e séries sem fase; não é contagem de séries efetivas. Ausência de registro não confirma descanso.</p>
 <details data-disclosure="interval-training-detail"><summary>Cobertura, duração e limites</summary><p>${val(t.recordedMinutes,'min',0)} registrados em ${t.durationCoverage??0} de ${t.durationTotal??0} ${t.durationTotal===1?'sessão':'sessões'} com duração. ${t.durationComplete?'Todas essas sessões têm duração registrada.':'Soma parcial; duração ausente não vira zero.'}</p><p>Grupos representam a classificação principal do exercício, sem estimar estímulo indireto. Mais séries não comprovam melhor treino ou hipertrofia.</p>${route('treinos','Ver exercícios e histórico')}</details>`);
}
function coverage(label,source,key,unit,interval,sources=[]){
 const count=source.counts?.[key]||0,total=Math.max(0,source.closedIntervalDays??source.intervalDays??0),ratio=total?Math.min(100,100*count/total):0;
 const mean=source.means?.[key],digits=unit==='h'?1:0,openRows=(source.openRows||[]).filter(row=>num(row[key])!=null);
 const familyLabel={polar_flow:'Importação Polar',healthkit_candidate:'Via Apple Saúde',apple_health:'Apple Saúde',health_auto_export:'Exportação Apple Saúde'}[source.sourceFamily]||null;
 const origin=[sourceDisplayLabel(source,sources),familyLabel].filter(Boolean).join(' · ');
 return `<article class="ltsIntervalCoverage" data-interval-source="${esc(source.key)}" data-interval-metric="${key}"><h4>${esc(label)}</h4><strong>${val(mean,unit,digits)}</strong><small>${count}/${total} dias encerrados com valor · média só desses dias</small><div class="coverage-track" aria-hidden="true"><i style="width:${ratio}%"></i></div><p class="source-label">${esc(origin)}</p><details><summary>Sobre estes dados</summary><p>${esc(sourceDisplayNote(source))}</p></details>${(source.knownPartialRows||[]).length?`<p>${source.knownPartialRows.map(r=>fmtDate(r.date)).join(', ')}: parcial na exportação, fora da média.</p>`:''}${interval.openToday?`<div class="ltsIntervalOpenDay"><b>Hoje · dia aberto</b>${openRows.length?openRows.map(row=>`<span>${val(row[key],unit,digits)} em ${fmtDate(row.date||row.nutrition_date)}</span>`).join(''):'<span>Sem valor disponível nesta origem.</span>'}<small>Fora da média acima; o registro do dia pode mudar.</small></div>`:''}</article>`;
}
function routine(m){
 const n=m.nutrition,food=n?.sources||[],sleep=m.sleep,water=m.water;
 const foodHtml=n?.available===false?missing('Alimentação indisponível nesta atualização.'):food.length?food.map(s=>[['protein_g','Proteína','g'],['calories_kcal','Energia','kcal']].map(([key,label,unit])=>coverage(label,s,key,unit,m.interval,food)).join('')).join(''):missing('Sem dias alimentares com origem e valores sem conflito neste intervalo.');
 const sleepHtml=sleep?.available===false?missing('Sono indisponível nesta atualização.'):(sleep?.sources||[]).length?sleep.sources.map(s=>coverage('Sono registrado',s,'value','h',m.interval,sleep.sources)).join(''):missing('Sem duração de sono disponível neste intervalo.');
 const waterHtml=water?.available===false?missing('Não foi possível verificar todas as fontes de água.'):(water?.sources||[]).length?water.sources.map(s=>coverage('Água registrada',s,'value','mL',m.interval,water.sources)).join(''):missing('Sem água registrada neste intervalo; isso não significa consumo zero.');
 const dates=source=>(source.rows||[]).map(row=>`${fmtDate(row.date||row.nutrition_date)}${row.open?' (aberto)':''}`).join(', ')||'sem datas com valor';
 return section('Cobertura da rotina','Alimentação, sono e água','Fontes separadas · sem preencher dias ausentes',`<div class="ltsIntervalCoverageGrid">${n?.partial?missing('Uma fonte alimentar não carregou; abaixo aparecem apenas as origens verificadas.'):''}${foodHtml}${sleep?.partial?missing('Uma origem de sono não carregou; cobertura parcial das fontes.'):''}${sleepHtml}${water?.partial?missing('Uma origem de água não carregou; cobertura parcial das fontes.'):''}${waterHtml}</div><p class="ltsIntervalFootnote">Médias dos dias observados, não do mês inteiro. Cobertura curta não sustenta explicar as mudanças corporais. ${n?.overlaps?.length||0} datas alimentares aparecem em mais de uma origem; coincidência não comprova cópia, e as origens não são somadas.</p><details data-disclosure="interval-coverage-detail"><summary>Datas, fontes e dias excluídos</summary><p>${n?.canonical?.unknownDays||0} dias alimentares sem origem; ${n?.metricSources?.unknownRows||0} métricas alimentares sem origem excluídas. Sono: ${(sleep?.sources||[]).reduce((sum,s)=>sum+(s.ambiguousDays||0),0)} datas ambíguas por fonte; água: ${(water?.sources||[]).reduce((sum,s)=>sum+(s.ambiguousDays||0),0)} datas ambíguas por fonte. Nenhum conflito é resolvido escolhendo um valor silenciosamente.</p>${food.map(s=>`<p><b>${esc(s.label)}</b>: ${dates(s)}. ${s.ambiguousDays||0} datas ambíguas; ${s.openDays||0} dias abertos fora da média.</p>`).join('')}${[...(sleep?.sources||[]),...(water?.sources||[])].map(s=>`<p><b>${esc(s.label)}</b>: ${dates(s)}.</p>`).join('')}<p>${sleep?.mirrors?.length||0} registros espelhados identificados no sono, sem somá-los entre origens. Hoje fica fora das médias; a data do sono segue a origem, sem inferir a noite anterior ao treino.</p>${route('nutricao','Consultar alimentação')}</details>`);
}
function labRow(row){
 return `<article class="ltsIntervalLab"><div><b>${esc(row.biomarker||'Marcador não informado')}</b><small>${fmtDate(row.collection_date)} · ${esc(row.laboratory||row.source||'Origem não informada')}</small><small>${esc(row.method||'Método não informado')}</small><small>Referência do laudo: ${esc(row.reference_range||'Não informada')}</small><small>${esc(row.source_file||'Arquivo de origem não informado')}</small></div><strong>${esc(labResultText(row))}</strong></article>`;
}
function labs(m){
 const l=m.labs;if(l?.available===false)return section('Exames no contexto','Coletas do intervalo','Sem interpretação causal',missing('Exames indisponíveis nesta atualização.'));
 const rows=l?.rows||[],markers=l?.markers||[],selected=l?.selected;
 return section('Exames no contexto',rows.length?`${l.collectionDates.length} coleta${l.collectionDates.length===1?'':'s'} no intervalo`:'Sem coleta no intervalo',(l?.collectionDates||[]).map(fmtDate).join(' · '),
 `${rows.length?`<p class="ltsIntervalFootnote">${l.count} registros de ${markers.length} marcadores. Escolha qualquer marcador para consultar seus resultados na janela. A lista está em ordem alfabética, sem prioridade clínica.</p><label class="ltsIntervalLabChoice" for="bodyIntervalLabMarker">Marcador<select id="bodyIntervalLabMarker" data-report-field="reportLabMarker">${l.requestedMarkerMissing?`<option value="${esc(l.requestedMarker)}" selected disabled>Marcador sem resultado nesta janela</option>`:''}${markers.map(marker=>`<option value="${esc(marker.key)}" ${marker.key===selected?.key?'selected':''}>${esc(marker.label)} · ${marker.rows.length} registro${marker.rows.length===1?'':'s'}</option>`).join('')}</select></label>${selected?`<div class="ltsIntervalLabs">${selected.rows.map(labRow).join('')}</div>${selected.rows.length>1?'<small>Resultados repetidos permanecem separados, inclusive na mesma data.</small>':''}${l.previousRows.length?`<details data-disclosure="interval-lab-previous"><summary>Anterior fora da janela · ${fmtDate(l.previousRows[0].collection_date)}</summary><p>Contexto histórico separado das contagens do intervalo. Origem, método e unidade podem ser diferentes; nenhuma diferença automática foi calculada.</p>${l.previousRows.map(labRow).join('')}</details>`:''}`:missing('O marcador escolhido não tem resultado neste intervalo. Escolha outro marcador; nenhuma substituição foi feita.')}`:missing('Nenhum exame foi deslocado de outra data para preencher esta janela.')}
 <p class="ltsIntervalFootnote">A coleta dá contexto para consulta; isoladamente, não explica a mudança corporal nem orienta ajuste de tratamento. As faixas do laudo não são metas individuais.</p>${route('saude','Ver exames e referências')}`);
}
export function renderBodyInterval(data,status,ui={},today){
 const m=bodyIntervalModel(data,status,ui,today),options=m.options||[];
 const choice=(key,label)=>{
  const selected=m.selection?.[key==='bodyIntervalStart'?'start':'end']??ui[key]??'';
  const exists=options.some(option=>option.date===selected),ambiguous=m.ambiguousDates?.some(item=>item.date===selected);
  const unavailable=selected?`${fmtDate(selected)} · ${ambiguous?'mais de uma avaliação':'avaliação indisponível'}`:'Escolha uma avaliação';
  // An unavailable selection must remain the select's actual value. Otherwise
  // the browser displays the first option while the model still rejects the pair.
  const placeholder=exists?'':`<option value="${esc(selected)}" selected disabled>${esc(unavailable)}</option>`;
  return `<label for="${key}">${label}<select id="${key}" data-report-field="${key}" ${exists?'':'aria-invalid="true"'}>${placeholder}${options.map(o=>`<option value="${esc(o.date)}" ${selected===o.date?'selected':''}>${fmtDate(o.date)}</option>`).join('')}</select></label>`;
 };
 const controls=`<div class="ltsIntervalDates">${choice('bodyIntervalStart','Avaliação anterior')}${choice('bodyIntervalEnd','Avaliação posterior')}</div>`;
 if(!m.available)return `<div class="ltsBodyInterval" data-body-interval>${controls}${missing(m.reason==='unavailable'?'Medições não carregaram. Atualize para tentar novamente.':'Escolha duas datas diferentes, em ordem cronológica, com uma medição sem conflito em cada data.')}</div>`;
 return `<div class="ltsBodyInterval" data-body-interval>${controls}<small>Janela personalizada pelas duas avaliações. O filtro global continua valendo para Visão cruzada e Resumo para consulta; esta aba usa somente as datas escolhidas acima.</small><div class="ltsIntervalBand"><b>${m.interval.days} dias</b><p>Uma única janela para os registros abaixo.<small>${fmtDate(m.interval.start)}–${fmtDate(m.interval.end)} · após a primeira avaliação, incluindo o dia da última.</small></p></div>${intervalInterpretation(m)}${comparison(m)}${regional(m)}${training(m)}${routine(m)}${labs(m)}<details class="ltsIntervalSection" data-disclosure="interval-method"><summary>Como ler este intervalo</summary><p>Eventos do dia da última avaliação podem ter ocorrido depois dela; horários relativos não foram presumidos. As diferenças são descritivas. Nenhum registro ausente vira zero, nenhuma origem é somada e não se afirma causalidade.</p>${(m.warnings||[]).map(w=>`<p>${esc(typeof w==='string'?w:w.message||'Confira a cobertura e as origens nos detalhes.')}</p>`).join('')}</details></div>`;
}
