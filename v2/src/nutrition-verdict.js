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

function verdictRow(row,compared){
  const {key,label,value,unit,count,target,delta}=row;
  const result=value==null?row.message:(Number.isInteger(value)?'':'≈ ')+amount(value,unit);
  const coverage=count+'/7 dias'+(row.partial?' · parcial':'');
  const targetLabel=target!=null?(row.varied?'Referência média ':'Referência ')+amount(target,unit,1):compared&&row.reason||'';
  const balance=delta==null?'':delta===0?'Na referência':amount(Math.abs(delta),unit,1)+(delta<0?' abaixo':' acima');
  return `<li data-week-intake="${key}"><span>${label}<small>${coverage}</small></span>
    <strong>${result}</strong><span>${balance}<small>${targetLabel}</small></span></li>`;
}

export function renderNutritionVerdict(week,goals,status,plan){
  const {rows,verdict,preview,compared,current}=nutritionVerdict(week,goals,status,plan);
  const source=!compared?'':preview?`Prévia do plano de ${fmtDate(plan.referenceDate)} · `:'Referências pessoais · ';
  const dates=fmtDate(week.bounds.start)+' a '+fmtDate(week.bounds.end);
  const currentNote=!compared&&current?fields.filter(([,,field])=>num(current[field])>0)
    .map(([key,,field,unit])=>amount(current[field],unit,1)+(key==='protein'?' de proteína':key==='water'?' de água':'')).join(' · '):'';
  // Keep today's native diary separate from the closed-day averages.
  const water=week.metrics.water,point=water.today;
  const todayWater=point.ambiguous?'A conferir':point.value!=null?amount(point.value,'mL')+(water.incomplete?' · parcial':''):'';
  return `<section class="nutritionIntake nutritionVerdict" aria-label="Médias de consumo" data-nutrition-week>
    <p><b>Últimos 7 dias encerrados</b> <span class="nutritionVerdictDates">${dates}</span></p>
    <h2 data-nutrition-verdict>${esc(verdict)}</h2>
    ${rows.some(row=>row.count)?`<p>${source}Médias por dia com registro</p>`:''}
    ${rows.length?`<ul>${rows.map(row=>verdictRow(row,compared)).join('')}</ul>`:''}
    ${currentNote?`<p data-intake-targets>Referências desde ${fmtDate(current.effective_from)} · ${currentNote}</p>`:''}
    ${todayWater?`<dl><dt>Água hoje · ${fmtDate(week.today)}</dt><dd>${todayWater}</dd></dl>`:''}
  </section>`;
}
