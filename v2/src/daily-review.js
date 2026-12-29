import {esc,fmtNum} from './core.js';
import {dailyAmount,referenceEditor} from './personal-goals.js';
import {currentGoal,phasePicker} from './progress-goal.js';
import {estimate,mealDraft} from '../meal-pilot/meal-model.js';
import {validDay} from './history-tools.js';

const n=v=>fmtNum(v,0,0);
export function ageOf(day,today){
 const date=validDay(day);
 return date&&validDay(today)&&date<=today?(Date.parse(today)-Date.parse(date))/86400000:null;
}
export const ageLabel=age=>age==null?'':age===0?'hoje':age===1?'ontem':'há '+age+' dias';

// One example using the same cooked portions and nutrient table as the
// manual editor. Never scale up a meal to spend all remaining energy.
export function closingIdea(week,refs){
 const {energy,protein}=week.metrics;
 if(![energy,protein].every(m=>m.status==='ready'&&!m.incomplete&&m.today.date===week.today&&
    !m.today.ambiguous&&!m.today.mealPending&&!m.today.incomplete&&m.today.value>0))return null;
 const {protein_g:p,calories_kcal:e}=refs.targets||{};
 if(!(p>0&&e>0))return null;
 const grams=p-dailyAmount('protein',protein.today.value,p),room=e-dailyAmount('energy',energy.today.value,e);
 if(!(grams>=5&&room>0))return null;
 for(const sides of [true,false]){
  const dish=[];
  function add(food,id,weight){dish.push({food,grams:weight,...estimate('taco-'+id,weight)});}
  if(sides){
   if(grams<18)continue;
   add('arroz branco',3,150);add('feijão carioca',561,100);
  }
  const rest=grams-dish.reduce((sum,i)=>sum+i.protein,0);
  const chicken=Math.min(160,Math.ceil(rest/estimate('taco-410',100).protein*10)*10);
  add('frango grelhado',410,chicken);
  const {totals}=mealDraft(dish);
  if(totals.kcal>room)continue;
  return {dish,totals,remaining:Math.max(0,room-totals.kcal),proteinLeft:Math.max(0,grams-totals.protein)};
 }
 return null;
}
export function closingView(week,refs){
 const idea=closingIdea(week,refs);
 if(!idea)return '';
 const {dish,totals,remaining,proteinLeft}=idea;
 const amount=new Intl.ListFormat('pt-BR').format(dish.map(i=>n(i.grams)+' g de '+i.food));
 const label=dish.length>1?'Arroz, feijão e frango':'Frango grelhado';
 const result=proteinLeft>=1?'Ficariam cerca de '+n(proteinLeft)+' g de proteína para a meta.':'A porção cobriria a proteína que falta.';
 return '<details class="dayIdea" data-disclosure="day-closing"><summary><span>Sugestão para fechar o dia</span><b>'+label+'</b></summary>'+
  '<p>'+esc(amount)+'.</p><p><b>≈ '+n(totals.kcal)+' kcal · '+n(totals.protein)+' g de proteína</b></p><p>'+result+
  (remaining>=1?' Restariam cerca de '+n(remaining)+' kcal até a meta.':'')+'</p><small>Estimativa da tabela TACO, sem extras. Ajuste ao seu prato.</small></details>';
}

export function dailyTasks(store,week,refs,weights){
 const {today,metrics:{sleep}}=week;
 const rows=[];
 const goal=currentGoal();
 if(!refs.confirmed){
  const editor=referenceEditor(store,today,refs);
  if(editor)rows.push(editor);
 }
 if(!goal)rows.push('<details data-disclosure="day-goal"><summary>Escolher objetivo</summary>'+phasePicker()+'</details>');
 const last=weights.map(w=>validDay(w.measured_at)).filter(Boolean).sort().at(-1);
 const age=ageOf(last,today);
 if(store.status.body==='ready'&&(!last||age>7))
  rows.push('<button type="button" data-entry="body" data-task="body"><span>'+(last?'Peso · '+ageLabel(age):'Primeira pesagem')+'</span>Registrar ›</button>');
 const day=store.data.lastLab?.[0]?.collection_date,labAge=ageOf(day,today);
 if(store.status.lastLab==='ready'&&labAge>=90)
  rows.push('<button type="button" data-route="saude" data-task="lab"><span>Exames · '+ageLabel(labAge)+'</span>Ver coleta ›</button>');
 if(sleep.status==='ready'&&sleep.count===1)
  rows.push('<button type="button" data-route="dados" data-task="sleep"><span>Sono · 1 noite em 7 dias</span>Ver fontes ›</button>');
 const picker=goal?'<details data-disclosure="day-goal"><summary>Meu objetivo</summary>'+phasePicker()+'</details>':'';
 const note=rows.length?'<details class="dayTasks" data-disclosure="daily-tasks"><summary><b>Para revisar</b><span>'+rows.length+(rows.length===1?' item':' itens')+'</span></summary>'+
  rows.join('')+'</details>':'';
 return {note,picker};
}
