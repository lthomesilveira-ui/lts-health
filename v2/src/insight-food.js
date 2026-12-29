// Pure descriptions of closed days. Reuse the diary's ranking, native/imported
// choice and conflict rules. There is no target, inferred phase or write here.
import {calendar,dailyPoints,localDay,shift,training} from './week-model.js';

const integer=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:0});
// Round even a negative half away from zero. Keep all means unrounded
// until the last display step, allowing for binary representation of halves.
const round=v=>Math.sign(v)*Math.round(Math.abs(v)+4*Number.EPSILON*Math.max(1,Math.abs(v)))||0;
const n=v=>integer.format(round(v));
const avg=(xs,key)=>xs.reduce((sum,x)=>sum+(key?x[key]:x),0)/xs.length;
const date=d=>d.slice(8)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
const span=(a,b)=>(a.slice(0,4)===b.slice(0,4)?date(a).slice(0,5):date(a))+' a '+date(b);
const months='janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&shift(d,0)===d;
const observed=x=>x&&!x.partial&&!x.ambiguous&&Number.isFinite(x.value)&&x.value>0;
// Only the archive may bridge known labels for the same original diary.
// The weekly comparison still requires the exact cohorts per matched day.
const mfpLabels=new Set(['myfitnesspal','myfitnesspal export','apple saúde · myfitnesspal','myfitnesspal via apple health']);
const origin=x=>mfpLabels.has(String(x.source).trim().toLowerCase())?'MyFitnessPal':x.source;
const days=v=>n(v)+(v===1?' dia':' dias');
const items={
  density:'Proteína e treino',balance:'Balanço de energia',
  season:'Seu histórico nesta época',gaps:'Ritmo dos registros'
};
function empty(id,period,headline,action,sample='Sem comparação'){
  return {id,title:items[id],headline,action,period,sample,confidence:'Baixa',details:[],score:0,empty:true};
}
function series(store,today){
  const read=key=>{
    const keys=key==='active'||key==='total'?[key]:[key,'nutrition','mealEntries'];
    if(!keys.every(k=>store.status[k]==='ready'&&Array.isArray(store.data[k])))return null;
    return dailyPoints(key,store,today);
  };
  const energy=read('energy'),protein=read('protein'),active=read('active'),reported=read('total');
  // Keep absence separate from a partial or unreconciled day, including days
  // with only one nutrient. Do not compare protein and kcal from different apps.
  const meals=new Map();
  if(energy&&protein)for(const [day,p] of protein){
    const e=energy.get(day);
    if(day>=today||!validDate(day)||!observed(e)||!observed(p)||e.source!==p.source)continue;
    meals.set(day,{day,protein:p.value,energy:e.value,source:origin(p),p:p.cohort,e:e.cohort});
  }
  return {energy,protein,active,reported,meals,...calendar('7',today),store};
}
function movement(value,plural=false){
  const change=round(value);
  if(!change)return plural?'ficaram estáveis':'ficou estável';
  return (change>0?(plural?'subiram ':'subiu '):(plural?'caíram ':'caiu '))+n(Math.abs(change))+'%';
}
function density({meals,bounds,previousBounds,store}){
  const now=[],prior=[],period=span(previousBounds.start,bounds.end);
  for(let i=0;i<7;i++){
    const a=meals.get(shift(bounds.start,i)),b=meals.get(shift(previousBounds.start,i));
    if(!a||!b||a.e!==b.e||a.p!==b.p)continue;
    now.push(a);prior.push(b);
  }
  if(now.length<5)return empty('density',period,'Ainda faltam dias com proteína e calorias nas duas semanas.',
    'Complete o diário das refeições.',days(now.length)+' em comum');
  const kcal=avg(now,'energy'),oldKcal=avg(prior,'energy'),g=avg(now,'protein'),oldG=avg(prior,'protein');
  const expected=oldG*kcal/oldKcal,delta=round(g-expected);
  const changeP=100*(g/oldG-1),changeE=100*(kcal/oldKcal-1);
  const sessions=store.status.workouts==='ready'&&Array.isArray(store.data.workouts)?
    training({data:{workouts:store.data.workouts},status:{workouts:'ready'}},bounds).sessions:null;
  const workouts=sessions?.length,trained=new Set(sessions?.map(s=>s.workout_date));
  const withTraining=now.filter(row=>trained.has(row.day)),without=now.filter(row=>!trained.has(row.day));
  const trainingNote=withTraining.length>=2&&without.length>=2?
    'Nesta semana, foram '+n(avg(withTraining,'protein'))+' g por dia nos '+days(withTraining.length)+' com treino e '+
    n(avg(without,'protein'))+' g nos '+days(without.length)+' sem treino registrado. A diferença pode ser casual.':'';
  const trainingText=workouts? n(workouts)+(workouts===1?' treino':' treinos'):'';
  const trainGap=trainingNote?round(avg(withTraining,'protein')-avg(without,'protein')):0;
  const dailyHeadline=Math.abs(trainGap)>=10?'Nos '+days(withTraining.length)+' com treino, foram '+n(avg(withTraining,'protein'))+' g de proteína por dia, contra '+n(avg(without,'protein'))+' g nos demais.':'';
  const near=Math.abs(delta)<3;
  const headline=near?'A proteína acompanhou as calorias e ficou em '+n(g)+' g por dia.':
    'A proteína '+movement(changeP)+' e as calorias '+movement(changeE,true)+'. Cerca de '+n(Math.abs(delta))+
    ' g/dia '+(delta<0?'a menos':'a mais')+' que na proporção anterior.';
  const action=delta<0&&!near?
    (trainingNote&&avg(withTraining,'protein')<avg(without,'protein')?'Confira a proteína nos dias de treino.':'Confira a proteína por refeição.'):
    'Compare as porções de proteína das duas semanas.';
  return {id:'density',title:items.density,headline,action,period,dailyHeadline,
    dailyContext:{period:span(bounds.start,bounds.end),sample:days(now.length)+' · '+days(withTraining.length)+' com treino',confidence:'Baixa'},
    dailyAction:trainGap<0?'Confira a proteína nas refeições desses dias.':'Confira os dias sem treino registrado.',
    sample:days(now.length*2)+(trainingText?' · '+trainingText+' nesta semana':''),
    confidence:now.length===7?'Moderada':'Baixa',score:near?53:Math.abs(delta)>=15?97:82,
    details:[
      span(previousBounds.start,previousBounds.end)+' · '+n(oldG)+' g e '+n(oldKcal)+' kcal por dia.',
      span(bounds.start,bounds.end)+' · '+n(g)+' g e '+n(kcal)+' kcal por dia.'+
        (workouts===0?' Sem treino registrado.':trainingText?' Você registrou '+trainingText+'.':''),
      'Mantida a proporção de proteína por caloria da semana anterior, seriam cerca de '+n(expected)+' g por dia com as calorias desta semana.',
      ...(trainingNote?[trainingNote]:[]),
      'Comparamos '+days(now.length)+' em cada semana, nos mesmos dias da semana e nas mesmas fontes. Isso descreve o diário, sem explicar a causa ou definir uma meta.'
    ]};
}
function basalHistory(store,bounds){
  const byDate=new Map();
  if(store.status.body!=='ready')return [];
  for(const row of store.data.body||[]){
    const day=String(row.measured_at||'').slice(0,10);
    if(!validDate(day)||day>bounds.end||day<shift(bounds.start,-90)||!['number','string'].includes(typeof row.bmr_kcal))continue;
    const kcal=Number(row.bmr_kcal);
    if(!Number.isFinite(kcal)||kcal<=0)continue;
    if(!byDate.has(day))byDate.set(day,new Set());
    byDate.get(day).add(kcal);
  }
  // If a newer measurement is ambiguous, don't silently fall back to an older one.
  return [...byDate].map(([day,set])=>({day,kcal:set.size===1?[...set][0]:null})).sort((a,b)=>b.day.localeCompare(a.day));
}
function balance({store,energy,active,reported,bounds}){
  const estimates=basalHistory(store,bounds),period=span(bounds.start,bounds.end),paired=[];
  for(let i=0;i<7;i++){
    const day=shift(bounds.start,i),e=energy?.get(day),a=active?.get(day);
    const base=estimates.find(b=>b.day<=day);
    if(!observed(e)||!observed(a)||!base?.kcal||base.day<shift(day,-90))continue;
    paired.push({e:e.value,a:a.value,b:base.kcal,date:base.day,source:a.cohort,reported:reported?.get(day)});
  }
  if(!estimates.length)return empty('balance',period,'Falta uma estimativa recente do gasto em repouso.','Registre o metabolismo basal da última avaliação.');
  if(paired.length<5||new Set(paired.map(p=>p.source)).size>1)return empty('balance',period,
    'Precisamos de cinco dias com alimentação e atividade registradas juntos.','Confira a alimentação e a sincronização da atividade.',days(paired.length)+' em comum');
  const intake=avg(paired,'e'),activity=avg(paired,'a'),base=avg(paired,'b'),total=base+activity;
  const delta=round(intake-total);
  // This is an approximation with limited precision. Never classify a
  // shortfall as real weight loss or as evidence of an incomplete diary.
  const near=Math.abs(delta)<50;
  // A total already includes activity. Compare it against the sum only for
  // overlapping dates, never add it to any component. These are display
  // safeguards against unreliable estimates, not physiological thresholds.
  const overlap=paired.filter(p=>observed(p.reported));
  const joint=overlap.length>=5&&new Set(overlap.map(p=>p.reported.cohort)).size===1;
  const check=joint?avg(overlap.map(p=>p.reported.value)):null;
  const computed=joint?avg(overlap,'a')+avg(overlap,'b'):null;
  const difference=joint?Math.abs(check-computed):null;
  const discordant=joint&&difference>=Math.max(200,check*.15);
  const extreme=Math.abs(intake-total)>=total*.30;
  const uncertain=discordant||extreme;
  const other=joint&&/^polar flow\b/i.test(overlap[0].reported.source)?'A Polar':'O total informado';
  const headline=discordant?'As estimativas de gasto diferem em cerca de '+n(difference)+' kcal por dia. O saldo é incerto.':
    extreme?'A diferença de '+n(Math.abs(delta))+' kcal por dia é grande demais para confiar só nessa conta.':
    near?'As calorias registradas ficaram perto do gasto estimado de '+n(total)+' kcal por dia.':
      'Você anotou cerca de '+n(Math.abs(delta))+' kcal por dia '+(delta<0?'abaixo':'acima')+' do gasto estimado.';
  return {id:'balance',title:items.balance,headline,
    action:uncertain?'Confira os registros e acompanhe o peso.':'Acompanhe o peso para conferir a tendência.',
    period,sample:days(paired.length)+(joint?' · '+days(overlap.length)+' com gasto total':' em comum'),
    confidence:'Baixa',score:uncertain?86:near?49:Math.abs(delta)>=250?83:69,
    details:[
      'Por dia, você registrou '+n(intake)+' kcal. Somamos o gasto em repouso de '+n(base)+' kcal às '+n(activity)+' kcal de atividade, cerca de '+n(total)+' kcal ao todo.',
      ...(joint?[other+' indica '+n(check)+' kcal por dia. A soma de repouso e atividade dá '+n(computed)+' kcal nos mesmos dias. A alimentação registrada nesses dias foi de '+n(avg(overlap,'e'))+' kcal por dia.']:[]),
      'Saldo aparente de '+(delta>0?'+':'')+n(delta)+' kcal por dia. É a diferença entre o diário e essa soma.',
      ...(uncertain?['As fontes podem medir a atividade de formas diferentes. Confira as porções e as pesagens antes de mudar o plano.']:[]),
      'Gasto em repouso da avaliação de '+[...new Set(paired.map(p=>p.date))].map(date).join(' e ')+'. Usamos a última estimativa disponível em cada dia, por até 90 dias. O treino já entra no gasto ativo.',
      'Refeições sem registro e erros na estimativa podem mudar esse saldo. Ele não confirma déficit nem ganho de peso. Pese-se em condições semelhantes em três ou quatro dias por semana para comparar.'
    ]};
}

