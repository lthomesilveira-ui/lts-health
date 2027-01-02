import {esc,fmtDate,norm,countLabel} from './core.js';
import {ageOf,ageLabel} from './daily-review.js';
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
  return word||({above:'Acima da faixa',below:'Abaixo da faixa',within:'Dentro da faixa'}[m.position]||m.reason||'Sem classificação');
}
function row(m,change=false){
  const actual=m.current!=null?dec(m.current)+(m.unit==='%'?'':' ')+esc(m.unit||''):'';
  const value=change?dec(m.previous)+' → '+actual:actual;
  const reason=flagged(m)&&m.movement==='farther'?(m.position==='above'?'Subiu acima da faixa':'Caiu abaixo da faixa'):status(m);
  return `<button type="button" class="lrResult" data-lab-summary-marker="${esc(m.key)}" data-reading="${priority(m)}"${m.movement==='left'?' data-lab-alert="left"':''}>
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
  // Disjoint report positions. Clinical ordering is used only for sorting
  // highlights, never to move an unclassified observation into a range.
  const groups={outside:[],within:[],unknown:[]};
  for(const m of [...markers].sort(comparePriority))groups[flagged(m)?'outside':m.position].push(m);
  const labels={outside:'Fora da faixa',within:'Dentro da faixa',unknown:'Conferir no laudo'};
  const featured=new Set(largest.map(m=>m.key));
  const stats=Object.entries(labels).map(([key,label])=>{
    const rows=groups[key],others=rows.filter(m=>!featured.has(m.key));
    const highlighted=rows.length-others.length;
    const note=highlighted?`<p>${countLabel(highlighted,'marcador já aparece','marcadores já aparecem')} nos destaques.</p>`:'';
    return `<details class="lrTier" data-tier="${key}" data-disclosure="lab-${key}"><summary><i></i>${label}<b>${rows.length}</b></summary>
      ${!rows.length?'<p>Nenhum resultado neste grupo.</p>':note}${others.map(m=>row(m)).join('')}</details>`;
  }).join('');
  const coverage=classified?outside.length+' de '+classified+' fora da faixa':'Sem faixa para classificar';
  const basis=classified?'Só comparamos resultados com valor exato e uma faixa aplicável do laudo.':
    'Nenhum marcador reuniu um valor exato e uma faixa aplicável do laudo.';
  return `<section class="ltsLabVerdict lrOverview" aria-labelledby="labVerdictTitle" data-lab-total="${total}" data-lab-classified="${classified}" data-lab-outside="${outside.length}" data-lab-unknown="${groups.unknown.length}">
    <div class="lrDate">Última coleta <time datetime="${date}">${fmtDate(date)}</time><b data-lab-age>${ageLabel(ageOf(date,localDay()))}</b></div>
    <h2 id="labVerdictTitle"><strong class="lrCount">${countLabel(total,'marcador','marcadores')} na coleta</strong></h2>
    ${!selected?`<div class="lrTiers">${stats}</div>
    <p class="lrBasis">${basis}${groups.unknown.length?' “Conferir no laudo” indica falta de informação para classificar. Esses resultados ficam fora da contagem de alterações.':''}</p>
    ${largest.length?`<h3>Destaques entre coletas</h3>
       <p class="lrWindow">${fmtDate(previousDate)} a ${fmtDate(date)}</p>
       <div class="ltsLabVerdictChanges">${largest.map(m=>row(m,true)).join('')}</div>`:
       `<p>${!previousDate?'Sem coleta anterior no período.':'Sem mudanças que possam ser comparadas nas duas últimas coletas.'}</p>`}
    ${reminder(date)}
    <div data-reading-note><b>Como organizamos os resultados</b><p>${esc(coverage)}.</p>
      <p>${countLabel(total,'marcador','marcadores')} na coleta · ${groups.unknown.length} sem classificação. Cada marcador conta uma vez. Resultados divergentes, sem valor exato ou sem faixa única ficam em “Conferir no laudo”.</p>
      <p>Mostramos até três mudanças entre as duas últimas coletas. Só comparamos o mesmo exame, laboratório, método, unidade e faixa. Uma variação isolada não determina um diagnóstico.</p>
    </div>`:''}</section>`;
}
