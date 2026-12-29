import {documentedNutritionPlanForDate} from './documented-nutrition-plan.js';
import {state,sb,fixtureMode,num,esc,fmtDate,fmtNum} from './core.js';
import {validDay} from './history-tools.js';
import {localHealthDay} from './health-context.js';

export const goalFields=[['calories_kcal','Energia diária','kcal',20000],['protein_g','Proteína diária','g',2000],['carbs_g','Carboidratos diários','g',3000],['fat_g','Gorduras diárias','g',2000],['fiber_g','Fibra diária','g',500],['water_ml','Água diária','mL',30000]];
export function documentedWaterBase(row){
  try{const m=JSON.parse(row?.notes||'');return m.type==='documented_water_base'&&validDay(m.documented_on)&&validDay(row.effective_from)===validDay(m.documented_on)&&m.date_basis==='document_update'&&m.clinical_start==='not_explicit'&&typeof m.source==='string'&&m.source.trim()&&Number.isInteger(m.source_page)&&m.source_page>0&&typeof row.water_ml!=='boolean'&&num(row.water_ml)>0?m:null;}catch{return null;}
}
export function waterReferenceForDate(rows,date,status){
  const dateKey=validDay(date);if(status!=='ready'||!dateKey)return null;
  const numeric=v=>v==null||typeof v==='boolean'||String(v).trim()===''||!Number.isFinite(Number(v))?null:Number(v);
  const eligible=(rows||[]).filter(r=>validDay(r.effective_from)&&validDay(r.effective_from)<=dateKey).sort((a,b)=>validDay(b.effective_from).localeCompare(validDay(a.effective_from)));
  if(!eligible.length)return null;const latest=eligible.filter(r=>validDay(r.effective_from)===validDay(eligible[0].effective_from));
  if(latest.length!==1||goalReferenceMeta(latest[0])||numeric(latest[0].water_ml)==null||numeric(latest[0].water_ml)<=0)return null;
  const row=latest[0],doc=documentedWaterBase(row);if(isProtectedGoalReference(row)&&!doc)return null;
  return {value:numeric(row.water_ml),effectiveFrom:validDay(row.effective_from),dateBasis:doc?'document_update':'personal_target',documentedOn:doc?.documented_on||null,notes:doc?`${doc.source}, página ${doc.source_page}. Data de atualização do documento; início clínico não explicitado. ${doc.exercise_addition||''}`:String(row.notes||''),row};
}
export function goalReferenceMeta(row){
  try{const m=JSON.parse(row?.notes||'');return m.type==='historical_protocol'&&validDay(m.documented_on)&&m.current_validity==='unconfirmed'?m:null;}catch{return null;}
}
export function historicalGoalReference(rows,date=localHealthDay()){
  const row=(rows||[]).filter(r=>goalReferenceMeta(r)&&r.effective_from<=date).sort((a,b)=>a.effective_from.localeCompare(b.effective_from)).at(-1);
  return row?{row,meta:goalReferenceMeta(row)}:null;
}
export function goalForDate(rows,date){return (rows||[]).filter(r=>!isProtectedGoalReference(r)&&validDay(r.effective_from)&&r.effective_from<=date).sort((a,b)=>a.effective_from.localeCompare(b.effective_from)).at(-1)||null;}
export function validateGoals(input,today=localHealthDay()){
  const effective_from=validDay(input.effective_from);
  if(!effective_from||effective_from>today)throw new Error('Informe uma data de início válida, até hoje.');
  const result={effective_from};
  for(const[key,label,,max]of goalFields){const raw=input[key];const v=raw==null||String(raw).trim()===''?null:num(String(raw).replace(',','.'));if(raw!=null&&String(raw).trim()!==''&&(v==null||v<=0||v>max))throw new Error(`${label}: informe um valor positivo válido ou deixe em branco.`);result[key]=v;}
  result.notes=String(input.notes||'').trim().slice(0,500);
  return result;
}
// Preserve source records even when their metadata is incomplete. Presentation
// validation must not turn a damaged reference into an editable personal goal.
export function isProtectedGoalReference(row){
  try{return ['historical_protocol','documented_water_base'].includes(JSON.parse(row?.notes||'').type);}catch{return false;}
}
const referenceKeys=['calories_kcal','protein_g','water_ml'];
const referenceLabels=['Energia · kcal','Proteína · g','Água · mL'];
const readySet=row=>referenceKeys.every(key=>num(row?.[key])>0);