function seasonalSample(meals,dates){
  const threshold=Math.max(5,Math.ceil(dates.length*.7));
  const current=dates.map(d=>meals.get(d)).filter(Boolean);
  if(current.length<threshold)return null;
  // Same calendar date, looking back at most eight years. Never shift a leap
  // day into March. A sparse year must not determine a "typical" month.
  const years=[];
  for(let back=1;back<=8;back++){
    const matches=new Map();
    for(const row of current){
      const day=(Number(row.day.slice(0,4))-back)+row.day.slice(4);
      const old=meals.get(day);
      if(old&&old.source===row.source)matches.set(row.day,old);
    }
    if(matches.size>=threshold)years.push(matches);
  }
  if(years.length<2)return null;
  const pairs=[];
  for(const row of current){
    const history=years.map(y=>y.get(row.day)).filter(Boolean);
    if(history.length>=2)pairs.push({row,history});
  }
  if(pairs.length<threshold)return null;
  return pairs;
}
function season({meals,bounds}){
  const end=bounds.end,month=end.slice(0,8)+'01',count=Number(end.slice(-2));
  const dates=(start,n)=>Array.from({length:n},(_,i)=>shift(start,i));
  const full=seasonalSample(meals,dates(month,count));
  const rows=full||seasonalSample(meals,dates(bounds.start,7));
  const period=span(full?month:bounds.start,end);
  if(!rows)return empty('season',period,'Ainda faltam registros das mesmas datas em dois anos anteriores.',
    'Continue o diário ou importe o histórico de refeições.');
  const past=rows.flatMap(x=>x.history),years=[...new Set(past.map(r=>r.day.slice(0,4)))].sort();
  const compare=k=>[avg(rows.map(r=>r.row),k),avg(rows.map(r=>avg(r.history,k)))];
  const [g,typical]=compare('protein'),[kcal,oldKcal]=compare('energy');
  const diff=round(g-typical);
  const periods=new Set(rows.flatMap(x=>x.history.map(r=>Number(x.row.day.slice(0,4))-Number(r.day.slice(0,4))))).size;
  const label=full?'em '+months[Number(end.slice(5,7))-1]:'nesta semana';
  const direction=Math.abs(diff)<3?'perto da sua média':diff>0?'acima da sua média':'abaixo da sua média';
  return {id:'season',title:items.season,
    monthComparison:full&&periods>=3&&rows.length>=7?
      {month:months[Number(end.slice(5,7))-1],current:round(g),history:round(typical),days:rows.length,years:periods}:null,
    headline:'Você registrou '+n(g)+' g de proteína por dia '+label+', '+direction+' de '+n(typical)+' g nas mesmas datas.',
    action:'Compare as refeições desta época com as de outros anos.',
    period,sample:days(rows.length+past.length)+' · '+periods+' anos anteriores',
    confidence:periods>=3&&rows.length>=7?'Moderada':'Baixa',score:Math.abs(diff)>15?76:58,
    details:[
      'Nas mesmas datas, a média de calorias foi de '+n(kcal)+' kcal por dia agora e de '+n(oldKcal)+' kcal nos anos anteriores.',
      days(rows.length)+' agora e '+days(past.length)+' no histórico de '+years.join(', ')+'.',
      'Buscamos até oito anos anteriores na mesma fonte. Cada data tem o mesmo peso e exige pelo menos dois anos com registro. Lacunas e mudanças na forma de importar podem afetar essa leitura.'
    ]};
}

