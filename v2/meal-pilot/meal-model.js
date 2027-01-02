// Pilot only. Never infer actual consumption from a photo or a plan.
// TACO, NEPA/UNICAMP, 4th ed. (2011), table 1. Values per edible 100 g.
// TACO lists chicken fiber as not applicable. The zeros below are explicit
// from TBCA/USP BRC0194F (cooked) and BRC0230F (grilled), not missing values.
// Small verified starter catalog; users can enter all fields manually.
export const catalog=[
 {id:"taco-1",name:"Arroz integral cozido",kcal:124,protein:2.6,carbs:25.8,fat:1.0,fiber:2.7},
 {id:"taco-3",name:"Arroz branco cozido",kcal:128,protein:2.5,carbs:28.1,fat:0.2,fiber:1.6},
 {id:"taco-561",name:"Feijão carioca cozido",kcal:76,protein:4.8,carbs:13.6,fat:0.5,fiber:8.5},
 {id:"taco-408",name:"Peito de frango sem pele cozido",kcal:163,protein:31.5,carbs:0,fat:3.2,fiber:0},
 {id:"taco-410",name:"Peito de frango sem pele grelhado",kcal:159,protein:32,carbs:0,fat:2.5,fiber:0},
 // The photo menu must match br-foods.js per edible 100 g. When only a
 // raw entry is available, say so and do not infer oil or cooking yield.
 {id:"taco-328",name:"Acém sem gordura cozido",kcal:215,protein:27.3,carbs:0,fat:10.9},
 {id:"taco-64",name:"Abóbora cabotiá cozida",kcal:48,protein:1.4,carbs:10.8,fat:0.7,fiber:2.5},
 {id:"taco-109",name:"Cenoura cozida",kcal:30,protein:0.8,carbs:6.7,fat:0.2,fiber:2.6},
 {id:"taco-147",name:"Quiabo cru",kcal:30,protein:1.9,carbs:6.4,fat:0.3,fiber:4.6},
 {id:"taco-116",name:"Couve manteiga refogada",kcal:90,protein:1.7,carbs:8.7,fat:6.6,fiber:5.7},
 {id:"taco-149",name:"Repolho branco cru",kcal:17,protein:0.9,carbs:3.9,fat:0.1,fiber:1.9},
 {id:"taco-77",name:"Alface americana crua",kcal:9,protein:0.6,carbs:1.7,fat:0.1,fiber:1},
 {id:"taco-157",name:"Tomate cru com semente",kcal:15,protein:1.1,carbs:3.1,fat:0.2,fiber:1.2},
];
export const reference="https://nepa.unicamp.br/wp-content/uploads/sites/27/2023/10/taco_4_edicao_ampliada_e_revisada.pdf";
export const nutrients=["kcal","protein","carbs","fat"];
const number=(raw,max)=>{
 if(typeof raw!=="number"&&(typeof raw!=="string"||!raw.trim()))return null;
 const n=Number(raw);
 return Number.isFinite(n)&&n>=0&&n<=max?n:null;
};
const round=n=>Math.round(n*10)/10;
export function estimate(id,grams){
 const item=catalog.find(x=>x.id===id),g=number(grams,10000);
 if(!item||g==null||g<=0)return null;
 return Object.fromEntries(nutrients.map(k=>[k,round(item[k]*g/100)]));
}
export function fiberEstimate(id,grams){
 const item=catalog.find(x=>x.id===id),g=number(grams,10000);
 if(!Number.isFinite(item?.fiber)||g==null||g<=0)return null;
 return round(item.fiber*g/100);
}
const absent=x=>x==null||typeof x==="string"&&!x.trim();
// An old meal may have no fiber field. A known subtotal is not a total.
function addFiber(totals,rows){
 const values=rows.map(row=>number(row.fiber,10000));
 if(values.every(n=>n!=null))totals.fiber=round(values.reduce((s,n)=>s+n,0));
}
export function validateItem(row){
 const food=String(row.food||"").trim(),grams=number(row.grams,10000);
 const unitOnly=row.unitOnly===true&&absent(row.grams)&&number(row.unitCount,10000)>0&&typeof row.unitLabel==='string'&&row.unitLabel.trim().length>0;
 if(!food||food.length>140||(!unitOnly&&!(grams>0)))throw Error("Informe alimento e porção.");
 const macros=Object.fromEntries(nutrients.map(k=>[k,number(row[k],k==="kcal"?20000:10000)]));
 // Missing is not zero. Explicit zero is accepted.
 const reported=row.mealMacrosOnly===true&&['protein','carbs','fat'].every(k=>row[k]===null);
 if(macros.kcal==null||(!reported&&nutrients.some(k=>macros[k]==null)))throw Error("Revise calorias e os três macros antes de salvar.");
 if(!absent(row.fiber)){
  macros.fiber=number(row.fiber,10000);
  if(macros.fiber==null)throw Error("Confira a quantidade de fibra.");
 }
 const portion=reported?{mealMacrosOnly:true}:{};
 if(!absent(row.unitCount)){
  portion.unitCount=number(row.unitCount,10000);
  if(!(portion.unitCount>0))throw Error("Confira o número de unidades.");
 }
 if(portion.unitCount&&typeof row.unitLabel==='string'&&row.unitLabel.trim())portion.unitLabel=row.unitLabel.trim().slice(0,38);
 if(unitOnly)portion.unitOnly=true;
 if(typeof row.barcode==='string'&&/^\d{8,14}$/.test(row.barcode))portion.barcode=row.barcode;
 const referenceId=catalog.some(x=>x.id===row.referenceId)?row.referenceId:null;
 return {food,grams,...portion,...macros,referenceId,uncertainty:{portion:!!row.uncertainty?.portion,oil:!!row.uncertainty?.oil,sauce:!!row.uncertainty?.sauce},method:"user-reviewed-estimate"};
}
export function mealDraft(items,{photoUsed=false}={}){
 if(!Array.isArray(items)||items.length<1||items.length>40)throw Error("Registre pelo menos um alimento.");
 const checked=items.map(validateItem);
 // An explicitly reported meal total is never distributed between its foods.
 // Reject mixed records so a partial amount cannot silently become a total.
 const reported=checked.some(i=>i.mealMacrosOnly);
 const totalProtein=number(items[0].mealProtein,10000);
 if(reported){
  if(totalProtein==null||!checked.every(i=>i.mealMacrosOnly)||items.slice(1).some(i=>i.mealProtein!=null))
    throw Error("Informe a proteína total da refeição.");
  checked[0].mealProtein=totalProtein;
 }
 const totals=Object.fromEntries(nutrients.map(k=>[k,checked.every(x=>x[k]!=null)?round(checked.reduce((s,x)=>s+x[k],0)):null]));
 if(reported)totals.protein=totalProtein;
 addFiber(totals,checked);
 return {items:checked,totals,photoUsed:!!photoUsed,method:"user-reviewed-estimate"};
}
export function reconcileMealDay(rows,date,imported,choice=null){
 // Native records are individual meals. Imported observation is a daily total,
 // not an independent meal. Never add them together.
 const distinct=new Map(),conflicted=new Set();
 for(const row of rows){
  if(row.date!==date||!row.id||row.voided||!row.totals)continue;
  if(distinct.has(row.id)&&JSON.stringify(distinct.get(row.id).totals)!==JSON.stringify(row.totals))conflicted.add(row.id);
  distinct.set(row.id,row);
 }
 if(conflicted.size)return {status:"conflict",native:null,imported};
 const meals=[...distinct.values()];
 if(!meals.length)return {status:imported?"imported":"missing",totals:imported||null,count:0};
 const native=Object.fromEntries(nutrients.map(k=>[k,meals.every(m=>number(m.totals[k],100000)!=null)?round(meals.reduce((s,m)=>s+Number(m.totals[k]),0)):null]));
 addFiber(native,meals.map(m=>m.totals));
 if(imported&&choice!=="native"&&choice!=="imported")return {status:"reconcile",totals:null,native,imported,count:meals.length};
 return {status:imported&&choice==="imported"?"imported":"native",totals:imported&&choice==="imported"?imported:native,native,imported,count:meals.length};
}

