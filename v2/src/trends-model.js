import {dailyPoints,diaryStore,localDay,shift,uniqueSessions} from './week-model.js';
import {documentedSeries} from './body-series.js';

export const trendPeriods=Object.freeze([
  {key:'7',label:'7 dias',days:7},
  {key:'28',label:'28 dias',days:28},
  {key:'1m',label:'1 mês',months:1},
  {key:'3m',label:'3 meses',months:3},
  {key:'6m',label:'6 meses',months:6},
  {key:'1y',label:'1 ano',months:12}
]);

// The right bound is exclusive. Compute both starts from the same local
// anchor so clamping February cannot shift the preceding month to the 28th.
function monthsBefore(day,n){
  const [y,m,d]=day.split('-').map(Number);
  const last=new Date(Date.UTC(y,m-n,0)).getUTCDate();
  return new Date(Date.UTC(y,m-n-1,Math.min(d,last))).toISOString().slice(0,10);
}
export function trendCalendar(period,today=localDay()){
  const option=trendPeriods.find(t=>t.key===String(period))||trendPeriods[0];
  const back=n=>option.months?monthsBefore(today,n*option.months):shift(today,-n*option.days);
  const window=(start,until)=>{
    const days=Math.round((Date.parse(until)-Date.parse(start))/86400000);
    return {start,end:shift(until,-1),days,dates:Array.from({length:days},(_,i)=>shift(start,i))};
  };
  const current=window(back(1),today),previous=window(back(2),current.start);
  return {period:option.key,label:option.label,days:current.days,current,previous};
}

function weights(rows,today){
  const points=new Map();
  for(const row of rows||[]){
    const date=String(row.measured_at||'').slice(0,10),weight=Number(row.weight_kg);
    if(!/^\d{4}-\d\d-\d\d$/.test(date)||date>today||!Number.isFinite(Date.parse(date))||shift(date,0)!==date)continue;
    if(!['number','string'].includes(typeof row.weight_kg)||!Number.isFinite(weight)||weight<=0||
       ['quarantined','deleted','cancelled','canceled'].includes(row.record_status))continue;
    const prior=points.get(date);
    // Conflicting weights on the same date cannot be ordered reliably. Two
    // sources with an identical value can display it, but not establish a pair.
    if(points.has(date)&&prior?.weight!==weight)points.set(date,null);
    else if(prior&&!documentedSeries([prior.row,row]))points.set(date,{weight,row:{}});
    else points.set(date,{weight,row});
  }
  return points;
}

function weightCard(rows,calendar,today,available){
  const map=weights(available?rows:[],today);
  const inWindow=window=>{
    const values=window.dates.map(date=>map.get(date)?.weight??null);
    const lastDate=window.dates.findLast(date=>map.get(date))??null;
    return {mode:'last',values,records:values.filter(Number.isFinite).length,lastDate,value:map.get(lastDate)?.weight??null};
  };
  const current=inWindow(calendar.current),previous=inWindow(calendar.previous);
  // The headline is the latest known measurement. Never copy it onto the
  // chart or into an empty comparison window, even when it was measured today.
  const latest=[...map.keys()].filter(day=>map.get(day)).sort().at(-1);
  if(latest){
    current.outside=latest<calendar.current.start||latest>calendar.current.end;
    current.lastDate=latest;
    current.value=map.get(latest).weight;
    current.age=Math.round((Date.parse(today)-Date.parse(latest))/86400000);
  }
  const comparable=latest&&!current.outside&&previous.lastDate&&
    documentedSeries([map.get(latest).row,map.get(previous.lastDate).row]);
  return {key:'weight',current,previous,available,delta:comparable?current.value-previous.value:null};
}

function sessions(rows){
  const points=new Map();
  for(const {workout_date:date} of uniqueSessions(rows))points.set(date,(points.get(date)||0)+1);
  return points;
}

function summarize(key,window,read,available){
  const values=window.dates.map(date=>available?read(date):null);
  const valid=values.filter(Number.isFinite);
  const count=valid.length,days=values.length;
  const records=key==='training'?valid.filter(n=>n>0).length:count;
  const mode=key==='training'?'total':key==='sleep'?'nightly':count===days?'mean':'partial';
  const sum=valid.reduce((s,v)=>s+v,0);
  // Each sleep window has its own observed-night denominator. Nutrition
  // keeps its complete-day policy. Never turn an empty window into zero.
  const value=!count?null:mode==='nightly'?sum/count:mode==='mean'?sum/days:sum;
  return {values,records,mode,value};
}

export function trendsModel(data,status,period,today=localDay()){
  const calendar=trendCalendar(period,today);
  const store=diaryStore(data,status);
  const cards=[];
  function add(key,domains,build){
    const available=domains.every(k=>status[k]==='ready');
    const read=available?build():null;
    const current=summarize(key,calendar.current,read,available);
    const previous=summarize(key,calendar.previous,read,available);
    const comparable=current.value!=null&&previous.value!=null&&
      current.mode!=='partial'&&previous.mode!=='partial';
    const delta=comparable?current.value-previous.value:null;
    cards.push({key,available,current,previous,delta});
  }
  function daily(key){
    const domains=key==='sleep'?['sourceMetrics']:['sourceMetrics','nutrition','mealEntries','meals'];
    add(key,domains,()=>{
      const points=dailyPoints(key,store,today);
      return date=>{
        const p=points.get(date);
        return !p||p.ambiguous||p.partial||p.incomplete||!Number.isFinite(p.value)?null:p.value;
      };
    });
  }
  daily('energy');
  daily('protein');
  cards.push(weightCard(data.body,calendar,today,status.body==='ready'));
  add('training',['workouts'],()=>{
    const map=sessions(data.workouts);
    return date=>map.get(date)??0;
  });
  daily('sleep');
  return {...calendar,cards};
}
