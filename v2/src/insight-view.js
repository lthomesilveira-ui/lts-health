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
  // A training-day contrast uses just the latest week, even when its
  // parent insight compares two weeks. Keep the label tied to the headline.
  const context=i.dailyHeadline?i.dailyContext:i;
  return `<details class="ixDay" data-daily-insight="${i.id}" data-disclosure="day-cross">
    <summary><span class="ixKicker">Insight do dia ${arrow}</span>
      <b>${esc(i.dailyHeadline||i.headline)}</b>
      <span class="ixTip">${esc(i.dailyHeadline?i.dailyAction:i.action)}</span>
      <small class="ixContext">confiança ${esc(context.confidence.toLowerCase())} · ${esc(context.period)}</small>
    </summary><small class="ixSample">${esc(context.sample)}</small>${evidence(i)}
    <button type="button" data-route="evolucao">Ver Progresso ›</button>
  </details>`;
}
function article(i){
  return `<details class="ixArticle" data-insight="${i.id}" data-confidence="${esc(i.confidence)}" data-disclosure="insight-${i.id}">
    <summary><span class="ixKicker">${esc(i.title)}${arrow}</span>
      <b>${esc(i.headline)}</b><small class="ixContext">${esc(i.period)}</small></summary>
    <span class="ixTip">${esc(i.action)}</span>
    <button type="button" data-route="${i.id==='volume'?'treinos':i.id==='sleep'?'dados':i.id==='balance'?'bio':'nutricao'}">Ver registros ›</button>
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
    ['Água',wet==null?'':wet?days(wet)+' com água nas últimas 3 semanas':'Sem registro nos últimos 21 dias',
      'Anote por 2 a 3 semanas para comparar com o desempenho nos treinos.','data-route="hoje"','Abrir diário'],
    ['Variabilidade da frequência cardíaca pela manhã',hrv?'Último registro em '+fmtDate(hrv):'',
      'Se o relógio medir a variação entre batimentos, acompanhe por 4 a 6 semanas para avaliar a recuperação.','data-route="dados"','Conferir fontes'],
    ['Pesagem',status.body==='ready'?(weights?days(weights)+' com peso nas últimas 4 semanas':'Sem pesagem nas últimas 4 semanas'):'',
      'Pese-se em condições parecidas 3 a 4 vezes por semana para conferir a estimativa de gasto.','data-entry="body"','Anotar peso'],
    ['Bioimpedância',bio?'Última avaliação em '+fmtDate(bio):'',
      'Compare proteína e massa magra a cada 6 a 8 semanas. Use o mesmo aparelho, de manhã, em jejum e antes de treinar.','data-entry="body"','Anotar avaliação']
  ];
  return `<section data-insight-invitations aria-labelledby="ixInvitations">
    <h3 id="ixInvitations">O que vale registrar</h3>
    ${items.map(([what,,,attr,cta],index)=>`<div class="ixInvitation">
      <b>${what}</b><button type="button" ${attr}>${cta} ›</button>
      <p>${['Para comparar com os treinos.','Para acompanhar a recuperação.','Para conferir o gasto estimado.','Para acompanhar a massa magra.'][index]}</p>
    </div>`).join('')}
    <div data-reading-note><b>O que vale registrar</b>
      ${items.map(([what,fact,tip])=>'<p>'+esc([what,fact,tip].filter(Boolean).join(' · '))+'</p>').join('')}
    </div>
  </section>`;
}
function linked({link,insight:i},idx){
  return `<details data-linked-result class="ixArticle" data-disclosure="ix-pair-${idx}">
    <summary><span class="ixKicker">${esc(i?.title||'Vínculo a revisar')}${arrow}</span>
    </summary>
    <b>${esc(i?.headline||'Confira o protocolo e escolha novamente o marcador.')}</b>
    ${i?'<p>'+esc(i.action)+'</p><div data-reading-note><b>'+esc(i.title)+'</b>'+info(i)+evidence(i)+'</div>':''}
    <button type="button" data-unlink-marker="${esc(JSON.stringify(link))}">Remover ligação deste aparelho</button>
    <small role="status"></small></details>`;
}
export function progressInsights(today,previouslyComputed=null){
  const {data,domainStatus:status}=state;
  const ctx=contextFor(data,status,today,state.session?.user?.id);
  const items=[...(previouslyComputed||foodInsights(data,status,today)),...trainingInsights(data,status,today)];
  const strong=i=>!(previouslyComputed&&i.monthComparison)&&!i.empty&&['Alta','Moderada'].includes(i.confidence)&&
    !/ainda n[aã]o|sem base|n[aã]o d[aá] para/i.test(i.headline);
  // The five answers already give this week's protein average. Don't
  // headline a second copy of it as a seasonal or density comparison.
  const visible=items.filter(i=>strong(i)&&i.id!=='gaps'&&
    !(i.id==='season'&&i.headline.includes('nesta semana'))&&
    !(i.id==='density'&&i.headline.includes('ficou em'))).sort(score).slice(0,3);
  const more=items.filter(i=>!visible.includes(i)).sort(score);
  return `<section class="ixPanel" data-insight-section id="insights" aria-labelledby="ixTitle">
    <h2 id="ixTitle">Análises</h2>
    <div data-primary-insights>${visible.map(article).join('')}</div>
    ${more.length?`<details class="ixLink" data-disclosure="insight-archive">
      <summary>Outras comparações</summary>
      ${more.map(i=>`<div class="pgPastInsight"><b>${esc(i.title)}</b><p>${esc(i.headline)}</p>
       <p>${esc(i.action)}</p><button type="button" data-route="${i.id==='volume'?'treinos':i.id==='sleep'?'dados':i.id==='balance'?'bio':'nutricao'}">Ver registros ›</button></div>`).join('')}
    </details>`:''}
    ${ctx.items.map(linked).join('')}
    ${linkEditor(ctx)}${invitations(data,status,today)}
    <div data-reading-note><b>Análises</b>${[...visible,...more].map(i=>'<h4>'+esc(i.title)+'</h4>'+info(i)+evidence(i)).join('')}</div>
  </section>`;
}