// The first food can carry the time of the original meal across append-only
// revisions. validateItem strips it from suggestions and repeated meals.
export function mealRecordedAt(row){
 const at=row.items?.[0]?.mealRecordedAt;
 if(at===null)return null;
 return typeof at==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(at)&&Number.isFinite(Date.parse(at))?at:row.created_at;
}

// The diary date is a local calendar date, never a UTC slice of created_at.
// The time is optional: an entry added later need not have a known meal time.
const zone='America/Sao_Paulo';
const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const timeFmt=new Intl.DateTimeFormat('pt-BR',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const mealDay=(instant=new Date())=>dayFmt.format(new Date(instant));
export const mealTime=instant=>instant!=null&&Number.isFinite(+new Date(instant))?timeFmt.format(new Date(instant)):'';
export function mealWhen(date,time,today=mealDay()){
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||date>today||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)
   throw Error('Escolha hoje ou uma data anterior.');
 if(!time)return {entry_date:date,recordedAt:null};
 if(/^([01]\d|2[0-3]):[0-5]\d$/.test(time)){
  // São Paulo used summer time in earlier years. Require a local round trip
  // to reject a nonexistent wall-clock time on an old transition day.
  for(const offset of ['-03:00','-02:00']){
   const instant=date+'T'+time+':00'+offset;
   if(mealDay(instant)===date&&mealTime(instant)===time)return {entry_date:date,recordedAt:instant};
  }
 }
 throw Error('Confira o horário da refeição em São Paulo.');
}

