// Search projections only. The diary and recorded amounts are never rewritten.
import {foodKey} from './meal-portions.js';
import {beverageKind,isMl} from './food-portions.js';

export const catalogGroup='Catálogo',historyGroup='Histórico/recentes',customGroup='Meus alimentos';

const equivalents=new Map();
for(const group of [
 'vitamina vitaminas batida batidas smoothie smoothies', 'mista misto mistas mistos mix',
 'fruta frutas', 'suco sucos sumo sumos juice juices', 'natural naturais',
 'cerveja cervejas beer beers cerva cervas', 'chope chopp', 'pilsen pilsner',
 'vinho vinhos wine wines', 'tinto tintos red', 'branco brancos white'
]){
 const [canonical,...variants]=group.split(' ');
 for(const variant of variants)equivalents.set(variant,canonical);
}
const ignored=new Set(['de','da','do','das','dos','e','para']);
const tokens=key=>key.split(' ').filter(k=>k&&!ignored.has(k)).map(k=>equivalents.get(k)||k);
const families={juice:'suco',beer:'cerveja',wine:'vinho',smoothie:'vitamina'};
const familyNames=new Set(Object.values(families));
const modifiers=/^(?:caseir[oa]s?|fresc[oa]s?|simples|comum|naturais|natural|tradicional|tradicionais|grande|pequen[oa]|medi[oa])$/;

// "Cerveja Aurora • lata 350 mL" and "Aurora cerveja garrafa 600 ml"
// represent the same drink, but zero, light, taste and brand stay distinct.
export function drinkKey(key){
 const clean=key.replace(/\b(?:\d+ x )?\d+(?: \d+)? ?(?:ml|mililitros?|l|litros?)\b/g,' ')
   .replace(/\b(?:\d+ )?(?:latas?|latao|garrafas?|garrafinhas?|copos?|tacas?|long ?neck|unidades?|un)\b/g,' ');
 const words=tokens(clean);
 if(words.includes('vitamina')&&words.every(w=>['vitamina','fruta','mista'].includes(w))&&words.length>1)
   return 'vitamina mista';
 return words.sort().join(' ')||key;
}

export function matchingItem(item,group){
 const key=foodKey(item.food);
 const aliases=(item.aliases||[]).map(foodKey).filter(Boolean);
 return {...item,group,key,keywords:foodKey([key,...aliases,item.barcode].join(' '))};
}

export function equivalentKey(item,shortcut){
 if(isMl(item))return 'ml|'+drinkKey(item.key);
 if(item.grams){
  const plain=item.key.replace(/ (?:\d+ x )?\d+(?: \d+)? ?(?:g|gramas?|kg)$/,'');
  return 'g|'+shortcut(plain||item.key);
 }
 // Never assume an undimensioned slice, package or scoop equals a gram serving.
 return 'unit|'+foodKey(item.unitLabel)+'|'+item.key;
}

// Word boundaries and aliases are prepared when the index is built, not per
// keystroke. Partial brand prefixes and words in any order remain searchable.
export function searchable(item,shortcut){
 const title=tokens(item.key),name=title.join(' ');
 const words=[...new Set(tokens(item.keywords))];
 const family=families[beverageKind(item.food)];
 if(family&&!words.includes(family))words.push(family);
 const aliases=(item.aliases||[]).map(a=>tokens(foodKey(a)).join(' '));
 return {item,name,title,words,aliases,identity:equivalentKey(item,shortcut)};
}

// One insertion, deletion, transposition or substitution on a longer word.
// Never fuzzy-match codes, serving quantities or short fragments.
function closeTerm(a,b){
 if(a.length<5||b.length<5||Math.abs(a.length-b.length)>1||/\d/.test(a+b))return false;
 let i=0;
 while(i<a.length&&a[i]===b[i])i++;
 if(a.length!==b.length)return a.slice(i+Number(a.length>b.length))===b.slice(i+Number(a.length<b.length));
 return a.slice(i+1)===b.slice(i+1)||
   (a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2));
}

export function matchFoods(records,value,limit){
 const terms=[...new Set(tokens(value))];
 if(!terms.length)terms.push(value);
 const normalized=terms.join(' '),family=terms.find(t=>familyNames.has(t))||families[beverageKind(value)];
 const onlyFamily=family&&terms.length===1;
 const drinkQuery=family&&(onlyFamily||beverageKind(value));
 const vitaminSupplement=/\bvitamina [abcdek]\d*\b/.test(value);
 const found=[],near=[],related=[];
 let bestOverlap=0;
 for(const {item:f,name,title,words,aliases,identity} of records){
  const exact=f.key===value||f.barcode===value;
  const direct=exact||name===normalized||(title.length===terms.length&&terms.every(k=>title.includes(k)));
  const alias=aliases.includes(normalized);
  const drink=isMl(f);
  // A search for a drink should not lead with a cereal fortified with
  // vitamins. Its complete name (or "cereal vitamina") is still searchable.
  if(drinkQuery&&!drink&&!(exact&&f.group===customGroup))continue;
  if(vitaminSupplement&&drink&&!exact)continue;
  let score=exact?140:direct?110:alias||name.startsWith(normalized)?65:40;
  let matches=0,typo=false;
  for(const term of terms){
   if(words.some(w=>w.startsWith(term))){matches++;continue;}
   if(f.keywords.includes(term)){matches++;score-=35;continue;}
   if(!typo&&words.some(w=>closeTerm(term,w))){matches++;typo=true;}
  }
  if(!direct&&!alias&&matches<terms.length){
   // Relax an unsupported modifier only within the requested drink family.
   // Do not allow an unknown food to match a random common word.
   if(drinkQuery&&drink&&words.includes(family)&&matches>=bestOverlap){
    if(matches>bestOverlap){related.length=0;bestOverlap=matches;}
    related.push({f,identity,score:f.group===catalogGroup&&!f.tacoId?1:0});
   }
   continue;
  }
  if(f.group===customGroup)score+=direct?80:30;
  else if(f.group===historyGroup)score+=28;
  if(drinkQuery&&f.group===catalogGroup&&!f.tacoId)score+=onlyFamily?110:15;
  (typo&&!direct&&!alias?near:found).push({f,identity,score});
 }
 // Keep specific preparations ahead of variants. For a longer query with
 // no hits, try the actual food without generic serving adjectives.
 if(!found.length&&!near.length&&!related.length&&terms.length>1){
  const core=terms.filter(t=>!modifiers.test(t));
  if(core.length<terms.length&&core.some(t=>t.length>=4))
   return matchFoods(records,core.join(' '),limit);
 }
 const matches=found.length?found:near.length?near:related;
 const groups=new Map(),seen=new Set();
 for(const {f,identity} of matches.sort((a,b)=>b.score-a.score)){
  if(seen.has(identity))continue;
  seen.add(identity);
  if(!groups.has(f.group))groups.set(f.group,[]);
  groups.get(f.group).push(f);
  if(seen.size>=limit)break;
 }
 return [...groups.values()].flat().slice(0,limit);
}
