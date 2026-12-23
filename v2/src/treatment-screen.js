import {protocolDates} from './protocol-dates.js';
import {state,esc,fmtDate,norm,unique,countLabel} from './core.js';
import {screenTitle as title} from './product-shell.js';
import {validDay} from './history-tools.js';
import {localHealthDay,medicationContext} from './health-context.js';
import {renderCareFollowup} from './care-followup.js';
import {renderCurrentTreatmentStatus} from './training-plan-view.js';

const empty=text=>`<div class="empty">${esc(text)}</div>`;
const failed=key=>state.domainStatus?.[key]==='error';

const isScheduled=row=>row.event_type==='scheduled';
function query(){return norm(state.ui.treatmentQuery||'');}
function events(){
  const q=query();
  return [...(state.data.treatments||[])].filter(r=>!q||norm(`${r.medication} ${r.source}`).includes(q)).sort((a,b)=>String(b.event_date).localeCompare(String(a.event_date)));
}
function regimens(){
  const q=query();
  return [...(state.data.regimens||[])].filter(r=>!q||norm(`${r.medication} ${r.source} ${r.source_file}`).includes(q)).sort((a,b)=>String(a.medication||'').localeCompare(String(b.medication||''),'pt-BR'));
}
function monthKey(date){return String(date||'').slice(0,7);}
function monthLabel(key){if(!key)return' sem data';const[y,m]=key.split('-');return new Date(Number(y),Number(m)-1,1).toLocaleDateString('pt-BR',{month:'long',year:'numeric'});}
function timing(dates,brief=false){
  const next=dates.next?fmtDate(dates.next):'a confirmar';
  const note=dates.kind==='scheduled'?'Agendada':dates.kind==='estimate'?'Estimativa pelo intervalo documentado de '+countLabel(dates.days,'dia','dias')+'.':dates.past?'A previsão de '+fmtDate(dates.past)+' passou sem novo registro.':dates.reason;
  const label=dates.kind==='scheduled'?'Agendada':dates.kind==='estimate'?'Estimada':'Próxima';
  return `<div class="protocolDates" data-protocol-dates="${dates.kind||'unknown'}"><span data-next-application="${dates.next||''}">${brief?label:'Próxima aplicação'} <b>${next}</b></span>${dates.last?' · última em '+fmtDate(dates.last):''}${brief&&dates.next?'':`<small>${esc(note)}</small>`}</div>`;
}
function itemSummary(name,allEvents,regimen,dates){
  const related=allEvents.filter(r=>r.medication===name).sort((a,b)=>String(a.event_date).localeCompare(String(b.event_date))),first=related[0]?.event_date||null;
  const origins=unique([regimen?.source,regimen?.source_file,...related.map(r=>r.source)].filter(Boolean));
  const latest=related.at(-1);
  return `<article class="protocolSummaryCard">
    <details><summary${dates?'':' data-protocol-dates="unknown"'}><h3>${esc(name)}</h3>${dates?timing(dates,true):''}</summary>
      ${dates?.kind==='estimate'?`<p>Estimativa pelo intervalo documentado de ${countLabel(dates.days,'dia','dias')}.</p>`:''}
      ${latest?`<p>${esc(medicationContext(latest))}</p>`:''}
      <p>${countLabel(related.length,'registro','registros')}${first?' desde '+fmtDate(first):''} · ${origins.length?esc(origins.join(' · ')):'Origem não detalhada.'}</p>
    </details>
  </article>`;
}

// The overview uses the dates already computed for the individual rows.
function lead(dates,firstDate,mostRecent){
  const first=[...dates].filter(([,d])=>firstDate&&d.next===firstDate);
  const kinds=new Set(first.map(([,d])=>d.kind));
  const status=kinds.size===1?(kinds.has('scheduled')?'Agendada':'Estimada'):'Agendada ou estimada';
  const lastLabel=first.every(([,d])=>d.last===mostRecent)?'Último registro em ':'Último registro geral em ';
  return `<section class="clNext" data-protocol-verdict>
    <div>Próxima aplicação ${firstDate?`<span>${status}</span>`:''}</div>
    ${firstDate?`<time datetime="${firstDate}">${fmtDate(firstDate)}</time><h2>${esc(first.map(([name])=>name).join(' · '))}</h2>`:'<h2>Sem próxima data confirmada.</h2>'}
    ${mostRecent?`<p>${lastLabel}${fmtDate(mostRecent)}</p>`:''}
  </section>`;
}