// Position in the original record is the identity of an item. Never look it
// up by name: a picture can contain two portions of the same food.
export const mealSlots=Object.freeze({breakfast:'Café da manhã',lunch:'Almoço',dinner:'Jantar',snack:'Lanches'});
export function itemSlot(entry,index){
 const slot=entry.item_slots?.[index]??entry.meal_slot;
 return Object.hasOwn(mealSlots,slot)?slot:null;
}
export function allocation(entry){
 return {meal_slot:entry.meal_slot??null,item_slots:entry.item_slots??null};
}
export function allocateItem(entry,index,slot){
 if(entry.kind!=='meal'||!Number.isInteger(index)||!entry.items?.[index]||!Object.hasOwn(mealSlots,slot))
   throw Error('Confira o alimento e a refeição.');
 if(entry.items.length===1)return {meal_slot:slot,item_slots:null};
 const overrides={...entry.item_slots};
 if(slot===entry.meal_slot)delete overrides[index];else overrides[index]=slot;
 return {meal_slot:entry.meal_slot??null,item_slots:Object.keys(overrides).length?overrides:null};
}
export function afterRemoval(entry,index){
 const remaining=entry.items.map((_,i)=>itemSlot(entry,i));
 remaining.splice(index,1);
 if(new Set(remaining).size===1)return {meal_slot:remaining[0],item_slots:null};
 const overrides=Object.fromEntries(remaining.flatMap((slot,i)=>slot&&slot!==entry.meal_slot?[[i,slot]]:[]));
 return {meal_slot:entry.meal_slot??null,item_slots:Object.keys(overrides).length?overrides:null};
}
export function slotGroups(entry){
 const groups=new Map();
 for(let i=0;i<entry.items.length;i++){
   const slot=itemSlot(entry,i);
   if(!groups.has(slot))groups.set(slot,{slot,indices:[]});
   groups.get(slot).indices.push(i);
 }
 return [...groups.values()];
}
