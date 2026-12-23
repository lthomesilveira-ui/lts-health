import {esc,fmtDate,fmtNum,num} from './core.js';
import {goalForDate} from './personal-goals.js';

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
  const available=status.goals==='ready',current=available?goalForDate(goals,week.today):null;
  const preview=available&&!current&&plan?.referenceDate<=week.bounds.start;
  const rows=fields.map(([key,label,field,unit])=>{
    const m=week.metrics[key],value=m.value,count=m.count;
    const row={key,label,unit,value,count,partial:m.incomplete,target:null,delta:null};
    if(!count){
      if(m.incomplete)return null;
      row.message=m.points.some(hasIssue)?'A conferir':m.points.some(p=>p.partial)?'Só registros parciais':'Sem registro';
      return row;
    }
    if(m.incomplete||!available)return row;
    const targets=m.used.map(p=>num(preview?plan.daily_targets[field].value:goalForDate(goals,p.date)?.[field]));
    if(!targets.every(t=>t>0)){
      row.reason=targets.some(t=>t>0)?'Referência parcial':'Sem referência no período';
      return row;
    }
    row.target=targets.reduce((sum,t)=>sum+t,0)/count;
    row.varied=new Set(targets).size>1;
    row.delta=Math.round((value-row.target)*10)/10;
    return row;
  }).filter(Boolean);
  const compared=rows.filter(row=>row.delta!=null);
  const clauses=[];
  for(const [side,text] of [[-1,'abaixo'],[1,'acima'],[0,'na referência']]){
    const names=compared.filter(row=>Math.sign(row.delta)===side).map(row=>row.label.toLocaleLowerCase('pt-BR'));
    if(names.length)clauses.push(list.format(names)+' '+text);
  }
  let verdict;
  if(compared.length)verdict=titleCase(clauses.length===3?list.format(clauses):clauses.join(', '))+(compared.every(row=>row.delta!==0)?' da referência.':'.');
  else if(rows.some(row=>row.partial)||!rows.length)verdict='Leitura parcial. Ainda não dá para comparar.';
  else if(rows.every(row=>!row.count))verdict='Sem totais confirmados nos dias encerrados.';
  else if(!available)verdict='As referências não carregaram para a comparação.';
  else if(current?.effective_from===week.today)verdict='As referências começam hoje. O período termina ontem.';
  else if(current||plan)verdict='A referência não cobre todos os dias registrados.';
  else verdict='Confirme as referências na tela Hoje para comparar.';
  return {rows,verdict,preview,compared:compared.length>0,current};
}

const glyphs={
  energy:'<path d="M12.5 2.5C13 7 6 9.5 6 14a6.2 6.2 0 1 0 12.4 0c0-2.7-1.2-4.5-2.3-5.7-.1 1.6-.6 2.5-1.4 3.1.5-3.6-.6-6.8-2.2-8.9Z"/><path d="M10 19.9c-1.8-2.5.7-4.2 2.2-6 1.8 2.2 3.3 4.4 1.9 6"/>',
  protein:'<path d="M9 4h6l3 5.3-3 5.2H9L6 9.3 9 4Zm6 10.5 3 5.2h3M9 14.5l-3 5.2H3M6 9.3H2m16 0h4"/>',
  water:'<path d="M12 2.5c-2.1 3.4-6.8 8-6.8 12.1a6.8 6.8 0 1 0 13.6 0C18.8 10.5 14.1 5.9 12 2.5Z"/><path d="M8.6 14.7c.1 1.5 1 2.6 2.3 3"/>'
};
function verdictRow(row,compared){
  const {key,label,value,unit,count,target,delta}=row;
  const coverage=count+'/7 dias'+(row.partial?' · parcial':'');
  // Only a fully read and empty diary has zero recorded. It still has no
  // average or comparison. Pending, conflicting and partial totals stay distinct.
  const empty=count===0&&value==null&&row.message==='Sem registro';
  const gap=delta==null||delta===0?'':(Math.abs(delta)<.5?'&lt;1 '+unit:amount(Math.abs(delta),unit));
  const balance=empty?'Sem registro':delta==null?'':delta===0?'Na referência':gap+(delta<0?' abaixo':' acima');
  const result=value==null&&!empty?'<strong class="nvMissing">'+esc(row.message)+'</strong>':
    '<strong class="nvValue">'+(empty?'0':fmtNum(value,0,0))+' <span>'+unit+'</span></strong>';
  const goal=target!=null?(row.varied?'Referência média ':'Referência ')+amount(target,unit):(compared&&row.reason||'');
  const proportion=empty?0:delta!=null&&target>0&&value!=null?Math.min(100,Math.max(0,value/target*100)):null;
  return `<li data-week-intake="${key}"><div class="nvLabel"><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${glyphs[key]}</svg>${label}</span><small>${coverage}</small></div>
    <div class="nvReading">${result}<div class="nvBalance"${empty?' data-nv-empty':''}>${balance}${goal?`<small>${esc(goal)}</small>`:''}</div></div>
    ${proportion==null?'':`<div class="nvTrack" aria-hidden="true"><span style="width:${proportion.toFixed(2)}%"></span></div>`}</li>`;
}

export function renderNutritionVerdict(week,goals,status,plan){
  const {rows,verdict,preview,compared,current}=nutritionVerdict(week,goals,status,plan);
  const source=!compared?'':preview?`Prévia do plano de ${fmtDate(plan.referenceDate)}`:'Referências pessoais';
  const exact=rows.filter(r=>r.delta!=null&&[r.value,r.target,r.delta].some(v=>!Number.isInteger(v)))
    .map(r=>`<p>${r.label} · média ${amount(r.value,r.unit,1)} · referência ${amount(r.target,r.unit,1)}${r.delta?' · '+amount(Math.abs(r.delta),r.unit,1)+(r.delta<0?' abaixo':' acima'):''}</p>`).join('');
  const dates=fmtDate(week.bounds.start)+' a '+fmtDate(week.bounds.end);
  const currentNote=!compared&&current?fields.filter(([,,field])=>num(current[field])>0)
    .map(([key,,field,unit])=>amount(current[field],unit)+(key==='protein'?' de proteína':key==='water'?' de água':'')).join(' · '):'';
  // Keep today's native diary separate from the closed-day averages.
  const water=week.metrics.water,point=water.today;
  const todayWater=point.ambiguous?'A conferir':point.value!=null?amount(point.value,'mL')+(water.incomplete?' · parcial':''):'';
  return `<section class="nutritionIntake nutritionVerdict" aria-label="Médias de consumo" data-nutrition-week>
    <p class="nvDates"><span>7 dias encerrados</span><span>${dates}</span></p>
    <h2 data-nutrition-verdict>${esc(verdict)}</h2>
    ${rows.length?`<div class="nvSurface"><div class="nvHead"><span>Médias diárias</span>${source?`<details data-disclosure="nutrition-week-context"><summary>${preview?'Prévia do plano':'Referências'}</summary><p>${source}. Médias por dia com registro.</p>${exact}</details>`:''}</div>`:''}
    ${rows.length?`<ul>${rows.map(row=>verdictRow(row,compared)).join('')}</ul></div>`:''}
    ${currentNote?`<p data-intake-targets>Referências desde ${fmtDate(current.effective_from)} · ${currentNote}</p>`:''}
    ${todayWater?`<dl><dt>Água hoje · ${fmtDate(week.today)}</dt><dd>${todayWater}</dd></dl>`:''}
  </section>`;
}