// Follow non-overlapping 14-day blocks. Contrast a week with 1–3 missing
// dates against a full week from the same source, close in time. Outcomes
// always belong to the *next* week. Missing days never contribute 0 g.
function gapBlocks({meals,energy,protein,bounds}){
  const blocks=[],start=Number(bounds.end.slice(0,4))-8+bounds.end.slice(4);
  if(!meals.size)return blocks;
  const first=[...meals.keys()].reduce((a,b)=>a<b?a:b);
  for(let end=bounds.end;end>=start;end=shift(end,-14)){
    const from=shift(end,-13);
    if(from<start||from<first)break;
    const before=[],after=[],sources=new Set();
    let failed=false;
    for(let i=0;i<14;i++){
      const day=shift(from,i),row=meals.get(day);
      if(row){sources.add(row.source);(i<7?before:after).push(row);}
      else if(protein.has(day)||energy.has(day)){failed=true;break;}
    }
    if(!failed&&before.length>=4&&sources.size===1){
      blocks.push({from,end,gap:before.length<7,after,source:before[0].source});
    }
  }
  return blocks;
}
function matchBlocks(blocks){
  const controls=blocks.filter(x=>!x.gap),pairs=[];
  for(const g of blocks.filter(x=>x.gap)){
    let nearest=null,best=183;
    for(const row of controls){
      if(!row||row.source!==g.source)continue;
      const distance=Math.abs(Date.parse(row.end)-Date.parse(g.end))/86400000;
      if(distance<best){nearest=row;best=distance;}
    }
    if(!nearest)continue;
    controls.splice(controls.indexOf(nearest),1);
    pairs.push([g,nearest]);
  }
  return pairs;
}
function gaps(model){
  const pairs=matchBlocks(gapBlocks(model));
  const length=pairs.length;
  if(length<5)return empty('gaps',span(model.bounds.start,model.bounds.end),'Ainda não há semanas suficientes para comparar o que acontece após uma pausa.',
    'Registre as refeições nos próximos dias.');
  const blocks=pairs.flat(),start=blocks.map(x=>x.from).sort()[0],end=blocks.map(x=>x.end).sort().at(-1);
  const nextGap=side=>pairs.filter(p=>p[side].after.length<7).length;
  const a=nextGap(0),b=nextGap(1);
  const delta=a-b;
  const matched=pairs.filter(([a,b])=>a.after.length===7&&b.after.length===7);
  const completeMean=side=>n(avg(matched.flatMap(pair=>pair[side].after),'protein'));
  const count=blocks.reduce((sum,x)=>sum+x.after.length,0);
  const result=matched.length>=5?'Nas semanas seguintes com os sete dias preenchidos, a proteína ficou em '+completeMean(0)+
    ' g por dia após uma pausa e '+completeMean(1)+' g após uma semana completa. Foram '+matched.length+' semanas de cada tipo.':
    'Faltam semanas seguintes completas para comparar a proteína sem contar ausências como zero.';
  const headline='Depois de uma pausa, faltaram registros na semana seguinte em '+a+' de '+length+
    ' casos, contra '+b+' de '+length+' após uma semana completa.';
  return {id:'gaps',title:items.gaps,headline,action:delta>0?'Retome o diário na próxima refeição após uma pausa.':'Use a próxima refeição para manter o diário em dia.',
    period:span(start,end),sample:days(count)+' · '+blocks.length+' semanas seguintes',
    confidence:'Baixa',score:Math.abs(delta)/length>=.2?71:48,
    details:[
      result,
      'Uma pausa é uma semana com um a três dias sem registro. Comparamos períodos da mesma fonte, separados por no máximo seis meses. Cada semana entra uma vez. A semana seguinte entra mesmo sem registros. Excluímos pares com registros em conflito.',
      'Esse padrão descreve o diário. Uma falha de sincronização também pode deixar lacunas. Para avaliar se a alimentação piorou, é preciso saber seu objetivo.'
    ]};
}

export function dailyFoodInsights(store,today=localDay()){
  const model=series(store,today);
  return [density(model),balance(model)];
}
export function foodInsights(data,status,today=localDay()){
  const rows=data.sourceMetrics||[];
  const daily={...data,nutrition:(data.weekNutrition||data.nutrition||[]).filter(r=>!String(r.source_record_id||'').startsWith('native-food:'))};
  const ready={...status};
  for(const [key,type] of [['energy','dietary_energy_kcal'],['protein','dietary_protein_g'],['active','active_energy_kcal'],['total','total_energy_kcal']]){
    daily[key]=rows.filter(r=>r.metric_type===type);
    ready[key]=status.sourceMetrics;
  }
  const model=series({data:daily,status:ready},today);
  return [density(model),balance(model),season(model),gaps(model)];
}
