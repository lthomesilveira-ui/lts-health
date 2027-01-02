import {shift} from './week-model.js';
import {currentChecklist} from './protocol-register.js';
import {state,esc,fmtDate,norm,unique,countLabel} from './core.js';
import {screenTitle as title} from './product-shell.js';
import {localHealthDay,medicationContext} from './health-context.js';
import {renderCareFollowup} from './care-followup.js';
import {renderCurrentTreatmentStatus} from './training-plan-view.js';

const empty=text=>`<div class="empty">${esc(text)}</div>`;
const refresh='<button type="button" class="ptAction" data-home-refresh>Atualizar lista</button>';
const search=()=>norm(state.ui.treatmentQuery||'');
const timingLabel=kind=>kind==='scheduled'?'Agendada':kind==='estimate'?'Estimada':'Próxima';

function timing(dates,brief=false){
  const next=dates.next?fmtDate(dates.next):'a confirmar';
  const note=dates.kind==='scheduled'?'Agendada':dates.kind==='estimate'?'Estimativa pelo intervalo documentado de '+countLabel(dates.days,'dia','dias')+'.':dates.past?'A previsão de '+fmtDate(dates.past)+' passou sem novo registro.':dates.reason;
  return `<div class="protocolDates" data-protocol-dates="${dates.kind||'unknown'}"><span data-next-application="${dates.next||''}">${brief?timingLabel(dates.kind):'Próxima aplicação'} <b>${next}</b></span>${dates.last?' · última em '+fmtDate(dates.last):''}${brief?'':`<small>${esc(note)}</small>`}</div>`;
}
function register(item,model,manual=false){
  if(item.done)return '<span class="ptDone">✓ Registrado</span>';
  if(!model.ready||!item.eligible)return manual?'':'<span class="ptReview">A conferir</span>';
  const text=manual?'Registrar hoje':'Registrar';
  return `<button type="button" class="ptAction" data-register-protocol="${esc(item.key)}" data-protocol-day="${model.today}"${manual?' data-protocol-manual="true"':''}
    aria-label="${text} · ${esc(item.name)} · ${fmtDate(model.today)}"${model.busy?' disabled':''}>${text}</button>`;
}
function itemSummary(item,model){
  const {name,dates}=item,known=dates.next||dates.last;
  const related=model.events.filter(row=>row.medication===name&&row.event_type==='application').sort((a,b)=>a.event_date.localeCompare(b.event_date));
  return `<article class="protocolSummaryCard">
    <details data-disclosure="protocol-item-${esc(item.key)}"><summary${known?'':' data-protocol-dates="unknown"'}><div><h3>${esc(name)}</h3>${known?timing(dates,true):''}</div></summary>
      ${!item.expected&&!item.done&&item.eligible&&model.ready?`<div class="ptManual"><small>Só se já ocorreu hoje, ${fmtDate(model.today)}.</small>${register(item,model,true)}</div>`:''}
      ${related.length?`<p>Último registro · ${esc(medicationContext(related.at(-1)))}</p><p>${countLabel(related.length,'registro')} desde ${fmtDate(related[0].event_date)}</p>`:''}
    </details>
  </article>`;
}
function lead(model){
  const {today,items}=model;
  const list=items.filter(item=>item.done||item.expected);
  const pending=list.filter(item=>!item.done);
  const next=items.map(item=>item.dates.next).filter(date=>date>today).sort()[0];
  const imminent=next&&next<=shift(today,6);
  const upcoming=imminent?items.filter(item=>item.dates.next===next):[];
  const forecasts=['scheduled','estimate'].map(kind=>{
    const group=upcoming.filter(item=>item.dates.kind===kind);
    if(!group.length)return '';
    return `<small data-upcoming-kind="${kind}">Data ${kind==='scheduled'?'agendada':'estimada'} · <time datetime="${next}">${fmtDate(next)}</time></small>${group.map(item=>`<span>${esc(item.name)}</span>`).join('')}`;
  }).join('');
  const message=!model.ready?'Atualize a lista para conferir os registros.':
    pending.length?'Confira os registros de hoje.':
    list.length?'Os itens de hoje estão registrados.':
    !items.length?'Nenhum protocolo registrado.':
    model.issues||items.some(item=>item.dates.past)?'Confira as datas dos protocolos.':
    imminent?'Veja a próxima aplicação.':next?'Próxima aplicação prevista após os próximos 7 dias.':'A próxima aplicação ainda não tem data confirmada.';
  return `<section class="clNext ptToday" data-protocol-verdict>
    <h2>${message}</h2>
    <header>Hoje · ${fmtDate(today)}</header>
    ${list.length?`<ul class="ptItems">${list.map(item=>`<li><div><b>${esc(item.name)}</b>
      ${item.expected?`<small>${timingLabel(item.expected)}</small>`:''}</div>${register(item,model)}</li>`).join('')}</ul>`:''}
    ${pending.some(item=>item.eligible)&&model.ready?'<p>Registre somente o que já ocorreu.</p>':''}
    ${!model.ready||pending.some(item=>!item.eligible)?refresh:''}
    ${forecasts?`<aside>${forecasts}</aside>`:''}
    ${!items.length&&model.ready?'<button type="button" data-route="dados" class="ptBrowse">Ver dados e fontes</button>':''}
    <p role="status" aria-live="polite">${model.busy?'Salvando registro…':esc(model.message)}</p>
  </section>`;
}
function adherence(model){
  const a=model.adherence;
  const heading=a.scheduled?'Adesão aos registros':'Ritmo semanal';
  const description=a.scheduled?'Agendamentos com registro do mesmo item na mesma data. Cada item conta uma vez por dia.':
    'Itens com intervalo semanal documentado e aplicação na semana anterior. Cada item conta uma vez se houver registro na semana, sem supor um dia específico.';
  return `<details class="ptRate" data-disclosure="protocol-adherence" data-protocol-adherence>
    <summary><span><b>${heading}</b><small>${fmtDate(a.start).slice(0,5)} a ${fmtDate(a.end)}</small>
      ${a.total?`<small>${a.covered} de ${a.total} ${a.scheduled?(a.total===1?'agendamento':'agendamentos'):(a.total===1?'item':'itens')} com registro</small>`:'<small>Sem agenda suficiente para calcular</small>'}
      </span>${a.percent===null?'':`<strong>${a.percent}%</strong>`}</summary>
    <p data-reading-note>Últimos 7 dias encerrados. ${description} Uma lacuna no diário não comprova que a aplicação foi omitida.</p>
    ${a.rows.map(row=>`<p><b>${esc(row.name)}</b>${row.date?' · '+fmtDate(row.date):''} · ${row.done?'Registrado':'Sem registro'}</p>`).join('')}
    ${model.issues?'<p>Itens com registros conflitantes ou horários distintos ficaram fora da conta.</p>':''}
  </details>`;
}

