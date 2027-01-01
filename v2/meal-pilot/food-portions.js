import {foodKey} from './meal-portions.js';

// TBCA/USP, https://www.tbca.net.br/ . Household-volume estimates per
// 100 ml, using the cup equivalents for these preparations. The reference
// code remains on the suggestion, never on a confirmed diary record.
// Trace fat in BRC0009H rounds to zero at the displayed precision.
const drinks=[
 ['BRC0082G','Vitamina mista de frutas',63,1.85,10.6,1.73,.75,['vitamina mista','vitamina de frutas','banana mamão maçã leite integral sem açúcar','frutas mistas']],
 ['BRC0083G','Vitamina mista com açúcar',79,1.91,14.3,1.73,.71,['vitamina de frutas com açúcar','banana mamão maçã leite integral']],
 ['BRC0072G','Vitamina de banana',70,2.7,9.22,2.56,null,['leite integral sem açúcar']],
 ['BRC0076G','Vitamina de mamão',59,2.26,7.69,2.25,.57,['leite integral sem açúcar']],
 ['BRC0078G','Vitamina de abacate',66,2.56,5.9,3.86,.85,['leite integral sem açúcar']],
 ['BRC0073G','Vitamina de banana com açúcar',89,1.98,15.4,2.18,.43,['leite integral']],
 ['BRC0038C','Suco de laranja',37,.69,8.47,.11,.17,['natural sem açúcar','suco natural de laranja']],
 ['BRC0226C','Suco de uva integral',61,.37,14.8,.13,null,['suco integral de uva']],
 ['BRC0143C','Suco de maracujá',7,.19,1.16,.2,null,['natural sem açúcar']],
 ['BRC0153C','Suco de laranja e banana',48,.76,11.6,.17,1.58,['natural sem açúcar']],
 ['BRC0009H','Cerveja pilsen',41,.56,3.34,0,null,['cerveja','cerveja comum','pilsner','lager','beer']],
 ['BRC0037H','Vinho tinto',87,.07,2.05,0,0,['vinho','red wine']],
 ['BRC0035H','Vinho branco',90,.08,2.94,0,null,['white wine']]
];
export const beverageFoods=drinks.map(([code,food,kcal,protein,carbs,fat,fiber,aliases])=>({
 food,code,unitOnly:true,grams:null,unitLabel:'ml',unitCount:100,kcal,protein,carbs,fat,
 ...(fiber!=null?{fiber}:{}),aliases,source:'TBCA · estimativa'
}));

export function beverageKind(name){
 const k=foodKey(name);
 if(!k||/\b(?:em po|po para|mistura para|cereais|cereal|capsulas?|comprimidos?|vitamina [abcdek]\d*|molho|vinagre|biscoito|bolo|gelatina|sorvete|creme de leite|leite condensado|doce de leite|fermento)\b/.test(k))return null;
 if(/\b(?:cervejas?|chopes?|chopps?|beer)\b/.test(k))return 'beer';
 if(/\b(?:vinhos?|wine|espumante)\b/.test(k))return 'wine';
 if(/\b(?:vitaminas?|batidas?|smoothies?|milkshake|milk shake)\b/.test(k))return 'smoothie';
 if(/\b(?:sucos?|sumos?|juice|refrescos?|nectar|limonada)\b/.test(k))return 'juice';
 if(/^(?:cha|cafe|agua|refrigerante|isotonico|bebida|leite|kombucha|energetico|caldo de cana|achocolatado)\b/.test(k)&&!/\b(?:graos|instantaneo|soluvel|moido|desidratado|folhas|torrado|saches|farinha)\b/.test(k))return 'other';
 return null;
}
export const isMl=item=>/^ml$/i.test(item?.unitLabel?.trim())&&item.unitCount>0;

function volumeFor(item){
 const units=item.unitCount||1;
 const label=String(item.unitLabel||'').trim();
 if(isMl(item))return units;
 if(/^(?:l|litros?)$/i.test(label))return units*1000;
 // Only accept an explicit capacity. Never turn a gram weight or
 // an unspecified historical "can" into e.g. a 350 ml can.
 const capacity=text=>{
  const m=String(text).match(/(?:^|\s|\()(\d+(?:[.,]\d+)?)\s*(ml|l|litros?)\b/i);
  return m?Number(m[1].replace(',','.'))*(m[2].toLowerCase()==='ml'?1:1000):null;
 };
 if(item.unitCount){
  const ml=capacity(label)||(!item.grams||/^(?:un\.?|unidades?|latas?|copos?|garrafas?|taças?)$/i.test(label)?capacity(item.food):null);
  if(ml)return ml*units;
 }
 return null;
}
export function asDrink(item){
 if(!beverageKind(item.food)&&!isMl(item))return item;
 const volume=volumeFor(item);
 // TACO lists prepared drinks by mass. Only these catalog suggestions
 // use the approximate volume convention, never a saved serving.
 const approx=!volume&&item.source==='TACO'&&item.tacoId&&item.grams;
 const ml=volume||approx;
 if(!ml||ml<=0||ml>10000||!Number.isFinite(ml))return null;
 // A prior can size in a product title becomes misleading as soon as the
 // portion changes. The original text remains indexed and in the diary.
 const food=item.food.replace(/\b(?:\d+\s*[x×]\s*)?\d+(?:[.,]\d+)?\s*(?:ml|l|litros?)\b/gi,' ')
   .replace(/\b(?:latas?|latão|garrafas?|garrafinhas?|copos?|taças?|long\s*neck)\b/gi,' ')
   .replace(/\(\s*\)/g,' ').replace(/\s+/g,' ').replace(/^[\s·•,–—-]+|[\s·•,–—-]+$/g,'')||item.food;
 return {...item,food,unitOnly:true,unitCount:ml,unitLabel:'ml',grams:null,
   ...(approx?{source:'TACO · estimativa'}:{})};
}

export function portionOptions(item){
 const ml=isMl(item),unit=ml?'ml':'g';
 if(!ml&&!item.grams)return [];
 const kind=ml?beverageKind(item.food):null;
 const labels=kind==='wine'?{150:'Taça'}:kind==='beer'?{200:'Copo',300:'Copo',350:'Lata',500:'Garrafa',600:'Garrafa'}:{};
 const sizes=ml?[100,150,200,250,300,350,500]:[50,100,150,200,250,300];
 if(kind==='beer')sizes.push(600);
 return sizes.map(value=>({value,label:(labels[value]?labels[value]+' — ':'')+value+' '+unit}));
}

export function renderPortions(host,item,field){
 host.replaceChildren();
 const options=portionOptions(item);
 host.hidden=!options.length;
 if(host.hidden)return;
 host.className='foodPortions';
 host.setAttribute('role','group');host.setAttribute('aria-label','Porções rápidas');
 const select=()=>{for(const el of host.children)el.setAttribute('aria-pressed',String(+el.dataset.portionValue===Number(field.value.replace(',','.'))));};
 for(const {value,label} of options){
  const b=document.createElement('button');
  b.type='button';b.dataset.portionValue=value;b.textContent=label;
  if(label.includes('—'))b.className='namedPortion';
  b.onclick=()=>{field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
  host.append(b);
 }
 select();return select;
}