export function confirmedReferences(store={data:state.data,status:state.domainStatus},today=localHealthDay()){
  const row=store.status.goals==='ready'&&goalForDate(store.data.goals,today);
  return readySet(row)?row:null;
}

// A reference comes from the current personal entry or, for an unset field,
// the verified document. Diary totals and previous averages are never targets.
export function referencesForDate(goals,status,today,plan){
  if(status.goals!=='ready')return {};
  const personal=goalForDate(goals,today),targets={},sources={};
  for(const key of referenceKeys){
    const own=num(personal?.[key])>0;
    const date=own?personal.effective_from:plan?.referenceDate;
    if(!date||date>today||(!own&&status.nutritionPlans!=='ready'))continue;
    const value=num(own?personal[key]:plan.daily_targets[key]?.value);
    if(!(value>0))continue;
    targets[key]=value;
    sources[key]={date,preview:!own,origin:own?'Meta pessoal desde '+fmtDate(date):'Plano de '+fmtDate(date)+' · a confirmar'};
  }
  return {targets:Object.keys(targets).length?targets:null,sources,personal,confirmed:readySet(personal)};
}

export function dailyReferences(store,today){
  const plan=documentedNutritionPlanForDate(store.data.nutritionPlans,today,store.status.nutritionPlans);
  return referencesForDate(store.data.goals,store.status,today,plan);
}

// Match the diary's precision before computing a balance. Imported readings
// can carry extra decimal places that would otherwise change the rounded gap.
export function dailyAmount(key,value,target){
  if(value==null)return null;
  const scale=key==='protein'||target!=null&&!Number.isInteger(Number(target))?10:1;
  return Math.round(Number(value)*scale)/scale;
}

// Only compare against the current denominator when it covers the observed
// dates. A mean of former personal goals belongs in the history, never as
// a second current target. New plans cannot be applied retroactively.
export function periodReference(refs,goals,field,week,metric){
  const target=refs.targets?.[field],source=refs.sources?.[field];
  if(!source||metric.incomplete||!metric.count)return {};
  if(source.preview)return source.date<=week.bounds.start?{target}:{reason:'Plano recebido depois do início da semana'};
  const values=metric.used.map(p=>num(goalForDate(goals,p.date)?.[field]));
  if(values.every(value=>value===target))return {target};
  if(!values.every(value=>value>0))return {reason:values.some(value=>value>0)?'Referência parcial':'Sem referência no período'};
  return {reason:'A meta mudou',historical:values.reduce((sum,t)=>sum+t,0)/values.length};
}

export function referenceEditor(store,today,refs=dailyReferences(store,today)){
  if(store.status.goals!=='ready')return '';
  const source=refs.sources?.protein_g;
  if(refs.confirmed)return `<small class="daySource" data-reference-origin>${esc(source.origin)}</small>`;
  if(store.status.nutritionPlans==='loading')return '';
  if(store.data.goals.some(r=>r.effective_from===today)){
    return '<button type="button" class="daySource" data-route="nutricao">Revisar as metas de hoje em Nutrição</button>';
  }
  const fields=referenceKeys.map((key,i)=>{
    const value=refs.targets?.[key];
    return `<label>${referenceLabels[i]}<input type="text" inputmode="decimal" required autocomplete="off" id="ref-${key}" name="${key}" value="${esc(value==null?'':String(value).replace('.',','))}"></label>`;
  }).join('');
  const shared=source&&referenceKeys.every(key=>refs.sources[key]?.origin===source.origin);
  const label=refs.targets?'Revisar referências do plano':'Definir referências';
  const origins=shared?'<p>'+esc(source.origin)+'</p>':referenceKeys.map((key,i)=>refs.sources?.[key]?
    `<p>${referenceLabels[i].split(' · ')[0]} · ${esc(refs.sources[key].origin)}</p>`:'').join('');
  return `<details class="wkReferences" data-disclosure="confirm-references"><summary data-reference-origin aria-label="${esc(label)} · confirmar ou editar">${esc(label)}</summary>
    <form id="confirmReferences" data-day="${today}">${origins}<p>Confira os valores para usar a partir de hoje, ${fmtDate(today)}.</p>
      <div>${fields}</div><button type="submit">Confirmar referências</button><small role="status"></small>
    </form></details>`;
}

