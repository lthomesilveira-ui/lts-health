import {esc,fmtDate,fmtNum,num} from './core.js';
import {dailyAmount,referencesForDate,periodReference} from './personal-goals.js';
import {documentedNutritionPlanForDate} from './documented-nutrition-plan.js';
import {diaryReadings,readings} from './week-model.js';
import {healthDashboardComparisonRule} from './health-dashboard-model.js';

const fields=[
  ['energy','Energia','calories_kcal','kcal'],
  ['protein','Proteína','protein_g','g'],
  ['water','Água','water_ml','mL']
];
const list=new Intl.ListFormat('pt-BR',{type:'conjunction'});
const amount=(value,unit,decimals=0)=>fmtNum(value,0,decimals)+' '+unit;
const titleCase=text=>text.charAt(0).toUpperCase()+text.slice(1);
const hasIssue=point=>point.ambiguous||point.mealPending||point.needsReview;

// The denominator is the one in Hoje. Never apply today's goal backwards or
// compare a mean based on N days with a reference available on fewer days.
export function nutritionVerdict(week,goals,status,plan){
  const available=status.goals==='ready',refs=referencesForDate(goals,status,week.today,plan),current=refs.personal;
  const rows=fields.map(([key,label,field,unit])=>{
    const m=week.metrics[key],value=m.value,count=m.count;
    const source=refs.sources?.[field];
    const row={key,label,unit,value,count,partial:m.incomplete,target:null,delta:null,
      origin:source?.origin,preview:Boolean(source?.preview),reference:refs.targets?.[field]};
    if(!count){
      if(m.incomplete)return null;
      row.message=m.points.some(hasIssue)?'A conferir':m.points.some(p=>p.partial)?'Só registros parciais':'Sem registro';
      return row;
    }
    if(m.incomplete||!available)return row;
    Object.assign(row,periodReference(refs,goals,field,week,m));
    if(!row.target)return row;
    row.delta=Math.round((value-row.target)*10)/10;
    return row;
  }).filter(Boolean);
  const compared=rows.filter(row=>row.delta!=null);
  const preview=compared.some(row=>row.preview);
  const clauses=[];
  for(const [side,text] of [[-1,'abaixo'],[1,'acima'],[0,'na referência']]){
    const names=compared.filter(row=>Math.sign(row.delta)===side).map(row=>row.label.toLocaleLowerCase('pt-BR'));
    if(names.length)clauses.push(list.format(names)+' '+text);
  }
  let verdict;
  if(compared.length)verdict=titleCase(clauses.length===3?list.format(clauses):clauses.join(', '))+(compared.every(row=>row.delta!==0)?' da referência.':'.');
  else if(rows.some(row=>row.partial)||!rows.length)verdict='Leitura parcial, sem dados suficientes para comparar.';
  else if(rows.every(row=>!row.count))verdict='Sem totais confirmados nos dias encerrados.';
  else if(!available)verdict='As referências não carregaram para a comparação.';
  else if(current?.effective_from===week.today)verdict='As referências começam hoje e o período termina ontem.';
  else if(current||plan)verdict='A referência não cobre todos os dias registrados.';
  else verdict='Confirme as referências na tela Hoje para comparar.';
  return {rows,verdict,preview,compared:compared.length>0,current,refs};
}

// Rank like-for-like percentages, never calories against grams. A sparse
// week can report recorded amounts but cannot support a weekly priority.
function diagnosis(week,{rows,verdict}){
  const {minimumDays,minimumCoverage}=healthDashboardComparisonRule;
  const enough=Math.max(minimumDays,Math.ceil(week.bounds.days*minimumCoverage));
  const ranked=rows.filter(r=>r.count>=enough&&r.delta!=null&&r.target>0)
    .map(r=>({...r,percent:100*r.value/r.target})).sort((a,b)=>a.percent-b.percent);
  const first=ranked[0];
  if(!first||first.delta>=0)return {sentence:verdict,bottleneck:null};
  const {key,label,unit,value,percent}=first;
  const name=label.toLocaleLowerCase('pt-BR');
  const ratio=percent>=99.5?'quase 100%':percent>0&&percent<.5?'menos de 1%':fmtNum(percent,0)+'%';
  const goal=first.preview?'da referência do plano':'da meta';
  // Equal displayed percentages cannot justify singling out a winner.
  const unique=ranked.length>1&&Math.round(percent)<Math.round(ranked[1].percent);
  const prior=week.metrics[key].previous;
  const change=prior==null?null:Math.round(value)-Math.round(prior);
  const trend=change==null?'':change===0?' e média estável de '+amount(value,unit)+' por dia':
    (change<0?' e queda':' e alta')+' na média diária desde a semana anterior, de '+amount(prior,unit)+' para '+amount(value,unit);
  // A tie gets the general verdict, with each safe pair in the comparison.
  if(ranked.length>1&&!unique)return {sentence:verdict,bottleneck:null};
  const lead=unique?'A '+name+' foi o gargalo da semana, com ':'A média de '+name+' ficou em ';
  return {sentence:lead+ratio+' '+goal+trend+'.',bottleneck:unique?key:null};
}

