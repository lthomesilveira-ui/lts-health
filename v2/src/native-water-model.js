// Imported daily totals and native consumption events are independent.
export function manualWaterDay(rows=[],date){
 const unique=new Map();
 for(const row of rows){
  if(row.entry_date!==date||!row.entry_id||!['drink','use_manual','use_imported'].includes(row.kind))continue;
  unique.set(row.entry_id,row);
 }
 const all=[...unique.values()].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))||b.entry_id.localeCompare(a.entry_id));
 const drinks=all.filter(r=>r.kind==='drink'&&Number.isInteger(r.volume_ml)&&r.volume_ml>0);
 const decision=all.find(r=>r.kind!=='drink')?.kind||null;
 return {drinks,total:drinks.reduce((sum,r)=>sum+r.volume_ml,0),decision,updated:drinks[0]?.created_at};
}
export function resolveWaterDay(rows,date,imported,importedPresent=!!imported){
 const manual=manualWaterDay(rows,date);
 if(!manual.drinks.length)return {point:imported,manual,needsReview:false,imported,overlap:importedPresent};
 const needsReview=importedPresent&&!manual.decision;
 if(needsReview)return {point:{date,ambiguous:true},manual,needsReview,imported,overlap:importedPresent};
 if(importedPresent&&manual.decision==='use_imported')return {point:imported||{date,ambiguous:true},manual,needsReview:false,imported,overlap:importedPresent};
 return {point:{date,value:manual.total,source:'LTS Health',cohort:'lts-health-native-water',updated:manual.updated},manual,needsReview:false,imported,overlap:importedPresent};
}
export function waterVolume(raw){
 const value=typeof raw==='number'?raw:Number(String(raw).trim());
 if(!Number.isInteger(value)||value<1||value>100000)throw new Error('invalid_volume');
 return value;
}

export function waterScope(search=''){
 const token=new URLSearchParams(search).get('water-test');
 return /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(token||'')?'qa-'+token:'live';
}
