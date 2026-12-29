// Review only. The original estimate is never changed by the size of the user.
// Aliases below are for gram suggestions, never for transferring nutrients.
import {foodKey,portionHistory} from './meal-portions.js';
import {brFoods} from './br-foods.js';

function taco(tacoId){
 const row=brFoods.find(x=>x.tacoId===tacoId);
 const {unitLabel,unitCount,...byWeight}=row;
 return byWeight;
}
const choices={
 beef:{label:'Bovina',food:'Carne bovina de panela',source:'Acém cozido · TACO 328',base:taco(328)},
 pork:{label:'Porco',food:'Carne de porco',source:'Suíno preparado · TBCA BRC0157F',
   base:{grams:100,kcal:287,protein:32.4,carbs:0,fat:17.5,fiber:0}},
 linguica:{label:'Linguiça',food:'Linguiça',source:'Linguiça suína grelhada · TACO 423',base:taco(423)},
 salsicha:{label:'Salsicha',food:'Salsicha',source:'Salsicha aquecida · TBCA BRC0859F',
   base:{grams:100,kcal:278,protein:9.77,carbs:4.91,fat:24.3,fiber:0}}
};

// Closed alias lists keep generic history from mixing preparations (raw,
// fried, integral, black beans, different species, or compound dishes).
export function portionKey(food){
 const key=foodKey(food);
 if(/^arroz( branco)?( cozido)?$/.test(key))return 'arroz branco';
 if(/^feijao( carioca| carioquinha)?( cozido)?( com caldo)?$/.test(key))return 'feijao carioca';
 if(/^(carne bovina( desfiada)? de panela( desfiada)?|carne de panela bovina( desfiada)?|acem( sem gordura)? cozido)$/.test(key))return 'carne bovina de panela';
 if(/^carne (suina|de porco)( cozida)?$/.test(key))return 'carne de porco';
 if(/^linguica( suina| de porco)?( grelhada)?$/.test(key))return 'linguica';
 if(/^salsicha( cozida| aquecida)?$/.test(key))return 'salsicha';
 return key;
}

// Only active, confirmed meals supplied by the current account. Prefer the
// same meal slot, fall back to all meals. Resolve again after a food swap.
export function personalPortions(history){
 const cache=new Map();
 function lookup(slot){
  if(!cache.has(slot)){
   const records=slot?history.filter(r=>r.meal_slot===slot):history;
   cache.set(slot,new Map(portionHistory(records,portionKey).map(p=>[portionKey(p.food),p.grams])));
  }
  return cache.get(slot);
 }
 return (food,slot)=>lookup(slot).get(portionKey(food))??lookup(null).get(portionKey(food));
}

export function foodQuestion(food){
 const name=foodKey(food);
 // Sausage may explicitly mention pork. Do not classify it as a meat cut.
 if(/^(linguicas?|salsichas?|embutidos?|gomo de linguica)\b/.test(name)){
  const ling=/\blinguicas?\b/.test(name),hotDog=/\bsalsichas?\b/.test(name);
  const guess=ling===hotDog?null:ling?'linguica':'salsicha';
  return {keys:['linguica','salsicha'],guess};
 }
 if(/^(carne (de frango|de cordeiro|moida)|frango)\b/.test(name))return null;
 if(/^(carne\b|porco\b|bovino\b|suino\b|acem\b|pernil\b|lombo de porco\b|carnes? em cubos\b)/.test(name)){
  const pork=/\b(porco|suin[oa]|pernil)\b/.test(name),beef=/\b(bovin[oa]|boi|acem)\b/.test(name);
  const guess=pork===beef?null:pork?'pork':'beef';
  if(!pork&&!beef&&!/^carne$|\b(panela|desfiada|cubos|cozida|ensopada)\b/.test(name))return null;
  return {keys:['beef','pork'],guess};
 }
 return null;
}
export function foodOptions(item){
 const question=foodQuestion(item.food);
 if(!question)return [];
 return question.keys.map(key=>{
  const {label,food,base,source}=choices[key];
  // Retain original preparation and model nutrients if the user agrees.
  if(key===question.guess)return {key,label,base:item};
  return {key,label,base:{...base,food},source};
 });
}

// These are editable sizes around the visual guess, not statistical bounds.
// Keep large servings within one tap, including a generous mound of rice
// or beans. Do not apply a flat "athlete" multiplier or change small plates.
export function photoSizes(item){
 const g=item.grams,key=portionKey(item.food),pair=foodQuestion(item.food);
 const step=g>=90?10:g>=30?5:g>=10?1:.1;
 const near=v=>Math.round(Math.round(v/step)*step*10)/10;
 const wider=key==='feijao carioca'||pair?.keys.includes('beef');
 const wideRange=wider||(item.confidence==='baixa'&&key!=='arroz branco');
 const high=pair?.keys.includes('linguica')?1.2:wideRange?1.5:4/3;
 const low=item.confidence==='baixa' ? .65 : .75;
 const sizes=[Math.max(.1,Math.min(near(g*low),g-.1)),g,Math.max(near(g*high),g+.1)];
 return sizes.map(v=>Math.round(v*10)/10);
}