export function renderTreatmentHub(){
  if(failed('treatments')||failed('regimens'))return `<section class="clProtocols">${title('Protocolos')}<div class="errorState"><b>O histórico de protocolos não carregou completamente.</b><span>Os demais dados continuam disponíveis. Tente atualizar para carregar esta área novamente.</span></div></section>`;
  const allEvents=state.data.treatments||[],allRegimens=state.data.regimens||[],filteredEvents=events(),filteredRegimens=regimens(),names=unique([...allRegimens.map(r=>r.medication),...allEvents.map(r=>r.medication)]).filter(Boolean).sort((a,b)=>String(a).localeCompare(String(b),'pt-BR')),filteredNames=names.filter(name=>{const q=query();return !q||norm(name).includes(q)||filteredEvents.some(r=>r.medication===name)||filteredRegimens.some(r=>r.medication===name);}),groups=new Map();
  for(const r of filteredEvents){if(isScheduled(r))continue;const k=monthKey(r.event_date);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
  const regimenByName=new Map(allRegimens.map(r=>[r.medication,r]));
  const today=localHealthDay(),applications=allEvents.filter(row=>row.event_type==='application'&&validDay(row.event_date)===row.event_date&&row.event_date<=today);
  const intervals=state.domainStatus.protocolIntervals==='ready'?state.data.protocolIntervals:null;
  const dates=new Map(names.map(name=>[name,protocolDates(name,allEvents,allRegimens,intervals,today)]));
  // A scheduled first application is a dated row even without a prior event.
  const dated=[],undated=[];
  for(const name of filteredNames){
    const timing=dates.get(name),known=timing.next||timing.last;
    const list=known?dated:undated;
    list.push(itemSummary(name,applications,regimenByName.get(name),known?timing:null));
  }
  const firstDate=[...dates.values()].map(d=>d.next).filter(Boolean).sort()[0];
  const mostRecent=applications.reduce((last,row)=>row.event_date>last?row.event_date:last,'');
  const lastApplications=applications.filter(row=>row.event_date===mostRecent);
  const nextDate=allEvents.filter(row=>row.event_type==='scheduled'&&validDay(row.event_date)===row.event_date&&row.event_date>=today).map(row=>row.event_date).sort()[0];
  const nextEvents=nextDate?allEvents.filter(row=>row.event_type==='scheduled'&&row.event_date===nextDate):[];
  const care=renderCareFollowup(state.data.docs||[],state.domainStatus?.docs,{nutritionPlans:state.data.nutritionPlans||[],nutritionPlanStatus:state.domainStatus?.nutritionPlans});
  return `<section class="clProtocols">${title('Protocolos')}
    ${lead(dates,firstDate,mostRecent)}
    <section class="clList">
      <h2>Seus protocolos</h2>
      <p>Confira as datas estimadas no plano vigente.</p>
      <input id="treatmentQuery" type="search" aria-label="Buscar protocolo ou origem" placeholder="Buscar protocolo ou origem" value="${esc(state.ui.treatmentQuery||'')}">
      <div class="protocolSummaryGrid">
        ${dated.join('')}
        ${undated.length?`<div role="group" data-protocol-undated aria-labelledby="undatedLabel"><p id="undatedLabel">Sem aplicação registrada</p>${undated.join('')}</div>`:''}
        ${filteredNames.length?'':empty(query()?'Nenhum registro corresponde à busca.':'Nenhum protocolo registrado.')}
      </div>
    </section>
    ${renderCurrentTreatmentStatus(state.data,state.domainStatus)}
    <div class="clHistory">
    <details data-disclosure="protocol-applications"><summary>Aplicações e agendamentos</summary>
    <section class="card sectionGap" data-latest-applications><div class="cardHead"><div><h2>Últimas aplicações</h2>${mostRecent?`<time datetime="${esc(mostRecent)}">${fmtDate(mostRecent)}</time>`:''}</div></div>${lastApplications.map(row=>`<p><b>${esc(row.medication||'Aplicação registrada')}</b> · ${esc(medicationContext(row))}</p>${dates.has(row.medication)?timing(dates.get(row.medication)):''}`).join('')||empty('Nenhuma aplicação registrada até hoje.')}</section>
    ${nextEvents.length?`<section class="card sectionGap" data-next-protocol><h2>Próximo evento agendado</h2>${nextEvents.map(row=>`<p><b>${esc(row.medication||'Evento agendado')}</b> · ${fmtDate(nextDate)}${row.local_time?' · '+esc(row.local_time):''}</p>`).join('')}</section>`:''}
    </details>
    <details data-disclosure="protocol-events"><summary>Histórico de eventos</summary>
    <section class="card sectionGap"><div class="cardHead"><div><b>Linha do tempo de eventos</b><small>Somente ocorrências históricas efetivamente registradas.</small></div></div><div class="timelineGroups">${[...groups.entries()].map(([month,items])=>`<section class="timelineDay"><div class="timelineDate"><b>${esc(monthLabel(month))}</b><span>${countLabel(items.length,'registro','registros')}</span></div><div class="card timelineDayCard">${items.map(r=>`<div class="timelineItem rich"><span>${fmtDate(r.event_date)}</span><div><b>${esc(r.medication||'Registro de protocolo')}</b><em>${esc(medicationContext(r))}</em><details><summary>Sobre estes dados</summary><p>Data, horário e local são registros históricos, não recomendações.</p><small>${esc(r.source||'Origem não informada')}</small></details></div></div>`).join('')}</div></section>`).join('')||empty('Nenhum evento histórico corresponde à busca.')}</div></section>
    </details>
    ${care?`<details data-disclosure="protocol-care"><summary>Acompanhamento da consulta</summary>${care}</details>`:''}
    </div>
    <p class="footerNote">Protocolos são usados apenas como contexto temporal. Cadastro de contexto não significa uso atual, e o aplicativo não fornece instruções de uso ou mudança de tratamento.</p></section>`;
}