function weekFacts(period,verdict){
  const {start,end,days}=period.bounds;
  const result={start,end,days,preview:Boolean(verdict.preview)};
  for(const [key,label,field,unit] of fields){
    const m=period.metrics[key],row=verdict.rows.find(r=>r.key===key);
    const source=verdict.refs.sources?.[field];
    result[key]={label,unit,value:m.value,count:m.count,target:verdict.refs.targets?.[field]??null,
      origin:source?.origin,preview:Boolean(source?.preview),
      delta:row?.delta??null,partial:m.incomplete,previous:m.previous??null};
  }
  return result;
}

// Hoje loads each source metric separately. Other screens use the full
// archive. Both adapters preserve the day's provenance and diary decisions.
export function nutritionAdvice(data,status,today){
  const read=date=>!Object.hasOwn(status,'sourceMetrics')&&(Object.hasOwn(status,'energy')||Object.hasOwn(status,'protein'))
    ?readings({data,status},'7',date):diaryReadings(data,status,'7',date);
  const period=read(today),prior=read(period.bounds.start);
  const describe=window=>nutritionVerdict(window,data.goals||[],status,
    documentedNutritionPlanForDate(data.nutritionPlans,window.today,status.nutritionPlans));
  const current=describe(period),week=weekFacts(period,current),previous=weekFacts(prior,describe(prior));
  const {refs}=current;
  const day={date:period.today,preview:Object.values(refs.sources||{}).some(s=>s.preview)};
  for(const [key,label,field,unit] of fields){
    const m=period.metrics[key],point=m.today;
    const partial=m.incomplete||Boolean(hasIssue(point));
    const target=num(refs.targets?.[field]);
    const value=point.ambiguous?null:dailyAmount(key,point.value,target);
    day[key]={label,unit,value,count:value==null?0:1,target,partial,
      origin:refs.sources?.[field]?.origin,preview:Boolean(refs.sources?.[field]?.preview),
      delta:!partial&&value!=null&&target>0?Math.round((value-target)*10)/10:null};
    previous[key].comparable=m.previous!=null;
  }
  return {...diagnosis(period,current),week,previous,today:day,preview:week.preview};
}

function previousWeek(week,rows){
  const safe=rows.filter(r=>week.metrics[r.key].previous!=null);
  if(!safe.length)return '';
  const previous=week.metrics[safe[0].key].previousBounds;
  const pairs=safe.map(({key,label,value,count,unit})=>'<p><b>'+label+'</b> · '+
    amount(week.metrics[key].previous,unit)+' → '+amount(value,unit)+' por dia · '+count+'/7 dias em cada semana</p>');
  return '<details class="nvPrior" data-nutrition-comparison data-disclosure="nutrition-previous-week">'+
    '<summary>Comparar com a semana anterior</summary><p>De '+fmtDate(previous.start)+' a '+fmtDate(previous.end)+
    ' em comparação com os dias acima.</p>'+pairs.join('')+
    '<p>Só entram médias com ao menos cinco dias registrados, nos mesmos dias da semana e nas mesmas fontes.</p></details>';
}

