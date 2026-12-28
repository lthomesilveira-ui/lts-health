import {esc,fmtNum} from './core.js';
import {dailyAmount} from './personal-goals.js';

const readable=m=>!m.incomplete&&!m.today.ambiguous&&!m.today.mealPending&&m.today.value!=null;
const gap=(value,unit)=>{
  const rounded=Math.round(value);
  if(value<1)return 'Falta menos de 1 '+unit;
  return (rounded===1?'Falta ':'Faltam ')+(rounded===value?'':'cerca de ')+fmtNum(rounded,0)+' '+unit;
};

// Both journal screens use the same dated target and the same rounded daily
// amount. A closed week cannot substitute for a missing meal today.
export function dailyDecision(store,week,refs){
  const {protein:p,energy:e,water:w}=week.metrics;
  if(p.today.mealPending||e.today.mealPending||p.today.ambiguous||e.today.ambiguous)
    return {text:'Confira as refeições de hoje antes de somar.',review:true};
  if(store.status.mealEntries==='error')return {text:'Atualize o diário para registrar sua refeição.'};
  if(store.status.mealEntries!=='ready')return {text:'Buscando as refeições de hoje…'};
  const protein=Number(refs.targets?.protein_g),energy=Number(refs.targets?.calories_kcal);
  const remaining=Math.round((protein-dailyAmount('protein',p.today.value,protein))*1000)/1000;
  const kcalGap=Math.round((energy-dailyAmount('energy',e.today.value,energy))*1000)/1000;
  if(readable(p)&&protein>0&&remaining>0)
    return {text:gap(remaining,'g')+' de proteína.',key:'protein'};
  if(readable(p)&&protein>0&&remaining<=0){
    if(readable(e)&&energy>0&&kcalGap>0)return {text:gap(kcalGap,'kcal')+' hoje.',key:'energy'};
    if(store.status.waterEntries==='ready'&&!w.incomplete&&!w.today.ambiguous&&!(w.today.value>0))
      return {text:'Registre a água de hoje.',key:'water'};
    return {text:'Você já alcançou a proteína de hoje.',key:'protein'};
  }
  if(readable(e)&&energy>0&&kcalGap>0)return {text:gap(kcalGap,'kcal')+' hoje.',key:'energy'};
  if(readable(p)||readable(e))return {text:'Registre a próxima refeição.'};
  if(p.incomplete||e.incomplete)return {text:'Atualize o diário para conferir o total.'};
  return {text:'Registre a primeira refeição de hoje.'};
}

export function dailyFocus(decision){
  return '<section class="pgDaily" data-today-verdict><h2'+(['protein','energy'].includes(decision.key)?' class="wkGap"':'')+'>'+esc(decision.text)+'</h2></section>';
}