export function renderTreatmentHub(){
  if(['treatments','regimens'].some(key=>state.domainStatus[key]!=='ready'))return `<section class="clProtocols">${title('Protocolos')}<div class="errorState"><b>O histórico de protocolos não carregou.</b>${refresh}</div></section>`;
  const today=localHealthDay(),model=currentChecklist(today),{events,regimens,items}=model;
  const q=search(),filtered=items.filter(item=>!q||norm(item.name).includes(q)||[...events,...regimens].some(row=>row.medication===item.name&&norm(row.source).includes(q)));
  const groups=new Map(),dates=new Map(items.map(item=>[item.name,item.dates]));
  const selectedNames=new Set(filtered.map(item=>item.name));
  for(const row of events.slice().sort((a,b)=>b.event_date.localeCompare(a.event_date))){
    if(row.event_type==='scheduled'||!selectedNames.has(row.medication))continue;
    const month=row.event_date.slice(0,7);
    if(!groups.has(month))groups.set(month,[]);
    groups.get(month).push(row);
  }
  const dated=[],undated=[];
  for(const item of filtered)(item.dates.next||item.dates.last?dated:undated).push(itemSummary(item,model));
  const applications=events.filter(row=>row.event_type==='application');
  const mostRecent=applications.map(row=>row.event_date).sort().at(-1);
  const lastApplications=applications.filter(row=>row.event_date===mostRecent);
  const nextDate=items.filter(item=>item.dates.kind==='scheduled').map(item=>item.dates.next).sort()[0];
  const nextEvents=nextDate?events.filter(row=>row.event_type==='scheduled'&&row.event_date===nextDate):[];
  const care=renderCareFollowup(state.data.docs||[],state.domainStatus?.docs,{nutritionPlans:state.data.nutritionPlans||[],nutritionPlanStatus:state.domainStatus?.nutritionPlans});
  const monthLabel=key=>new Date(key+'-01T12:00:00Z').toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});
  return `<section class="clProtocols">${title('Protocolos')}
    ${lead(model)}
    ${model.ready&&items.length?adherence(model):''}
    ${items.length?`<details class="readingDepth" data-disclosure="protocol-catalog"><summary>${model.ready&&items.some(item=>item.eligible&&!item.done&&!item.expected)?'Ver protocolos e registrar hoje':'Ver protocolos'}</summary>
      <section class="clList" id="protocol-list">
      ${items.length>5||q?`<input id="treatmentQuery" type="search" aria-label="Buscar protocolo ou origem" placeholder="Buscar protocolo ou origem" value="${esc(state.ui.treatmentQuery||'')}">`:''}
      <div class="protocolSummaryGrid">
        ${dated.join('')}
        ${undated.length?`<div role="group" data-protocol-undated aria-labelledby="undatedLabel"><p id="undatedLabel">Sem aplicação registrada</p>${undated.join('')}</div>`:''}
        ${filtered.length?'':empty('Nenhum registro corresponde à busca.')}
      </div>
    </section></details>`:''}
    <div class="clHistory">
    <details data-disclosure="protocol-applications"><summary>Aplicações e agendamentos</summary>
    <section class="card sectionGap" data-latest-applications><div class="cardHead"><div><h2>Últimas aplicações</h2>${mostRecent?`<time datetime="${mostRecent}">${fmtDate(mostRecent)}</time>`:''}</div></div>${lastApplications.map(row=>`<p><b>${esc(row.medication)}</b> · ${esc(medicationContext(row))}</p>${timing(dates.get(row.medication))}`).join('')||empty('Nenhuma aplicação registrada até hoje.')}</section>
    ${nextEvents.length?`<section class="card sectionGap" data-next-protocol><h2>Próximo evento agendado</h2>${nextEvents.map(row=>`<p><b>${esc(row.medication)}</b> · ${fmtDate(nextDate)}${row.local_time?' · '+esc(row.local_time):''}</p>`).join('')}</section>`:''}
    </details>
    <details data-disclosure="protocol-events"><summary>Histórico de eventos</summary>
    <section class="card sectionGap"><div class="timelineGroups">${[...groups.entries()].map(([month,rows])=>`<section class="timelineDay"><div class="timelineDate"><b>${esc(monthLabel(month))}</b><span>${countLabel(rows.length,'registro')}</span></div><div class="card timelineDayCard">${rows.map(row=>`<div class="timelineItem rich"><span>${fmtDate(row.event_date)}</span><div><b>${esc(row.medication)}</b><em>${esc(medicationContext(row))}</em><small>${esc(row.source||'Origem não informada')}</small></div></div>`).join('')}</div></section>`).join('')||empty('Nenhum evento histórico corresponde à busca.')}</div></section>
    </details>
    ${care?`<details data-disclosure="protocol-care"><summary>Acompanhamento da consulta</summary>${care}</details>`:''}
    <details data-reading-about data-disclosure="protocol-about"><summary>Sobre estes dados</summary>
      ${unique([...regimens,...events].map(r=>r.source).filter(Boolean)).map(source=>`<p>${esc(source)}</p>`).join('')}
      ${renderCurrentTreatmentStatus(state.data,state.domainStatus)}
      <p>Cadastro de contexto não significa uso atual. Datas estimadas usam os intervalos documentados e não orientam mudanças no tratamento.</p></details>
    </div></section>`;
}