let confirming=false;
export async function confirmReferences(form){
  const store=state.week,today=localHealthDay();
  if(confirming||!store||store.owner!==state.session?.user?.id||!store.owner||
     form.dataset.day!==today||confirmedReferences(store,today))throw new Error('stale_reference');
  const input=Object.fromEntries(new FormData(form));
  const personal=goalForDate(store.data.goals,today);
  const values={effective_from:today,carbs_g:personal?.carbs_g,fat_g:personal?.fat_g,fiber_g:personal?.fiber_g};
  for(const key of referenceKeys){
    const raw=String(input[key]??'').trim();
    const clean=/^\d{1,3}(\.\d{3})+(,\d)?$/.test(raw)?raw.replaceAll('.',''):raw;
    if(!/^\d+([,.]\d)?$/.test(clean)||!(Number(clean.replace(',','.'))>0)){
      const field=form.elements.namedItem(key);
      field.setCustomValidity('Informe um número positivo com até uma casa decimal.');
      field.oninput=()=>field.setCustomValidity('');
      field.reportValidity();
      return false;
    }
    values[key]=clean;
  }
  confirming=true;
  try{
    await persistGoals(validateGoals(values,today),store,true);
    return true;
  }finally{confirming=false;}
}

export async function saveGoals(form){
  return persistGoals(validateGoals(Object.fromEntries(new FormData(form))),{data:state.data,status:state.domainStatus});
}
async function persistGoals(values,store,insertOnly=false){
  if(!state.session?.user?.id)throw new Error('Entre novamente para salvar suas metas.');
  if(fixtureMode)throw new Error('Metas não são salvas no modo de demonstração.');
  if(store.status.goals!=='ready')throw new Error('Aguarde o carregamento das metas ou atualize a página antes de salvar.');
  const protectedMessage='Esta data contém uma referência histórica ou documentada que deve ser preservada. Escolha outra data para suas metas; alterar a fonte exige uma revisão específica.';
  if((store.data.goals||[]).some(row=>row.effective_from===values.effective_from&&isProtectedGoalReference(row)))throw new Error(protectedMessage);
  const userId=state.session.user.id;
  let current;
  try{
    const result=await sb.from('health_personal_goals').select('effective_from,notes').eq('user_id',userId).eq('effective_from',values.effective_from).maybeSingle();
    if(result.error)throw result.error;
    current=result.data;
    if(current&&(current.effective_from!==values.effective_from||(current.notes!==null&&typeof current.notes!=='string')))throw new Error('Invalid goal reference');
  }catch{throw new Error('Não foi possível conferir a referência atual desta data. Nenhuma meta foi salva; atualize e tente novamente.');}
  if(isProtectedGoalReference(current))throw new Error(protectedMessage);
  if(state.session?.user?.id!==userId||insertOnly&&(current||store!==state.week||localHealthDay()!==values.effective_from))throw new Error('stale_reference');
  // Never upsert a reference by date. A concurrent insert must fail rather than
  // overwrite it; an update must still match the source metadata just checked.
  let query;
  if(current){
    query=sb.from('health_personal_goals').update(values).eq('user_id',userId).eq('effective_from',values.effective_from);
    query=current.notes===null?query.is('notes',null):query.eq('notes',current.notes);
  }else query=sb.from('health_personal_goals').insert({...values,user_id:userId});
  const {data,error}=await query.select('effective_from,calories_kcal,protein_g,carbs_g,fat_g,fiber_g,water_ml,notes').single();
  if(error)throw new Error('Não foi possível salvar. Suas metas anteriores continuam preservadas.');
  if(state.session?.user?.id!==userId)throw new Error('stale_reference');
  const replace=rows=>[...(rows||[]).filter(r=>r.effective_from!==data.effective_from),data];
  state.data.goals=replace(store.data.goals);
  state.domainStatus.goals='ready';
  if(state.week?.owner===userId){
    state.week.data.goals=replace(state.week.data.goals||store.data.goals);
    state.week.status.goals='ready';
  }
  return data;
}
export function goalComparison(rows,goals,key,dateField='date'){
  const paired=rows.flatMap(r=>{const actual=num(r[key]),target=num(goalForDate(goals,r[dateField])?.[key]);return actual!=null&&target>0?[{date:r[dateField],actual,target}]:[];});
  if(!paired.length)return {count:0,actual:null,target:null,delta:null,paired};
  const actual=paired.reduce((s,r)=>s+r.actual,0)/paired.length,target=paired.reduce((s,r)=>s+r.target,0)/paired.length;
  return {count:paired.length,actual,target,delta:actual-target,paired};
}
export function renderGoals(){
  const row=goalForDate(state.data.goals,localHealthDay())||{};
  const historical=!confirmedReferences()&&historicalGoalReference(state.data.goals);
  const unavailable=state.domainStatus.goals!=='ready';
  const documented=(state.data.goals||[]).filter(r=>documentedWaterBase(r)).sort((a,b)=>a.effective_from.localeCompare(b.effective_from)).at(-1),doc=documentedWaterBase(documented);
  return `<details class="ltsGoalSettings" data-disclosure="personal-goals"><summary><span><b>Suas metas</b><small>${unavailable?'Metas indisponíveis nesta atualização':row.effective_from?`Vigentes desde ${fmtDate(row.effective_from)}`:historical?`Protocolo histórico de ${fmtDate(historical.meta.documented_on)} preservado`:'Use os valores definidos com seu profissional'}</small></span><i>＋</i></summary>${historical?`<p>Referências recuperadas de ${esc(historical.meta.source)} · ${fmtDate(historical.meta.documented_on)}. A vigência atual não foi confirmada; elas não são aplicadas como metas atuais ou retroativas.</p>`:''}${doc?`<p><b>Base de água documentada em ${fmtDate(doc.documented_on)}: ${fmtNum(documented.water_ml,0)} mL/dia.</b> ${esc(doc.source)}, página ${esc(doc.source_page)}. A data é a atualização do documento; início clínico não explicitado. Há adicional conforme exercício, não calculado automaticamente.</p>`:''}<form id="personalGoalsForm"><p>As metas são referências informadas por você. Campos em branco ficam sem meta. Uma nova data preserva o histórico; salvar na mesma data atualiza essa versão.</p><label>Válidas desde<input name="effective_from" type="date" required max="${localHealthDay()}" value="${esc(row.effective_from||localHealthDay())}"></label><div class="ltsGoalsGrid">${goalFields.map(([key,label,unit,max])=>`<label>${label} · ${unit}<input name="${key}" type="number" min="0.1" max="${max}" step="0.1" inputmode="decimal" value="${esc(row[key]??'')}" aria-label="${label} em ${unit}"></label>`).join('')}</div><label>Referência da meta<input name="notes" maxlength="500" value="${esc(row.notes||'')}" placeholder="Ex.: plano alimentar e data da consulta"></label><button type="submit" ${unavailable?'disabled':''}>Salvar metas</button><p id="personalGoalsMessage" role="status" aria-live="polite">${esc(state.ui.personalGoalsMessage||'')}</p></form>${state.data.goals?.length?`<details><summary>Histórico de metas</summary>${[...state.data.goals].sort((a,b)=>b.effective_from.localeCompare(a.effective_from)).map(r=>`<p><b>${fmtDate(r.effective_from)}</b>${goalReferenceMeta(r)?' · referência histórica':documentedWaterBase(r)?' · base documentada; início clínico não explicitado':''} · ${goalFields.filter(([k])=>num(r[k])!=null).map(([k,l,u])=>`${l}: ${fmtNum(r[k],0,1)} ${u}`).map(esc).join(' · ')||'Sem metas a partir desta data'}</p>`).join('')}</details>`:''}</details>`;
}