const glyphs={
  energy:'<path d="M12.5 2.5C13 7 6 9.5 6 14a6.2 6.2 0 1 0 12.4 0c0-2.7-1.2-4.5-2.3-5.7-.1 1.6-.6 2.5-1.4 3.1.5-3.6-.6-6.8-2.2-8.9Z"/><path d="M10 19.9c-1.8-2.5.7-4.2 2.2-6 1.8 2.2 3.3 4.4 1.9 6"/>',
  protein:'<path d="M9 4h6l3 5.3-3 5.2H9L6 9.3 9 4Zm6 10.5 3 5.2h3M9 14.5l-3 5.2H3M6 9.3H2m16 0h4"/>',
  water:'<path d="M12 2.5c-2.1 3.4-6.8 8-6.8 12.1a6.8 6.8 0 1 0 13.6 0C18.8 10.5 14.1 5.9 12 2.5Z"/><path d="M8.6 14.7c.1 1.5 1 2.6 2.3 3"/>'
};
function verdictRow(row,compared){
  const {key,label,value,unit,count,target,delta}=row;
  const coverage=count+'/7 dias'+(row.partial?' · parcial':'');
  // Missing diary entries are not zero intake, including on the empty track.
  const empty=count===0&&value==null&&row.message==='Sem registro';
  const gap=delta==null||delta===0?'':(Math.abs(delta)<.5?'&lt;1 '+unit:amount(Math.abs(delta),unit));
  const balance=empty?'Sem registro':delta==null?'':delta===0?'Na referência':gap+(delta<0?' abaixo':' acima');
  const result=value==null?'<strong class="nvMissing">'+(empty?'—':esc(row.message))+'</strong>':
    '<strong class="nvValue">'+fmtNum(value,0,0)+' <span>'+unit+'</span></strong>';
  const goal=target!=null?'Referência '+amount(target,unit):row.historical!=null?'Meta atual '+amount(row.reference,unit):(compared&&row.reason||'');
  const history=row.historical==null?'':`<details class="nvTargetHistory" data-disclosure="nutrition-goal-${key}">
    <summary>A meta mudou</summary><p>Nos dias registrados · ${amount(Math.abs(value-row.historical),unit)} ${value<row.historical?'abaixo':value>row.historical?'acima':'de diferença'} · Referência média ${amount(row.historical,unit)}</p>
  </details>`;
  const proportion=empty?0:delta!=null&&target>0&&value!=null?Math.min(100,Math.max(0,value/target*100)):null;
  return `<li data-week-intake="${key}"><div class="nvLabel"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${glyphs[key]}</svg>${label}</span><small>${coverage}</small></div>
    <div class="nvReading">${result}<div class="nvBalance"${empty?' data-nv-empty':''}>${balance}${goal?`<small>${esc(goal)}</small>`:''}</div></div>
    ${proportion==null?'':`<div class="nvTrack" aria-hidden="true"><span style="width:${proportion.toFixed(2)}%"></span></div>`}${history}</li>`;
}

export function renderNutritionVerdict(week,goals,status,plan,controls=''){
  const result=nutritionVerdict(week,goals,status,plan);
  const {rows,preview,compared,current}=result;
  const {sentence}=diagnosis(week,result);
  const origins=rows.filter(r=>r.delta!=null);
  const source=new Set(origins.map(r=>r.origin)).size===1?origins[0].origin:
    origins.map(r=>r.label+' · '+r.origin).join('. ');
  const sourceLabel=preview&&origins.every(r=>r.preview)?'Plano a confirmar':'Referências';
  const exact=rows.filter(r=>r.delta!=null&&[r.value,r.target,r.delta].some(v=>!Number.isInteger(v)))
    .map(r=>`<p>${r.label} · média ${amount(r.value,r.unit,1)} · referência ${amount(r.target,r.unit,1)}${r.delta?' · '+amount(Math.abs(r.delta),r.unit,1)+(r.delta<0?' abaixo':' acima'):''}</p>`).join('');
  const dates=fmtDate(week.bounds.start)+' a '+fmtDate(week.bounds.end);
  const currentNote=!compared&&current?fields.filter(([,,field])=>num(current[field])>0)
    .map(([key,,field,unit])=>amount(current[field],unit)+(key==='protein'?' de proteína':key==='water'?' de água':'')).join(' · '):'';
  // Keep today's native diary separate from the closed-day averages.
  const water=week.metrics.water,point=water.today;
  const todayWater=point.ambiguous?'A conferir':point.value!=null?amount(point.value,'mL')+(water.incomplete?' · parcial':''):'';
  return `<section class="nutritionIntake nutritionVerdict" aria-label="Médias de consumo" data-nutrition-week>
    <h2 data-nutrition-verdict>${esc(sentence)}</h2>
    ${controls}
    <p class="nvDates"><span>7 dias encerrados</span><span>${dates}</span></p>
    ${rows.length?`<div class="nvSurface"><div class="nvHead"><span>Médias diárias</span>${source?`<details data-disclosure="nutrition-week-context"><summary${preview?' aria-label="Prévia do plano · ver referências"':''}>${sourceLabel}</summary><p data-reference-origin>${esc(source)}. Médias por dia com registro.</p>${exact}</details>`:''}</div>`:''}
    ${rows.length?`<ul>${rows.map(row=>verdictRow(row,compared)).join('')}</ul></div>`:''}
    ${previousWeek(week,rows)}
    ${currentNote?`<p data-intake-targets>Referências desde ${fmtDate(current.effective_from)} · ${currentNote}</p>`:''}
    ${todayWater?`<dl><dt>Água hoje · ${fmtDate(week.today)}</dt><dd>${todayWater}</dd></dl>`:''}
  </section>`;
}
