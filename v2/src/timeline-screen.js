import {stepValueText} from './steps-evidence.js';
import {displaySource} from './source-display.js';
import {state,esc,day,fmtDate,norm,unique,num,workoutRows,countLabel} from './core.js';
import {validDay} from './history-tools.js';
import {localDay,shift} from './week-model.js';
import {nutritionArchiveSourceKey} from './nutrition-archive.js';

// Reuse only formatters when the search field changes. No health values are cached.
const whole=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:0});
const decimal=new Intl.NumberFormat('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1});
const optionalDecimal=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
function fmtNum(value,digits=1,maxDigits=digits){
  const n=num(value);
  return n==null?'—':(digits?decimal:maxDigits?optionalDecimal:whole).format(n);
}

const empty=text=>`<div class="empty">${esc(text)}</div>`;
const failed=key=>state.domainStatus[key]==='error';
const metricLabels={sleep_duration_h:'Sono',sleep_in_bed_h:'Tempo na cama',sleep_awake_h:'Tempo acordado',sleep_core_h:'Sono leve',sleep_deep_h:'Sono profundo',sleep_rem_h:'Sono REM',sleep_asleep_unspecified_h:'Sono sem estágio informado',heart_rate_avg_bpm:'Frequência cardíaca média',oxygen_saturation_pct:'Saturação de oxigênio',total_energy_kcal:'Gasto total estimado',active_energy_kcal:'Energia ativa',exercise_minutes:'Minutos de exercício',stand_hours:'Horas em pé',steps:'Passos',polar_step_samples_count:'Passos nas amostras Polar',resting_heart_rate_bpm:'Frequência cardíaca em repouso',hrv_sdnn_ms:'Variabilidade da frequência cardíaca',respiratory_rate_bpm:'Frequência respiratória',weight_kg:'Peso',dietary_energy_kcal:'Calorias',dietary_protein_g:'Proteína',dietary_carbs_g:'Carboidratos',dietary_fat_g:'Gorduras',dietary_fiber_g:'Fibras',dietary_water_ml:'Água',dietary_water_source_total_ml:'Água registrada no MyFitnessPal',dietary_water_source_event_ml:'Lançamento de água no Google'};
const domainMap={workouts:'Treinos',body:'Composição corporal',labs:'Exames',docs:'Documentos',nutrition:'Alimentação',activity:'Atividade',metrics:'Atividade e sono',sourceMetrics:'Registros adicionais',treatments:'Tratamentos'};
const preservedStatuses=new Set(['candidate','held']);
const domainLabel=value=>({'Métricas confirmadas':'Atividade e sono','Sono em conferência':'Sono · registros adicionais','Hidratação em conferência':'Água · registros adicionais','Alimentação em conferência':'Alimentação · registros adicionais','Métricas em conferência':'Atividade · registros adicionais'})[value]||value;
const documentLabel=value=>({care_followup:'Acompanhamento de saúde',lab:'Exame',lab_report:'Laudo de exame',laboratory_report:'Laudo de exame',nutrition_plan:'Plano alimentar',medical_report:'Relatório médico',training_plan:'Plano de treino',body_composition_report:'Laudo de composição corporal',patient_status:'Acompanhamento de saúde',body_composition:'Avaliação corporal'})[value]||(/^[a-z]+(?:_[a-z]+)+$/.test(String(value))?'Documento de saúde':value||'Documento');
const contextualDomains=new Set(['Documentos','Tratamentos']);
const sourceMetricOrder=['sleep_duration_h','sleep_in_bed_h','sleep_awake_h','sleep_core_h','sleep_deep_h','sleep_rem_h','sleep_asleep_unspecified_h','steps','resting_heart_rate_bpm','hrv_sdnn_ms','respiratory_rate_bpm','weight_kg','dietary_water_ml','dietary_energy_kcal','dietary_protein_g','dietary_carbs_g','dietary_fat_g','dietary_fiber_g'];
const monthNames=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const yearOf=value=>String(value||'').slice(0,4);
const monthOf=value=>String(value||'').slice(5,7);
function unavailable(){return Object.entries(domainMap).filter(([key])=>failed(key)).map(([,label])=>label);}
function sourceDisplay(source='',family=''){
  const text=norm(`${source} ${family}`),apple=text.includes('apple');
  if(text.includes('myfitnesspal'))return apple?'MyFitnessPal (via Apple Saúde)':text.includes('google')?'MyFitnessPal (via Google Health)':'MyFitnessPal';
  if(text.includes('polar')&&text.includes('iphone'))return'Polar Flow e iPhone (via Apple Saúde)';
  if(text.includes('polar')&&/(usuario|user-reported|treino)/.test(text))return'Registro de treino e Polar Flow';
  if(text.includes('polar'))return apple?'Polar Flow (via Apple Saúde)':'Polar Flow';
  if(text.includes('apple watch')||text.includes('apple_watch'))return'Apple Watch';
  if(text.includes('iphone'))return apple?'iPhone (via Apple Saúde)':'iPhone';
  if(text.includes('activitysummary')||text.includes('apple_activity_summary'))return'Apple Saúde';
  if(text.includes('origem nao informada pelo saude'))return'Apple Saúde · aplicativo de origem não informado';
  if(text.includes('inbody'))return'InBody';
  if(text.includes('workout log')||text.includes('user-reported'))return'Registro de treino';
  if(text.includes('lab report'))return'Exame importado';
  if(text.includes('user upload'))return'Arquivo enviado por você';
  if(text.includes('chatgpt'))return'Histórico LTS Health';
  return displaySource(source,family);
}
function activityName(row){
  const name=String(row.activity_name||row.activity_type||'').trim().replace(/^"(.+)"$/,'$1');
  const labels={'mfp ios calorie adjustment':'Ajuste de calorias do MyFitnessPal','polar calorie adjustment':'Ajuste de calorias do Polar','apple health app workout':'Atividade do Apple Saúde',walking:'Caminhada',running:'Corrida',cycling:'Ciclismo'};
  return labels[norm(name)]||name||'Atividade registrada';
}
function activityDetail(row){
  const min=num(row.duration_minutes),steps=num(row.steps),calories=num(row.calories_kcal);
  return [min>0&&min<=1440?(min<1?'Menos de 1 min':`${fmtNum(min,0)} min`):'',
    Number.isSafeInteger(steps)&&steps>0?stepValueText(steps):'',
    calories>0||row.is_adjustment&&calories<0?`${fmtNum(calories,0,1)} kcal`:''].filter(Boolean).join(' · ');
}
// Hide values only at presentation. A zero duration is often a placeholder in
// the sleep import. It must not displace a real measurement in the day preview.
function presentableMetric(row){
  const type=String(row.metric_type||''),value=num(row.value);
  if(!Object.hasOwn(metricLabels,type))return false;
  if(type.startsWith('sleep_'))return value>0&&value<=24&&(!row.unit||['h','hour','hours'].includes(norm(row.unit)));
  if(value==null)return true;
  if(value<0||type==='oxygen_saturation_pct'&&value>100||type==='stand_hours'&&value>24||type==='exercise_minutes'&&value>1440)return false;
  return value!==0||!['weight_kg','oxygen_saturation_pct','heart_rate_avg_bpm','resting_heart_rate_bpm','respiratory_rate_bpm','hrv_sdnn_ms'].includes(type);
}
function bodyEventTitle(row){
  const parts=[];
  if(num(row.weight_kg)>0)parts.push(`Peso ${fmtNum(row.weight_kg)} kg`);
  if(num(row.skeletal_muscle_mass_kg)>0)parts.push(`Massa muscular ${fmtNum(row.skeletal_muscle_mass_kg)} kg`);
  return parts.join(' · ')||'Composição corporal registrada';
}
function bodyEventSub(row){return num(row.body_fat_pct)>0&&num(row.body_fat_pct)<=100?`Gordura corporal ${fmtNum(row.body_fat_pct)}%`:'';}
function metricValueText(row){
  const value=num(row.value),type=String(row.metric_type||'');
  if(value==null)return'Registro disponível';
  if(type==='steps'||type==='polar_step_samples_count')return stepValueText(row.value)+(type==='polar_step_samples_count'?' nas amostras':'');
  if(type==='resting_heart_rate_bpm')return`${fmtNum(value,0)} bpm`;
  if(type==='hrv_sdnn_ms')return`${fmtNum(value,0)} ms`;
  if(type==='respiratory_rate_bpm')return`${fmtNum(value,1)} resp./min`;
  if(type.startsWith('sleep_')||type==='stand_hours'){
    if(value>0&&value<1/60)return'Menos de 1 min';
    if(value>0&&value<1)return`${fmtNum(value*60,0)} min`;
    return`${fmtNum(value,1)} h`;
  }
  if(type==='weight_kg')return`${fmtNum(value,1)} kg`;
  if(['dietary_water_ml','dietary_water_source_total_ml','dietary_water_source_event_ml'].includes(type))return`${fmtNum(value,0)} mL`;
  if(type==='dietary_energy_kcal'||type==='active_energy_kcal'||type==='total_energy_kcal')return`${fmtNum(value,0)} kcal`;
  if(type==='exercise_minutes')return`${fmtNum(value,0)} min`;
  if(type.startsWith('dietary_'))return`${fmtNum(value,1)} g`;
  return row.unit?`${fmtNum(value,1)} ${row.unit}`:fmtNum(value,1);
}
function sourceMetricDomain(type){
  type=String(type||'');
  if(type.startsWith('sleep_'))return'Sono em conferência';
  if(['dietary_water_ml','dietary_water_source_total_ml','dietary_water_source_event_ml'].includes(type))return'Hidratação em conferência';
  if(type.startsWith('dietary_'))return'Alimentação em conferência';
  return'Métricas em conferência';
}
function sourceMetricTitle(domain){
  if(domain==='Sono em conferência')return'Sono registrado';
  if(domain==='Hidratação em conferência')return'Hidratação registrada';
  if(domain==='Alimentação em conferência')return'Alimentação registrada';
  return'Métrica registrada';
}
function sourceMetricDetail(row){
  const label=metricLabels[row.metric_type]||'Métrica registrada';
  if(row.metric_type==='steps')return metricValueText(row);
  return`${label} ${metricValueText(row)}`;
}
function sourceMetricEvents(rows=[]){
  const groups=new Map(),peers=new Map();
  for(const row of rows){
    if(!preservedStatuses.has(norm(row.canonical_status))||!row.metric_date||!presentableMetric(row))continue;
    const domain=sourceMetricDomain(row.metric_type),rawSource=row.source_name||row.source_family||'Origem registrada',source=sourceDisplay(row.source_name,row.source_family),key=JSON.stringify([row.metric_date,row.source_family,rawSource,domain]);
    if(!groups.has(key)){
      const labelKey=JSON.stringify([row.metric_date,domain,source]);
      if(!peers.has(labelKey))peers.set(labelKey,[]);
      const aliases=peers.get(labelKey);
      aliases.push(key);
      groups.set(key,{date:row.metric_date,domain,title:sourceMetricTitle(domain),source,aliases,key,rows:[]});
    }
    groups.get(key).rows.push(row);
  }
  return[...groups.values()].map(group=>{
    const ordered=[...group.rows].sort((a,b)=>{
      const ai=sourceMetricOrder.indexOf(a.metric_type),bi=sourceMetricOrder.indexOf(b.metric_type),ar=ai<0?999:ai,br=bi<0?999:bi;
      return ar-br||String(a.metric_type).localeCompare(String(b.metric_type));
    });
    const preview=ordered.map(sourceMetricDetail);
    const source=group.aliases.length>1?`${group.source} ${[...group.aliases].sort().indexOf(group.key)+1}`:group.source;
    return{date:group.date,domain:group.domain,title:group.title,sub:preview.join(' · '),
      review:true,reviewNote:'Permanecem separados das outras versões e não são somados nos cruzamentos entre áreas.',source};
  });
}
function labCollectionIdentity(row,index){
  const lab=String(row.laboratory||'').trim(),source=String(row.source||'').trim();
  const origin=lab||source||String(row.source_record_id||row.id||`registro-${index}`);
  return{lab,source,origin};
}
function ambiguousDateSet(rows=[],dateKey){
  const counts=new Map();
  for(const row of rows){
    const value=row?.[dateKey];
    if(!value)continue;
    const date=day(value);
    counts.set(date,(counts.get(date)||0)+1);
  }
  return new Set([...counts.entries()].filter(([,count])=>count>1).map(([date])=>date));
}
function events(){
  const out=[];
  if(!failed('workouts'))for(const w of workoutRows())out.push({date:w.workout_date,domain:'Treinos',title:w.workout_type||'Treino',sub:w.location||'',source:sourceDisplay(w.source),route:'treinos',kind:'workout',ref:w.source_record_id});
  if(!failed('body')){
    const rows=state.data.body||[],ambiguous=ambiguousDateSet(rows,'measured_at');
    for(const b of rows){
      const review=ambiguous.has(day(b.measured_at));
      out.push({date:b.measured_at,domain:'Composição corporal',title:review?'Composição em revisão':bodyEventTitle(b),review,sub:review?'':bodyEventSub(b),source:sourceDisplay(b.source),route:'bio',kind:'body',ref:b.measured_at});
    }
  }
  if(!failed('labs')){
    const collections=new Map();
    for(const [index,row] of (state.data.labs||[]).entries()){
      const {lab,source,origin}=labCollectionIdentity(row,index),key=`${row.collection_date||''}__${origin}`;
      if(!collections.has(key))collections.set(key,{date:row.collection_date,lab,source,rows:[]});
      collections.get(key).rows.push(row);
    }
    for(const [key,c] of collections)out.push({date:c.date,domain:'Exames',title:'Coleta de exames',sub:countLabel(c.rows.length,'resultado','resultados'),source:sourceDisplay(c.lab||c.source),route:'saude',kind:'labs',ref:key});
  }
  if(!failed('docs'))for(const d of state.data.docs||[])out.push({date:d.document_date,domain:'Documentos',title:d.title||documentLabel(d.document_type),sub:documentLabel(d.document_type),source:sourceDisplay(d.source),route:'saude',kind:'document',ref:d.source_record_id||''});
  if(!failed('nutrition')){
    const rows=state.data.nutrition||[],counts=new Map(),aliases=new Map();
    for(const row of rows){
      const date=day(row.nutrition_date),source=sourceDisplay(row.source),sourceKey=nutritionArchiveSourceKey(row.source);
      const key=JSON.stringify([date,sourceKey]),label=JSON.stringify([date,source]);
      counts.set(key,(counts.get(key)||0)+1);
      if(!aliases.has(label))aliases.set(label,new Set());
      aliases.get(label).add(sourceKey);
    }
    for(const n of rows){
      const date=day(n.nutrition_date),name=sourceDisplay(n.source),sourceKey=nutritionArchiveSourceKey(n.source);
      const review=counts.get(JSON.stringify([date,sourceKey]))>1;
      const peers=aliases.get(JSON.stringify([date,name]));
      const source=peers.size>1?`${name} ${[...peers].sort().indexOf(sourceKey)+1}`:name;
      const total=num(n.calories_kcal),protein=num(n.protein_g);
      out.push({date,domain:'Alimentação',
        title:review?'Alimentação em revisão':total==null||total<0?'Alimentação registrada':`${fmtNum(total,0)} kcal registradas`,
        review,sub:review?'':protein!=null&&protein>=0?`${fmtNum(protein,0)} g de proteína`:'',
        summary:!review&&total>0?`${fmtNum(total,0)} kcal${n.known_partial?' (parcial)':''}`:'',
        source,route:'nutricao',kind:'nutrition',ref:n.source_record_id||'',sourceKey:String(n.source||'').trim()?sourceKey:''});
    }
  }
  if(!failed('activity'))for(const a of state.data.activity||[]){
    out.push({date:a.activity_date,domain:'Atividade',title:activityName(a),sub:activityDetail(a),source:sourceDisplay(a.source)});
  }
  if(!failed('metrics'))for(const m of state.data.metrics||[]){
    if(!presentableMetric(m))continue;
    const domain=m.metric_type==='sleep_duration_h'?'Sono':'Métricas confirmadas';
    out.push({date:day(m.measured_at),domain,title:metricLabels[m.metric_type],sub:metricValueText(m),source:sourceDisplay(m.source)});
  }
  if(!failed('sourceMetrics'))out.push(...sourceMetricEvents(state.data.sourceMetrics||[]));
  if(!failed('treatments'))for(const t of state.data.treatments||[])out.push({date:t.event_date,domain:'Tratamentos',title:t.medication||'Tratamento registrado',source:sourceDisplay(t.source),route:'tratamentos',kind:'treatment',ref:t.source_record_id||''});
  for(const event of out)event.date=validDay(event.date);
  return out.filter(e=>e.date).sort((a,b)=>b.date.localeCompare(a.date)||a.domain.localeCompare(b.domain,'pt-BR'));
}
function item(e){
  const body=`<span>${esc(domainLabel(e.domain))}</span><div><b>${esc(e.title)}</b>${e.sub?`<small>${esc(e.sub)}</small>`:''}${e.source?`<em>${esc(e.source)}</em>`:''}</div>`;
  return e.route?`<button type="button" class="timelineItem rich timelineLink" data-timeline-jump data-timeline-route="${esc(e.route)}" data-timeline-kind="${esc(e.kind||'')}" data-timeline-ref="${esc(e.ref||'')}" data-timeline-date="${esc(e.date)}" data-timeline-source="${esc(e.sourceKey||'')}">${body}</button>`:`<div class="timelineItem rich">${body}</div>`;
}
function crossDomainDays(rows){
  const evidenceRows=rows.filter(e=>!String(e.domain||'').endsWith(' em conferência')&&!contextualDomains.has(e.domain));
  const byDate=new Map();
  for(const e of evidenceRows){if(!byDate.has(e.date))byDate.set(e.date,[]);byDate.get(e.date).push(e);}
  return [...byDate.entries()].map(([date,dayRows])=>({date,rows:dayRows,domains:unique(dayRows.map(r=>r.domain)).sort((a,b)=>a.localeCompare(b,'pt-BR'))})).filter(x=>x.domains.length>=2).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
}
function contextRow(e,showSource=false){
  const source=showSource?(e.source||'Origem não informada'):'';
  const body=`<strong>${esc(domainLabel(e.domain))}</strong><span>${esc(e.title)}</span>${source?`<small>${esc(source)}</small>`:''}`;
  return e.route?`<button type="button" class="timelineContextJump" data-timeline-jump data-timeline-route="${esc(e.route)}" data-timeline-kind="${esc(e.kind||'')}" data-timeline-ref="${esc(e.ref||'')}" data-timeline-date="${esc(e.date)}" data-timeline-source="${esc(e.sourceKey||'')}" aria-label="Abrir ${esc(domainLabel(e.domain))} de ${esc(fmtDate(e.date))}${source?' · '+esc(source):''}">${body}</button>`:`<div>${body}</div>`;
}
function crossDomainCard(entry){
  const preview=[...entry.rows].sort((a,b)=>Number(!!b.route)-Number(!!a.route)||String(a.domain).localeCompare(String(b.domain),'pt-BR')).slice(0,4);
  return `<article class="timelineContextCard"><div class="timelineContextHead"><div><b>${fmtDate(entry.date)}</b><span>${countLabel(entry.domains.length,'área com registros','áreas com registros')}</span></div><div class="timelineDomainChips">${entry.domains.map(d=>`<span>${esc(domainLabel(d))}</span>`).join('')}</div></div><div class="timelineContextRows">${preview.map(row=>contextRow(row,entry.rows.filter(other=>other.domain===row.domain).length>1)).join('')}</div>${entry.rows.length>preview.length?`<small>+ ${countLabel(entry.rows.length-preview.length,'registro neste dia','registros neste dia')}</small>`:''}</article>`;
}
function domainSummary(rows,missing){
  const counts=new Map();for(const row of rows)counts.set(row.domain,(counts.get(row.domain)||0)+1);
  const cards=[...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'pt-BR')).map(([domain,count])=>`<div class="timelineStat"><b>${count}</b><span>${esc(domainLabel(domain))}</span></div>`).join('');
  return `<div class="timelineStats">${cards||'<div class="timelineStat muted"><b>—</b><span>Nenhum registro carregado neste período</span></div>'}${missing.length?'<div class="timelineStat muted"><b>—</b><span>Resumo parcial</span></div>':''}</div>`;
}
function daySummary(rows){
  // A day may span two pages. Describe the whole day and never add sources.
  const groups=new Map();
  for(const row of rows){
    if(!groups.has(row.domain))groups.set(row.domain,[]);
    groups.get(row.domain).push(row);
  }
  const labels=[];
  for(const [domain,one,many] of [['Treinos','treino','treinos'],['Exames','coleta','coletas'],['Composição corporal','avaliação corporal','avaliações corporais']]){
    if(groups.has(domain))labels.push(countLabel(groups.get(domain).length,one,many));
  }
  const food=groups.get('Alimentação'),sleep=groups.get('Sono');
  if(food)labels.push(food.length===1&&food[0].summary||'Alimentação');
  if(sleep)labels.push(sleep.length===1?`${sleep[0].sub} de sono`:'Sono');
  if(groups.has('Tratamentos'))labels.push('Protocolos');
  if(groups.has('Atividade'))labels.push('Atividade');
  if(groups.has('Métricas confirmadas'))labels.push('Medições');
  if(groups.has('Documentos'))labels.push(countLabel(groups.get('Documentos').length,'documento','documentos'));
  for(const [domain,name] of [['Sono em conferência','Sono'],['Hidratação em conferência','Água'],['Alimentação em conferência','Alimentação'],['Métricas em conferência','Medições']]){
    if(groups.has(domain))labels.push(`${name} a conferir`);
  }
  if(labels.length<=3)return labels.join(' · ');
  return [...labels.slice(0,3),`+${countLabel(labels.length-3,'área','áreas')}`].join(' · ');
}
function groupedDay(date,rows,visible){
  const count=visible===rows.length?countLabel(rows.length,'registro','registros'):`${visible} de ${rows.length} registros`;
  return `<details class="timelineDay" data-disclosure="timeline-day-${date}">
    <summary class="timelineDate"><b>${fmtDate(date)}</b><small>${count}</small><span data-day-summary>${esc(daySummary(rows))}</span></summary>
    <div class="timelineDayCard">${rows.slice(0,visible).map(item).join('')}</div>
  </details>`;
}
function monthLabel(value){const index=Number(value)-1;return monthNames[index]||value;}
export function renderTimelineHub(){
  const today=localDay(),period=state.ui.timelinePeriod||'365',cut=period==='all'?null:shift(today,1-Number(period));
  const all=events(),missing=unavailable(),domain=state.ui.timelineDomain||'all',q=norm(state.ui.timelineQuery),limit=Number(state.ui.timelineLimit||50);
  const domains=['all',...unique(all.map(e=>e.domain)).sort((a,b)=>a.localeCompare(b,'pt-BR'))],years=unique(all.map(e=>yearOf(e.date))).filter(Boolean).sort((a,b)=>b.localeCompare(a));
  if(period==='all'&&(!state.ui.timelineYear||!years.includes(state.ui.timelineYear)))state.ui.timelineYear=years[0]||null;
  const yearRows=all.filter(e=>(!cut||e.date>=cut&&e.date<=today)&&(period!=='all'||!state.ui.timelineYear||yearOf(e.date)===state.ui.timelineYear));
  const months=period==='all'?unique(yearRows.map(e=>monthOf(e.date))).filter(Boolean).sort((a,b)=>b.localeCompare(a)):[];
  if(period!=='all'){
    state.ui.timelineMonth=null;state.ui.timelineDate=null;
  }else if(state.ui.timelineMonth&&state.ui.timelineMonth!=='all'&&!months.includes(state.ui.timelineMonth)){
    state.ui.timelineMonth='all';state.ui.timelineDate=null;
  }
  const month=period==='all'?(state.ui.timelineMonth||'all'):'all';
  const monthRows=yearRows.filter(e=>month==='all'||monthOf(e.date)===month);
  const dates=month==='all'?[]:unique(monthRows.map(e=>String(e.date))).filter(Boolean).sort((a,b)=>b.localeCompare(a));
  if(state.ui.timelineDate&&!dates.includes(state.ui.timelineDate))state.ui.timelineDate=null;
  const selectedDate=state.ui.timelineDate||'';
  const periodRows=monthRows.filter(e=>!selectedDate||String(e.date)===selectedDate);
  const matching=periodRows.filter(e=>(domain==='all'||e.domain===domain)&&(!q||norm(`${e.domain} ${domainLabel(e.domain)} ${e.title} ${e.sub||''} ${e.source||''}`).includes(q)));
  const filtered=matching.slice(0,limit),grouped=new Map(),days=[];
  for(const row of matching){
    if(!grouped.has(row.date))grouped.set(row.date,[]);
    grouped.get(row.date).push(row);
  }
  let visible=filtered.length;
  for(const [date,rows] of grouped){
    if(!visible)break;
    const n=Math.min(visible,rows.length);
    days.push(groupedDay(date,rows,n));
    visible-=n;
  }
  const contextDays=crossDomainDays(matching).slice(0,6);
  const historicalControls=period==='all'?`<select id="timelineYear" aria-label="Ano do histórico">${years.map(y=>`<option value="${esc(y)}">${esc(y)}</option>`).join('')}</select><select id="timelineMonth" aria-label="Mês do histórico"><option value="all">Todos os meses</option>${months.map(m=>`<option value="${esc(m)}">${esc(monthLabel(m))}</option>`).join('')}</select>${month!=='all'?`<select id="timelineDate" aria-label="Dia do histórico"><option value="">Todos os dias</option>${dates.map(d=>`<option value="${esc(d)}">${esc(fmtDate(d))}</option>`).join('')}</select>`:''}`:'';
  const scopeLabel=selectedDate?` em ${fmtDate(selectedDate)}`:period==='all'&&state.ui.timelineYear?` em ${esc(month!=='all'?`${monthLabel(month)} de ${state.ui.timelineYear}`:state.ui.timelineYear)}`:cut?` de ${fmtDate(cut)} a ${fmtDate(today)}`:'';
  const verdict=matching.length?`${countLabel(grouped.size,'dia','dias')} com registros${missing.length?' nas áreas carregadas':''}.`:'Nenhum registro para os filtros atuais.';
  const reviewNote=matching.find(row=>row.reviewNote)?.reviewNote;
  const coverage=filtered.length<matching.length?`de ${matching.length} registros`:matching.length===1?'registro':'registros';
  return `<header class="screenTitle domainHeader timelineHeader">
      <button type="button" data-route-back aria-label="Voltar">‹</button>
      <div><h1 tabindex="-1">Histórico</h1><small class="areaDay">Registros${scopeLabel||' de todo o período'}</small><p>${esc(verdict)}</p></div>
    </header>
    ${missing.length?`<div class="errorState"><b>Parte do histórico está indisponível agora.</b><span>A leitura de ${esc(missing.join(', '))} falhou. Atualize para tentar de novo.</span></div>`:''}
    <div class="controls timelineFilters"><select id="timelinePeriod" aria-label="Período do histórico"><option value="90">90 dias</option><option value="365">1 ano</option><option value="all">Histórico</option></select>${historicalControls}<select id="timelineDomain" aria-label="Área do histórico">${domains.map(d=>`<option value="${esc(d)}">${d==='all'?'Todas as áreas':esc(domainLabel(d))}</option>`).join('')}</select><input id="timelineQuery" type="search" aria-label="Buscar no histórico" placeholder="Buscar no histórico" value="${esc(state.ui.timelineQuery)}"></div>
    <div class="timelineSummary"><b>${filtered.length||''}</b><span>${matching.length?coverage:'Sem registros'}${scopeLabel}</span></div>
    <div class="timelineGroups sectionGap">${days.join('')||empty(missing.length?'Nenhum dos registros carregados corresponde aos filtros.':'Nenhum registro corresponde aos filtros.')}</div>
    ${matching.length>filtered.length?`<div class="loadMore"><button type="button" data-timeline-more>Mostrar mais ${countLabel(Math.min(50,matching.length-filtered.length),'registro','registros')}</button></div>`:''}
    <details class="readingDepth" data-reading-about data-disclosure="timeline-about"><summary>Sobre estes dados</summary>
      ${reviewNote?`<p>Registros em conferência. ${esc(reviewNote)}</p>`:''}
      ${matching.some(e=>e.review&&!e.reviewNote)?'<p>Quando há versões conflitantes, nenhuma é escolhida automaticamente.</p>':''}
      <p>Cada dia reúne as áreas com registros. A coincidência das datas não demonstra causa.</p>
    ${matching.length?`<details class="card sectionGap timelineAreaTotals" data-disclosure="timeline-area-totals"><summary>Quantidade de registros por área</summary>${domainSummary(matching,missing)}</details>`:''}
    </details>
    ${contextDays.length?`<details class="card sectionGap timelineContext" data-disclosure="timeline-cross"><summary>Visão cruzada por dia</summary>
      <div class="timelineContextGrid">${contextDays.map(crossDomainCard).join('')}</div></details>`:''}`;
}
