import {state,esc,fmtDate,fmtNum} from './core.js';
import {trendsModel,trendPeriods} from './trends-model.js';

const labels={
  energy:['Calorias','kcal','M12 2c1 5-7 8-7 13a7 7 0 1 0 14 0c0-3-1-5-3-7 0 2-1 3-2 4 1-4 0-7-2-10ZM10 21c-2-3 1-5 2-7 2 2 4 5 2 7'],
  protein:['Proteína','g','M9 4h6l3 5.3-3 5.2H9L6 9.3 9 4Zm6 10.5 3 5.2h3M9 14.5l-3 5.2H3M6 9.3H2m16 0h4'],
  weight:['Peso','kg','M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM7 8q5-4 10 0m-5 4 2-4'],
  training:['Treinos','sessões','M7 12h10M7 6v12M4 8v8M2 11v2m15-7v12m3-10v8m2-5v2'],
  sleep:['Sono','h/noite','M20.8 14.5A9 9 0 0 1 9.5 3.2a9 9 0 1 0 11.3 11.3ZM17 3v6m-3-3h6']
};
const short=day=>fmtDate(day).slice(0,5);
const range=window=>fmtDate(window.start)+' a '+fmtDate(window.end);
function format(key,value,delta=false){
  const sign=!delta||value===0?'':value<0?'−':'+';
  const n=Math.abs(value);
  const digits=['sleep','weight'].includes(key)?1:0,rounded=fmtNum(n,digits,key==='protein'?1:digits);
  const unit=key==='training'?(n===1?' sessão':' sessões'):' '+labels[key][1];
  return (rounded===fmtNum(0,digits)?'':sign)+rounded+unit;
}

// A missing day occupies its calendar slot. Never connect it to zero or
// bridge a gap with a line. Training bars represent discrete daily counts.
const chartStep=days=>days<=31?1:days<=93?4:days<=186?7:14;
function sparkline(key,daily,calendar){
  const {dates,days}=calendar.current,step=chartStep(days);
  const values=[],labelsByPoint=[];
  for(let start=0;start<days;start+=step){
    const group=daily.slice(start,start+step).filter(Number.isFinite);
    const sum=group.reduce((total,value)=>total+value,0);
    values.push(!group.length?null:key==='training'?sum:key==='weight'?group.at(-1):sum/group.length);
    labelsByPoint.push(short(dates[start])+(step===1?'':' a '+short(dates[Math.min(start+step,days)-1])));
  }
  const samples=values.filter(Number.isFinite);
  if(!samples.length)return '<span class="trendEmpty">Sem registros no período</span>';
  const lo=Math.min(...samples),hi=Math.max(...samples);
  const x=i=>+(5+122*i/(values.length-1)).toFixed(2);
  const y=n=>hi===lo?23:+(39-32*(n-lo)/(hi-lo)).toFixed(2);
  const description=values.map((v,i)=>labelsByPoint[i]+' '+(v==null?'sem registro':format(key,v))).join(', ');
  const parts=[];
  if(key==='training'){
    values.forEach((v,i)=>{
      const height=v?36*v/hi:3,width=values.length===7?12:3.2;
      parts.push(`<rect x="${x(i)-width/2}" y="${41-height}" width="${width}" height="${height}" rx="${Math.min(3,height/2,width/2)}" fill="currentColor" opacity="${v?1:.22}"/>`);
    });
  }else{
    let path='';
    const last=values.lastIndexOf(samples.at(-1));
    values.forEach((v,i)=>{
      if(v==null)return;
      const cx=x(i),cy=y(v);
      path+=(values[i-1]==null?'M':'L')+cx+' '+cy;
      if(i===last||values.length===7||values[i-1]==null||values[i+1]==null)
        parts.push(`<circle cx="${cx}" cy="${cy}" r="${i===last?3.8:2.4}" fill="currentColor"/>`);
    });
    if(samples.length===values.length){
      parts.unshift(`<defs><linearGradient id="tg-${key}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".18"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs><path d="${path}L127 45H5Z" fill="url(#tg-${key})"/>`);
    }
    parts.push(`<path d="${path}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`);
  }
  const measure=step===1?'por dia':(key==='training'?'sessões':key==='weight'?'último peso':'média')+' a cada '+step+' dias';
  return `<svg data-trend-chart data-day-count="${days}" data-group-days="${step}" role="img" aria-label="${esc(labels[key][0]+' '+measure+'. '+description)}" viewBox="-2 0 136 46">${parts.join('')}</svg>`;
}

