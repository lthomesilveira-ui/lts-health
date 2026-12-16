// Pilot only. Never infer actual consumption from a photo or a plan.
// TACO, NEPA/UNICAMP, 4th ed. (2011), table 1. Values per edible 100 g.
// Small verified starter catalog; users can enter all fields manually.
export const catalog=[
 {id:"taco-1",name:"Arroz integral cozido",kcal:124,protein:2.6,carbs:25.8,fat:1.0},
 {id:"taco-3",name:"Arroz branco cozido",kcal:128,protein:2.5,carbs:28.1,fat:0.2},
 {id:"taco-561",name:"Feijão carioca cozido",kcal:76,protein:4.8,carbs:13.6,fat:0.5},
 {id:"taco-408",name:"Peito de frango sem pele cozido",kcal:163,protein:31.5,carbs:0,fat:3.2},
 {id:"taco-410",name:"Peito de frango sem pele grelhado",kcal:159,protein:32,carbs:0,fat:2.5},
];
export const reference="https://nepa.unicamp.br/wp-content/uploads/sites/27/2023/10/taco_4_edicao_ampliada_e_revisada.pdf";
export const nutrients=["kcal","protein","carbs","fat"];
const number=(raw,max)=>{if(raw==null||String(raw).trim()==="")return null;const n=Number(raw);return Number.isFinite(n)&&n>=0&&n<=max?n:null;};
const round=n=>Math.round(n*10)/10;
export function estimate(id,grams){
 const item=catalog.find(x=>x.id===id),g=number(grams,10000);
 if(!item||g==null||g<=0)return null;
 return Object.fromEntries(nutrients.map(k=>[k,round(item[k]*g/100)]));
}
export function validateItem(row){
 const food=String(row.food||"").trim(),grams=number(row.grams,10000);
 if(!food||food.length>140||grams==null||grams<=0)throw Error("Informe alimento e porção.");
 const macros=Object.fromEntries(nutrients.map(k=>[k,number(row[k],k==="kcal"?20000:10000)]));
 // Missing is not zero. Explicit zero is accepted.
 if(nutrients.some(k=>macros[k]==null))throw Error("Revise calorias e os três macros antes de salvar.");
 const referenceId=catalog.some(x=>x.id===row.referenceId)?row.referenceId:null;
 return {food,grams,...macros,referenceId,uncertainty:{portion:!!row.uncertainty?.portion,oil:!!row.uncertainty?.oil,sauce:!!row.uncertainty?.sauce},method:"user-reviewed-estimate"};
}
export function mealDraft(items,{photoUsed=false}={}){
 if(!Array.isArray(items)||items.length<1||items.length>40)throw Error("Registre pelo menos um alimento.");
 const checked=items.map(validateItem);
 return {items:checked,totals:Object.fromEntries(nutrients.map(k=>[k,round(checked.reduce((s,x)=>s+x[k],0))])),photoUsed:!!photoUsed,method:"user-reviewed-estimate"};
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
 if(imported&&choice!=="native"&&choice!=="imported")return {status:"reconcile",totals:null,native,imported,count:meals.length};
 return {status:imported&&choice==="imported"?"imported":"native",totals:imported&&choice==="imported"?imported:native,native,imported,count:meals.length};
}
