import {state,esc,fmtDate} from './core.js';
import {dailyFoodInsights,foodInsights} from './insight-food.js';
import {trainingInsights} from './insight-training.js';
import {contextFor,linkEditor} from './insight-protocol.js';
import {dailyPoints,shift} from './week-model.js';

const arrow='<i aria-hidden="true"></i>';
const score=(a,b)=>b.score-a.score||a.id.localeCompare(b.id);
const info=i=>`<small class="ixContext">${esc(i.period)} · ${esc(i.sample)} · confiança ${esc(i.confidence.toLowerCase())}</small>`;
function evidence(i){
  return `<div class="ixEvidence">${i.details.filter(Boolean).map(s=>'<p>'+esc(s)+'</p>').join('')}</div>`;
}
export function insightOfDay(store,today){
  // Today uses the small, already reconciled recent window. Rank only
  // closed observations so logging another glass never rotates the card.
  const items=dailyFoodInsights(store,today);
  const candidates=items.filter(i=>!i.empty).sort(score);
  let i=candidates[0];
  if(!i&&store.status.workouts==='ready'&&store.status.sets==='ready'&&store.status.exercises==='ready')
    i=trainingInsights(store.data,store.status,today).find(x=>x.id==='volume'&&!x.empty);
  if(!i)return '';
  return `<details class="ixDay" data-daily-insight="${i.id}" data-disclosure="day-cross">
    <summary><span class="ixKicker">Insight do dia ${arrow}</span>
      <b>${esc(i.dailyHeadline||i.headline)}</b>
      <span class="ixTip">${esc(i.dailyHeadline?i.dailyAction:i.action)}</span>
    </summary>${info(i.dailyHeadline?i.dailyContext:i)}${evidence(i)}
    <button type="button" data-route="evolucao">Ver Progresso ›</button>
  </details>`;
}
function article(i){
  return `<details class="ixArticle" data-insight="${i.id}" data-disclosure="insight-${i.id}">
    <summary><span class="ixKicker">${esc(i.title)}${arrow}</span>
      <b>${esc(i.headline)}</b><span class="ixTip">${esc(i.action)}</span>
      ${info(i)}</summary>
    ${evidence(i)}
  </details>`;
}
function invitations(data,status,today){
  const start=shift(today,-28),recent=d=>d>=start&&d<today;
  const count=days=>new Set(days.filter(recent)).size;
  const body=status.body==='ready'?data.body||[]:[];
  const weights=count(body.filter(r=>Number(r.weight_kg)>0).map(r=>r.measured_at?.slice(0,10)));
  const bio=body.filter(r=>Number(r.skeletal_muscle_mass_kg)>0&&Number(r.body_fat_pct)>0)
    .map(r=>r.measured_at?.slice(0,10)).filter(d=>d&&d<=today).sort().at(-1);
  const hrv=status.sourceMetrics==='ready'?(data.sourceMetrics||[]).filter(r=>r.metric_type==='hrv_sdnn_ms'&&
    ['candidate','canonical'].includes(r.canonical_status)&&Number(r.value)>0&&r.metric_date<=today)
    .map(r=>r.metric_date).sort().at(-1):null;
  const canCheck=['sourceMetrics','waterEntries','nutrition'].every(k=>status[k]==='ready');
  const water=canCheck?dailyPoints('water',{data:{...data,water:(data.sourceMetrics||[]).filter(r=>recent(r.metric_date))},status:{...status,water:'ready'}},today):null;
  const wet=water?[...water].filter(([d,p])=>d>=shift(today,-21)&&d<today&&!p.partial&&!p.ambiguous&&p.value>0).length:null;
  const days=n=>n+(n===1?' dia':' dias');
  const items=[
    ['Água e desempenho',wet==null?'Confira o diário.':wet?days(wet)+' com água nas últimas 3 semanas.':'Sem volume nos últimos 21 dias.',
     'Anote a água por 2 a 3 semanas para comparar com seus treinos.','data-route="hoje"','Abrir diário'],
    ['Recuperação após treinar',hrv?'Último registro em '+fmtDate(hrv)+'.':'',
      'Se o relógio permitir, registre a variação dos batimentos pela manhã por 4 a 6 semanas.','data-route="dados"','Conferir fontes'],
    ['Gasto e alimentação',status.body==='ready'?days(weights)+' com peso nas últimas 4 semanas.':'',
      'Pese-se em condições parecidas 3 a 4 vezes por semana. Isso ajuda a conferir a estimativa de gasto.','data-entry="body"','Anotar peso'],
    ['Proteína e massa magra',bio?'Última avaliação em '+fmtDate(bio)+'.':'',
      'Para acompanhar a tendência, repita a cada 6 a 8 semanas no mesmo aparelho, pela manhã, em jejum e antes de treinar.','data-entry="body"','Anotar avaliação']
  ];
  return `<details class="ixLink" data-disclosure="ix-invite"><summary>O que vale registrar</summary>
    ${items.map(([what,fact,tip,attr,cta])=>`<div class="ixInvitation"><b>${what}</b><p>${esc(fact)} ${tip}</p><button type="button" ${attr}>${cta} ›</button></div>`).join('')}
  </details>`;
}
function linked({link,insight:i},idx){
  return `<details data-linked-result class="ixArticle" data-disclosure="ix-pair-${idx}">
    <summary><span class="ixKicker">${esc(i?.title||'Vínculo a revisar')}${arrow}</span>
      <b>${esc(i?.headline||'Confira o protocolo e escolha novamente o marcador.')}</b>
      ${i?'<span class="ixTip">'+esc(i.action)+'</span>'+info(i):''}</summary>
    ${i?evidence(i):''}
    <button type="button" data-unlink-marker="${esc(JSON.stringify(link))}">Remover ligação deste aparelho</button>
    <small role="status"></small></details>`;
}
export function progressInsights(today){
  const {data,domainStatus:status}=state;
  const ctx=contextFor(data,status,today,state.session?.user?.id);
  const items=[...foodInsights(data,status,today),...trainingInsights(data,status,today)];
  // Historical gap pairs can be much older than the current period.
  const visible=items.filter(x=>!x.empty&&x.id!=='gaps').sort(score).slice(0,5);
  const more=items.filter(i=>!visible.includes(i)).sort(score);
  return `<section class="ixPanel" data-insight-section id="insights" aria-labelledby="ixTitle">
    <h2 id="ixTitle">Insights</h2>
    ${ctx.items.map(linked).join('')}
    <div data-primary-insights>${visible.map(article).join('')}</div>
    ${!visible.length?'<p>Ainda faltam dias com registros em comum. Comece pelas refeições e pelos treinos.</p>':''}
    ${more.map(i=>i.empty?`<details class="ixLink" data-disclosure="ix-empty-${i.id}"><summary>${esc(i.title)}</summary>
      <p>${esc(i.headline)} ${esc(i.action)}</p>${evidence(i)}<button type="button" data-route="${i.id==='volume'?'treinos':i.id==='sleep'?'dados':i.id==='balance'?'bio':'nutricao'}">Ver registros ›</button></details>`:
      `<details class="ixLink" data-disclosure="ix-extra-${i.id}"><summary>${i.id==='gaps'?'O que acontece após uma pausa?':esc(i.title)}</summary>
      <b>${esc(i.headline)}</b>${info(i)}${evidence(i)}<p>${esc(i.action)}</p></details>`).join('')}
    ${linkEditor(ctx)}${invitations(data,status,today)}
  </section>`;
}