function sessionBreakdown(current,previous,calendar){
  const list=(name,window,reading)=>{
    const dates=window.dates.flatMap((date,i)=>{
      const count=reading.values[i];
      return count?[(calendar.days>31?fmtDate(date):short(date))+(count>1?' ('+count+' sessões)':'')]:[];
    });
    return `<div><b>${name} · ${range(window)}</b>
      <span>${format('training',reading.value)} em ${reading.records} ${reading.records===1?'dia':'dias'}</span>
      <p>${dates.length?dates.join(' · '):'Nenhuma sessão registrada'}</p></div>`;
  };
  return `<div class="trendBreakdown">${list('Atual',calendar.current,current)}
    ${list('Anterior',calendar.previous,previous)}
    <small>Cada sessão conta uma vez. Duas no mesmo dia contam como duas sessões e um dia ativo.</small>
  </div>`;
}

function card({key,current,previous,available,delta},calendar){
  const [label,,path]=labels[key],{days}=calendar;
  const {mode,value,values,records,lastDate,age,outside}=current;
  const sleep=key==='sleep',weight=key==='weight',training=key==='training';
  const ageText=age===0?'hoje':age===1?'há 1 dia':'há '+age+' dias';
  const type=!available||value==null?'':weight?short(lastDate)+' · '+ageText:
    mode==='partial'?'Total parcial':training?'Ver datas':sleep?'Média':'Média diária';
  const covered=(count,n,what)=>count+' de '+n+' '+what;
  const coverage=training?records+(records===1?' dia ativo':' dias ativos'):covered(records,days,sleep?'noites':'dias');
  let prior=delta!=null?'Antes '+format(key,previous.value):!available?'Leitura indisponível':
    value==null?'Sem comparação':mode==='partial'?'Faltam registros':'Antes '+covered(previous.records,calendar.previous.days,'dias');
  if(sleep&&available){
    const before=previous.value==null?'sem registro':format(key,previous.value);
    prior='Antes '+before+' · '+covered(previous.records,calendar.previous.days,'noites');
  }
  if(weight&&available&&delta==null)prior='Sem comparação';
  // Compare exactly what the user can read. Keep raw precision on data-number.
  const precision=['protein','weight','sleep'].includes(key)?1:0;
  const displayNumber=n=>Number(n.toLocaleString('en-US',{useGrouping:false,maximumFractionDigits:precision}));
  const difference=delta==null?'':format(key,displayNumber(value)-displayNumber(previous.value),true);
  const change=`<div class="trendChange"><span data-trend-delta data-number="${delta??''}" aria-label="Variação ${difference}">${difference}</span><span>${prior}</span></div>`;
  const plot=outside?'<span class="trendStale">Fora do período</span>':
    sparkline(key,values,calendar);
  const reading=`<div class="trendReading">
      <div class="trendName"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>
        <h2 id="trend-${key}">${label}</h2>${type?`<span>${type}${training?' ›':''}</span>`:''}
      </div>
      <strong data-trend-value data-number="${value??''}">${value==null?(available?'Sem registro':'Indisponível'):format(key,value)}</strong>
      ${sleep?'':change}
    </div>
    <div class="trendPlot">${plot}${outside?'':`<span>${available?coverage:'Sem leitura'}</span>`}</div>
    ${sleep?change:''}`;
  const content=training&&available?`<details data-disclosure="trend-sessions"><summary>${reading}</summary>${sessionBreakdown(current,previous,calendar)}</details>`:reading;
  return `<article data-trend-card="${key}" class="trendCard" aria-labelledby="trend-${key}"
    ${sleep&&available&&(records!==previous.records||days!==calendar.previous.days)?'data-different-coverage':''} ${outside?'data-outside-window':''}>${content}</article>`;
}

export function renderTrends(){
  const model=trendsModel(state.data,state.domainStatus,state.ui.trendPeriod);
  const {days,current,previous,cards,period,label}=model,step=chartStep(days);
  return `<section class="ltsTrends" aria-labelledby="trendsTitle">
    <div class="trendTop">
      <h1 id="trendsTitle" tabindex="-1">Tendências</h1>
      <span class="trendDayCount">${days} dias encerrados</span>
    </div>
    <div class="trendOptions" role="group" aria-label="Período das tendências">
      ${trendPeriods.map(t=>`<button id="trendPeriod${t.key}" type="button" data-trend-period="${t.key}" aria-pressed="${period===t.key}">${t.label}</button>`).join('')}
    </div>
    <div class="trendDates" role="status" aria-live="polite" aria-atomic="true" data-start="${current.start}" data-end="${current.end}" data-previous-start="${previous.start}" data-previous-end="${previous.end}">
      <b>${label} · ${range(current)}</b>
      <span>Antes · ${range(previous)} · ${previous.days} dias</span>
    </div>
    <div class="trendCards">${cards.map(item=>card(item,model)).join('')}</div>
    <div class="trendRule">
      Variação entre os valores exibidos. Sono por noite registrada. Peso mais recente.
      Calorias e proteína só têm média com todos os dias registrados.
      ${step===1?'Gráficos diários.':'Gráficos em grupos de até '+step+' dias.'}
    </div>
  </section>`;
}
