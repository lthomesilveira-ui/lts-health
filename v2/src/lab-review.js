import {esc,fmtDate,norm,countLabel} from './core.js';
import {localDay,shift} from './week-model.js';

// Presentation order for the consultation. Never supply a range or override
// a laboratory reading. Only the existing same-method comparator supplies a trend.
const deltaRank={crossed:6,left:5,farther:4,unchanged:3,closer:2,returned:1,inside:0};
const flagged=m=>m.position==='above'||m.position==='below';
const hematology=m=>/^(hematocrito|hemoglobina)$/.test(norm(m.label));
const group=m=>hematology(m)?3:
  /^(glicose|hemoglobina glicada|creatinina|potassio|sodio|plaquetas|leucocitos|neutrofilos|ldl|ureia|tgo|tgp|colesterol ldl|triglicerides)\b/.test(norm(m.label))?2:
  /^acido ascorbico\b/.test(norm(m.label))?0:1;
export function priority(m){
  if(m.position==='unknown')return 'unknown';
  if(flagged(m))return hematology(m)||['left','farther','crossed'].includes(m.movement)||group(m)===2?'attention':'monitor';
  return m.movement==='returned'?'monitor':'within';
}
const rank={attention:3,monitor:2,within:1,unknown:0};
export function comparePriority(a,b){
  return rank[priority(b)]-rank[priority(a)]||Number(flagged(b))-Number(flagged(a))||
    group(b)-group(a)||(deltaRank[b.movement]??-1)-(deltaRank[a.movement]??-1)||
    a.label.localeCompare(b.label,'pt-BR');
}
const dec=n=>Number(n).toLocaleString('pt-BR',{maximumSignificantDigits:10});
function status(m){
  const word={left:'Saiu da faixa',farther:'Mais longe da faixa',returned:'Voltou à faixa',inside:'Na faixa em ambas',
    closer:'Mais perto da faixa',unchanged:'Ainda fora da faixa',crossed:'Cruzou a faixa'}[m.movement];
  return word||({above:'Acima da faixa',below:'Abaixo da faixa',within:'Dentro da faixa'}[m.position]||'Conferir laudo');
}
function row(m,change=false){
  const actual=m.current!=null?dec(m.current)+(m.unit==='%'?'':' ')+esc(m.unit||''):'';
  const value=change?dec(m.previous)+' → '+actual:actual;
  const reason=flagged(m)&&m.movement==='farther'?(m.position==='above'?'Subiu acima da faixa':'Caiu abaixo da faixa'):status(m);
  return `<button type="button" class="lrResult" data-lab-${change?'':'summary-'}marker="${esc(m.key)}" data-reading="${priority(m)}"${m.movement==='left'?' data-lab-alert="left"':''}>
    <span>${esc(m.label)}</span><b>${value}</b><small>${esc(reason)}</small></button>`;
}
function reminder(date){
  const today=localDay(),tomorrow=shift(today,1);
  return `<details class="lrReminder" data-disclosure="lab-reminder"><summary>Combinar a próxima coleta <span>Lembrar</span></summary>
    <p>Escolha quando falar com seu médico sobre a próxima coleta. A última foi em ${fmtDate(date)}.</p>
    <label>Dia do lembrete<input aria-label="Dia do lembrete" type="date" min="${today}" value="${tomorrow}" required></label>
    <button type="button" data-collection-reminder>Adicionar ao calendário</button>
    <small role="status">Abra o arquivo e confirme no calendário. A data é do lembrete.</small></details>`;
}
export function downloadCollectionReminder(button){
  const root=button.closest('.lrReminder'),input=root.querySelector('input');
  input.min=localDay();
  if(!input.reportValidity())return;
  const day=input.value.replaceAll('-','');
  const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  const body=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//LTS Health//Lembrete//PT','BEGIN:VEVENT',
    'UID:coleta-'+day+'@lts-health','DTSTAMP:'+stamp,'DTSTART:'+day+'T090000','DURATION:PT15M',
    'SUMMARY:Combinar a próxima coleta com o médico','BEGIN:VALARM','TRIGGER:PT0S',
    'ACTION:DISPLAY','DESCRIPTION:Combinar a próxima coleta','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([body],{type:'text/calendar;charset=utf-8'}));
  a.href=url;a.download='lembrete-coleta.ics';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  root.querySelector('[role=status]').textContent='Confirme o lembrete de '+fmtDate(input.value)+' às 9h no seu calendário.';
}
export function renderCollectionSummary(summary,selected){
  const {date,previousDate,total,classified,outside,largest,markers}=summary;
  if(!date)return '';
  const groups={attention:[],monitor:[],within:[],unknown:[]};
  for(const m of [...markers].sort(comparePriority))groups[priority(m)].push(m);
  const {attention,monitor,unknown}=groups;
  const important=attention.filter(hematology).map(m=>m.label.toLocaleLowerCase('pt-BR'));
  const advice=important.length?'Leve '+important.join(' e ')+' ao médico.':
    outside.length?'Converse com seu médico sobre os resultados fora da faixa.':
    !classified?'Confira os resultados no laudo com seu médico.':
    monitor.length?'Alguns resultados voltaram à faixa do laudo.':'Os resultados com faixa disponível estão dentro dela.';
  const coverage=classified?outside.length+' de '+classified+' fora da faixa':'Sem faixa para classificar';
  const labels={attention:'Atenção',monitor:'Acompanhar',within:'Tranquilo',unknown:'Conferir no laudo'};
  const notes={attention:'Leve à consulta os resultados fora da faixa que merecem uma conversa primeiro.',
    monitor:'Resultados fora da faixa ou que voltaram a ela. Reveja a evolução na consulta.',
    within:'Dentro da faixa indicada nesta coleta. O médico considera também seus sintomas e histórico.',
    unknown:'Faltou uma faixa ou um valor único para fazer a comparação. Confira o laudo original.'};
  const stats=Object.keys(labels).map(k=>{
    const rows=groups[k];
    if(k==='unknown'&&!rows.length)return '';
    return `<details class="lrTier" data-tier="${k}" data-disclosure="lab-${k}"><summary><i></i>${labels[k]}<b>${rows.length}</b></summary>
     <p>${rows.length?notes[k]:'Nenhum resultado neste grupo.'}</p>${rows.map(m=>row(m)).join('')}</details>`;
  }).join('');
  return `<section class="ltsLabVerdict lrOverview" aria-labelledby="labVerdictTitle" data-lab-total="${total}" data-lab-classified="${classified}" data-lab-outside="${outside.length}">
    <h2 id="labVerdictTitle">${esc(advice)}</h2>
    <div class="lrDate">Última coleta <time datetime="${date}">${fmtDate(date)}</time></div>
    <strong class="lrCount">${coverage}</strong>
    ${!selected?`<p class="lrBasis">${classified?'Só entram no cálculo os resultados com valor e faixa do laudo.':'Confira o laudo original.'}</p>
    <div class="lrTiers">${stats}</div>
    ${largest.length?`<h3>Mudanças para discutir</h3>
       <p class="lrWindow">${fmtDate(previousDate)} → ${fmtDate(date)}</p>
       <div class="ltsLabVerdictChanges">${largest.map(m=>row(m,true)).join('')}</div>`:
       `<p>${!previousDate?'Sem coleta anterior no período.':'Sem mudanças que possam ser comparadas nas duas últimas coletas.'}</p>`}
    ${reminder(date)}
    <details data-disclosure="lab-verdict" class="lrHow"><summary>Como organizamos os resultados</summary>
      <p>${countLabel(total,'marcador','marcadores')} na coleta${unknown.length?' · '+unknown.length+' sem classificação':''}. Cada marcador conta uma vez. O cálculo usa os ${classified} com faixa e valor identificados.</p>
      <p>A lista organiza a conversa com o médico. A ordem considera a faixa do laudo, o hemograma, exames de acompanhamento e mudanças de faixa. O médico avalia a importância para você.</p>
      <p>Mostramos até três mudanças entre as duas últimas coletas. Só comparamos o mesmo exame, laboratório, método, unidade e faixa. Uma variação isolada não determina um diagnóstico.</p>
    </details>`:''}</section>`;
}
