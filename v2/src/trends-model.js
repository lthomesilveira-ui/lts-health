import {dailyPoints,diaryStore,localDay,shift,uniqueSessions} from './week-model.js';

// One closed calendar shared by every series, independent of the filters used
// in the archive and on Hoje. Both windows have exactly N São Paulo dates.
export function trendCalendar(period,today=localDay()){
  const days=Number(period)===28?28:7;
  const window=offset=>{
    const dates=Array.from({length:days},(_,i)=>shift(today,i-offset));
    return {dates,start:dates[0],end:dates.at(-1)};
  };
  return {days,current:window(days),previous:window(2*days)};
}

function weights(rows){
  const points=new Map();
  for(const row of rows||[]){
    const date=row.measured_at?.slice(0,10),weight=Number(row.weight_kg);
    if(!date||!Number.isFinite(weight)||weight<=0||row.record_status==='quarantined')continue;
    // A conflicting measurement on the same date has no reliable ordering.
    points.set(date,points.has(date)&&points.get(date)!==weight?null:weight);
  }
  return points;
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
  const mode=key==='weight'?'last':key==='training'?'total':count===days?'mean':'partial';
  // A partial sum is explicitly labelled. It cannot be compared to a full
  // total or silently turned into a mean over fewer calendar days.
  const sum=valid.reduce((s,v)=>s+v,0);
  const value=!count?null:mode==='last'?valid.at(-1):mode==='mean'?sum/days:sum;
  const lastDate=key==='weight'&&count?window.dates[values.lastIndexOf(value)]:null;
  return {values,records,mode,value,lastDate};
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
  add('weight',['body'],()=>{
    const map=weights(data.body);
    return date=>map.get(date)??null;
  });
  add('training',['workouts'],()=>{
    // Zero *recorded sessions* is defined only after the log was read.
    const map=sessions(data.workouts);
    return date=>map.get(date)??0;
  });
  daily('sleep');
  return {...calendar,cards};
}
