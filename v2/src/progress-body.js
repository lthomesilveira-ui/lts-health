import {fmtNum,num,norm,fmtDate} from './core.js';
import {validDay} from './history-tools.js';
import {shift} from './week-model.js';
import {targets} from './progress-goal.js';

const at=r=>validDay(r?.measured_at);
const elapsed=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const one=n=>fmtNum(n,0,1);
const keys=Object.keys(targets);
const real=v=>v&&!/unknown|nao inform|sem inform|not (provided|reported|informed)|indefinido|^n\/a$/.test(v);
const from=r=>norm(r?.device_name||r?.device),source=r=>norm(r?.source);
const valid=(row,k)=>num(row?.[k])>0&&(k!=='body_fat_pct'||num(row[k])<=100);
const same=(a,b)=>real(from(a))&&real(source(a))&&from(a)===from(b)&&source(a)===source(b);
const distance=(x,[lo,hi])=>Math.max(0,lo-x,x-hi);
const date=d=>fmtDate(d).slice(0,5);
const metricName=k=>k==='body_fat_pct'?'gordura':k==='skeletal_muscle_mass_kg'?'músculo':'peso';
export function describeTarget(band){
  return !band?'':band[0]===band[1]?one(band[0]):one(band[0])+' a '+one(band[1]);
}

// Keep distinct dates, the latest measurement and its documented device.
// A weight-only entry cannot create a new body-fat comparison.
export function bodyReadout(rows,today,goal){
  const records=(rows||[]).filter(r=>at(r)&&at(r)<=today).sort((a,b)=>at(b).localeCompare(at(a)));
  const weight=records.find(r=>valid(r,'weight_kg'));
  const bios=records.filter(r=>valid(r,'body_fat_pct')||valid(r,'skeletal_muscle_mass_kg')||valid(r,'fat_mass_kg'));
  const last=bios[0],unique=r=>r&&bios.filter(o=>at(o)===at(r)).length===1;
  const previous=unique(last)?bios.find(r=>at(r)<at(last)&&same(r,last)):null;
  const before=unique(previous)?previous:null;
  const linked=before?bios.filter(r=>same(r,last)&&unique(r)):[];
  const gap=before?elapsed(at(before),at(last)):0;
  const key=goal?.phase==='gain'?'skeletal_muscle_mass_kg':'body_fat_pct';
  const out={weight,last,before,date:at(last),previous:at(before),next:last?shift(at(last),28):null,gap,
    changes:{},trends:{},forecast:'',period:last?fmtDate(at(last)):'Sem medição',
    headline:!last?'Registre sua primeira medição.':'Repita a medição no mesmo aparelho.'};
  if(!before)return out;
  out.period=date(at(before))+' a '+fmtDate(at(last));
  for(const k of keys){
    if(!valid(last,k)||!valid(before,k))continue;
    const delta=+(num(last[k])-num(before[k])).toFixed(1),band=goal?.bands?.[k];
    const move=delta>0?'subiu':delta<0?'caiu':'se manteve';
    const diff=band?distance(num(last[k]),band):null;
    const step=band?distance(num(before[k]),band)-diff:null;
    const result=band?diff===0?'na meta':step>0?'mais perto da meta':step<0?'mais longe da meta':'fora da meta':'';
    const text=move+(delta?' '+one(Math.abs(delta))+(k==='body_fat_pct'?(Math.abs(delta)===1?' ponto percentual':' pontos percentuais'):' kg'):'');
    out.changes[k]={delta,text,move,result,actual:num(last[k]),rate:gap>=14?delta*28/gap:null};
    // Only extrapolate one measurement cycle, from three repeated,
    // same-direction observations. Do not forecast from intake alone.
    const start=linked[2];
    if(!start||gap<14||gap>84||!valid(start,k)||elapsed(at(start),at(before))<14||
       elapsed(at(start),at(before))>84||elapsed(at(last),today)>28)continue;
    const prior=num(before[k])-num(start[k]);
    if(!(prior*delta>0))continue;
    const speed=(num(last[k])-num(start[k]))*28/elapsed(at(start),at(last));
    const future=num(last[k])+speed;
    if(future>0&&future<(k==='body_fat_pct'?100:650))out.trends[k]={speed,future};
  }
  const name=metricName(key),c=out.changes[key],unit=targets[key][1],trend=out.trends[key];
  if(c){
    const first=name[0].toUpperCase()+name.slice(1),m=out.changes.skeletal_muscle_mass_kg;
    const match=goal?.phase==='maintain'?Object.values(out.changes).filter(x=>x.result):[];
    if(!goal)out.headline=one(before[key])===one(last[key])&&(!m||one(before.skeletal_muscle_mass_kg)===one(m.actual))?
      'Sem mudança nas medições exibidas. Gordura corporal de '+one(last[key])+'%'+(m?' e massa muscular de '+one(m.actual)+' kg':'')+'.':
      'Gordura corporal de '+one(before[key])+'% para '+one(last[key])+'%'+(m?' e massa muscular de '+one(before.skeletal_muscle_mass_kg)+' kg para '+one(m.actual)+' kg':'')+'.';
    else if(goal.phase==='maintain')out.headline=match.length?
      (match.every(x=>x.result==='na meta')?'As medidas avaliadas estão nas suas metas.':'Há medidas fora das suas metas.'):
      'Defina os limites que quer manter.';
    else{
      const suffix=unit==='%'?'%':' kg';
      const toward=key==='body_fat_pct'?c.delta<0:c.delta>0;
      const result=c.result||(toward?'na direção desejada':c.delta?'na direção oposta ao objetivo':'sem mudança');
      out.headline=first+' de '+one(before[key])+suffix+' para '+one(c.actual)+suffix+', '+result+'.';
    }
    if(trend)out.forecast='Ritmo nas últimas três medições de '+(trend.speed>0?'+':'')+one(trend.speed)+(unit==='%'?' ponto percentual':' kg')+' a cada quatro semanas. Se continuar, '+name+' perto de '+one(trend.future)+(unit==='%'?'%':' kg')+' em '+date(out.next)+'.';
  }
  return out;
}
export function bodyNotes(model,goal){
  const rows=Object.entries(model.changes).map(([k,c])=>{
    const span=goal?.bands?.[k],unit=targets[k][1];
    return targets[k][0]+' '+c.text+' para '+one(c.actual)+(unit==='%'?'%':' kg')+(span?' · meta '+describeTarget(span)+' '+unit+' · '+c.result:'')+'.';
  });
  if(model.weight&&at(model.weight)!==model.date)rows.push('Peso mais recente de '+one(model.weight.weight_kg)+' kg em '+fmtDate(at(model.weight))+'.');
  if(goal?.from)rows.push('Objetivo escolhido em '+fmtDate(goal.from)+'. A leitura usa sua meta atual, inclusive para comparar medições anteriores.');
  return rows;
}