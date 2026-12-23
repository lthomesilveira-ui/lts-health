import {insightOfDay} from './insight-view.js';
import {esc,fmtNum} from './core.js';
import {currentGoal,phasePicker} from './progress-goal.js';
import {bodyReadout} from './progress-body.js';
import {dailyAmount,periodReference} from './personal-goals.js';

const count=n=>fmtNum(Math.round(n),0);
const readable=m=>!m.incomplete&&!m.today.ambiguous&&!m.today.mealPending&&m.today.value!=null;

export function dailyFocus(store,week,refs,sessions){
  const {protein:p,energy:e,water:w}=week.metrics,goal=currentGoal();
  const body=bodyReadout(store.status.body==='ready'?store.data.body:[],week.today,goal);
  const daily=Number(refs.targets?.protein_g),energy=Number(refs.targets?.calories_kcal);
  const weekly=periodReference(refs,store.data.goals,'protein_g',week,p).target;
  const enough=p.count>=5&&!p.incomplete&&p.value!=null&&weekly>0;
  const report=enough&&p.value<weekly;
  const gap=Math.round((daily-dailyAmount('protein',p.today.value,daily))*1000)/1000;
  const kcalGap=energy-dailyAmount('energy',e.today.value,energy);
  const missing=store.status.waterEntries==='ready'&&!w.incomplete&&!w.today.ambiguous&&!(w.today.value>0);
  const foodReady=store.status.mealEntries==='ready';
  let text='Registre a primeira refeição de hoje.',label='Registrar refeição',action='data-guide-meal';
  if(p.today.mealPending||e.today.mealPending||p.today.ambiguous||e.today.ambiguous){
    text='Confira os registros de hoje antes de somar as refeições.';label='Ver refeições';action='data-route="nutricao"';
  }else if(readable(p)&&daily>0&&gap>0){
    text=gap<1?'Falta menos de um grama de proteína hoje.':(Math.round(gap)===1?'Falta':'Faltam')+' cerca de '+count(gap)+' g de proteína hoje.';
  }else if(missing&&readable(e)){
    text='A água de hoje ainda está sem registro.';label='Registrar 250 mL';action='data-guide-water';
  }else if(readable(p)&&daily>0&&gap<=0){
    text='Você já alcançou a proteína de hoje.';
    if(readable(e)&&energy>0&&kcalGap>=1)text='A proteína está em dia e '+(Math.round(kcalGap)===1?'falta':'faltam')+' '+count(kcalGap)+' kcal.';
    else{label='Ver progresso';action='data-route="evolucao"';}
  }else if(readable(p)||readable(e)){
    text='Confira as metas para acompanhar a alimentação de hoje.';label='Ver metas';action='data-route="nutricao"';
  }
  if(!foodReady&&action==='data-guide-meal'){
    text=store.status.mealEntries==='error'?'O diário de refeições não carregou.':'Buscando as refeições de hoje…';
    label='Atualizar';action='data-home-refresh';
  }
  const insight=insightOfDay(store,week.today);
  if(insight)return `<section class="pgDaily pgWithInsight" data-today-verdict>
    <div class="ixFocus"><h2>${esc(text)}</h2><button type="button" ${action}>${label} ›</button></div>
    ${insight}${phasePicker()}</section>`;
  const sessionCount=store.status.workouts==='ready'?sessions.length:null;
  const cross=report&&sessionCount&&(weekly-p.value)/weekly>=.005?
    'Na semana, '+sessionCount+(sessionCount===1?' treino':' treinos')+' e proteína '+count((weekly-p.value)/weekly*100)+'% abaixo da referência.':
    enough&&body.changes.skeletal_muscle_mass_kg&&body.next>=week.today?
    'O músculo '+body.changes.skeletal_muscle_mass_kg.move+' na última medição e proteína '+(report?'abaixo da referência':'em dia')+' nesta semana.':
    sessionCount&&missing?'Você treinou nesta semana. Registre também a água de hoje.':
    !goal?'Escolha o que quer melhorar.':'Confira seu objetivo em Progresso.';
  return `<section class="pgDaily" data-today-verdict><h2>${esc(text)}</h2>
    <div class="pgNextLine"><button type="button" ${action}>${label} ›</button>
    <button type="button" data-route="evolucao" aria-label="Ver progresso semanal">${esc(cross)}</button></div>
    ${phasePicker()}</section>`;
}
