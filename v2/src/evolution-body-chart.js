import {esc,fmtDate,fmtNum,num,norm} from './core.js';
import {validDay,rowKey} from './history-tools.js';
import {bodySourceLabel,localHealthDay} from './health-context.js';
const colors=['#00796b','#40555a','#61988f','#64787c','#195e55','#839798'];
const monthStart=(end,months)=>{const [y,m,d]=end.split('-').map(Number),first=new Date(Date.UTC(y,m-1-months,1));const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();first.setUTCDate(Math.min(d,last));return first.toISOString().slice(0,10);};
function originLabel(row){
 const source=String(row.source_name||row.source||'').trim(),device=bodySourceLabel(row);
 const clean=value=>norm(value).replace(/\s+(?:report|laudo|relatorio)$/,'').replace(/\s+/g,'');
 if(/inbody/i.test(source)&&/inbody/i.test(device))return device;
 return source&&device&&clean(source)!==clean(device)?`${source} · ${device}`:device||source||'Origem não informada';
}
export function evolutionBodyModel(rows,key,{period='12m',selected=null,today=localHealthDay()}={}){
 period=['6m','12m','all'].includes(period)?period:'12m';
 const keyed=rows.map((row,i)=>({row,key:rowKey(row,i),i}));
 const all=keyed.filter(({row})=>validDay(row.measured_at)&&validDay(row.measured_at)<=today&&num(row[key])!=null).map(({row,key:id,i})=>({id:String(i),recordKey:id,linkable:keyed.filter(r=>r.key===id).length===1,date:validDay(row.measured_at),value:num(row[key]),origin:JSON.stringify([String(row.source_name||row.source||'').trim(),String(row.device_name||'').trim()]),label:originLabel(row)})).sort((a,b)=>a.date.localeCompare(b.date)||Number(a.id)-Number(b.id));
 const seen=new Map();all.forEach(p=>{const stable=encodeURIComponent(JSON.stringify([p.recordKey,p.date,p.value,p.origin]));const ordinal=seen.get(stable)||0;seen.set(stable,ordinal+1);p.id=stable+'~'+ordinal;});
 const start=period==='all'?(all[0]?.date||today):monthStart(today,period==='6m'?6:12);
 const points=all.filter(p=>p.date>=start),origins=[...new Set(points.map(p=>p.origin))].map((origin,i)=>({key:origin,label:points.find(p=>p.origin===origin).label,color:colors[i%colors.length]}));
 points.forEach(p=>p.color=origins.find(o=>o.key===p.origin).color);
 const chosen=points.find(p=>p.id===String(selected))||points.at(-1)||null;
 return {period,start,end:today,allCount:all.length,points,origins,selected:chosen,latest:all.at(-1)||null};
}
// A zoomed, labelled scale. Allow space above and below the observations,
// include the entire user band and keep a minimum span for tiny fluctuations.
export function bodyAxis(points,band){
 const values=points.map(p=>p.value).concat(band||[]);
 const lo=Math.min(...values),hi=Math.max(...values);
 const range=Math.max(hi-lo,1);
 const pad=Math.max(range*.12,(1-(hi-lo))/2);
 const step=[.2,.5,1,2,5,10,20,50,100].find(x=>x>=range/8)||200;
 const min=+(Math.floor(Math.max(0,lo-pad)/step)*step).toFixed(1);
 const max=+(Math.ceil((hi+pad)/step)*step).toFixed(1);
 return {min,max};
}
// Fit the latest uninterrupted series, without crossing an equipment
// change or repeated measurement date. The line ends at the last observation.
export function recentFit(points){
 const last=points.at(-1);
 if(!last)return null;
 const [source,device]=JSON.parse(last.origin).map(norm);
 if(!source||!device||[source,device].some(s=>/unknown|nao inform|not reported|sem inform|^n\/?a$/.test(s)))return null;
 let series=[];
 for(let i=points.length-1;i>=0;i--){
   const p=points[i];
   if(last.origin!==p.origin||p.date===points[i-1]?.date||p.date===points[i+1]?.date)break;
   series.push(p);
 }
 if(series.length<3)return null;
 const days=series.map(p=>(Date.parse(p.date)-Date.parse(last.date))/86400000);
 const avg=arr=>arr.reduce((a,b)=>a+b,0)/arr.length;
 const tx=avg(days),vy=avg(series.map(p=>p.value));
 const slope=avg(series.map((p,i)=>(days[i]-tx)*(p.value-vy)))/avg(days.map(d=>(d-tx)**2));
 return {from:series.at(-1).date,to:last.date,start:vy+slope*(days.at(-1)-tx),end:vy-slope*tx,count:series.length};
}
export function renderEvolutionBodyChart(m,{label,unit,band=null}){
 if(!m.points.length)return `<div class="ltsEvolutionEmpty"><b>Sem medições nesta janela</b><p>${m.allCount?`Há ${m.allCount} medições no histórico. Última em ${fmtDate(m.latest.date)}.`:'Nenhuma medição disponível para esta métrica.'}</p>${m.allCount?'<button data-evolution-period="all">Ver todo o histórico</button>':'<button data-entry="body">Registrar medição</button>'}</div>`;
 const w=640,h=320,left=86,right=18,top=18,bottom=50,time=d=>Date.parse(d+'T12:00:00Z');
 const fit=recentFit(m.points);
 const {min,max}=bodyAxis(fit?[...m.points,{value:fit.start},{value:fit.end}]:m.points,band);
 const span=time(m.end)-time(m.start)||1,x=d=>left+(time(d)-time(m.start))/span*(w-left-right),y=v=>top+(max-v)/(max-min)*(h-top-bottom);
 const goal=band?`<rect data-body-target x="${left}" y="${y(band[1])-1}" width="${w-left-right}" height="${Math.max(3,y(band[0])-y(band[1])+2)}" fill="#72c5ae" opacity=".48"/><line x1="${left}" x2="${w-right}" y1="${y(band[0])}" y2="${y(band[0])}" stroke="#00796b" stroke-width="2" stroke-dasharray="8 6"/>`:'';
 const ticks=[...new Set(Array.from({length:5},(_,i)=>new Date(time(m.start)+span*i/4).toISOString().slice(0,10)))];
 const trend=fit?`<line data-body-trend x1="${x(fit.from)}" y1="${y(fit.start)}" x2="${x(fit.to)}" y2="${y(fit.end)}" stroke="#145a55" stroke-width="4" stroke-linecap="round" pointer-events="none"/>`:'';
 const cue=fit?'Linha de tendência · '+fit.count+' medições no mesmo aparelho':'A linha aparece com três medições seguidas no mesmo aparelho.';
 const point=m.selected,sameDay=m.points.filter(p=>p.date===point.date);
 const pointPosition=sameDay.findIndex(p=>p.id===point.id)+1;
 // The full source is also visible in the reading above the chart. Native
 // pickers on small screens need a short label and a way to tell ties apart.
 const dates=new Map();
 for(const p of m.points)dates.set(p.date,(dates.get(p.date)||0)+1);
 const seenByDate=new Map();
 const options=m.points.map(p=>{
   const count=dates.get(p.date);
   const index=(seenByDate.get(p.date)||0)+1;
   seenByDate.set(p.date,index);
   const order=count>1?' · nº '+index:'';
   const caption=fmtDate(p.date)+' · '+fmtNum(p.value,1)+' '+unit+order;
   const full=esc(caption+' · '+p.label);
   return `<option value="${p.id}" title="${full}" aria-label="${full}" ${p.id===point.id?'selected':''}>${esc(fmtDate(p.date)+order)}</option>`;
 }).reverse().join('');
 return `<div class="ltsEvolutionReading" aria-live="polite"><div><span>${esc(label)}${point.id===m.points.at(-1).id?'':' · seleção'}</span><strong>${fmtNum(point.value,1)} <small>${esc(unit)}</small></strong></div><div><b>${fmtDate(point.date)}</b>${sameDay.length>1?`<span>${sameDay.length} registros nesta data · selecionado ${pointPosition}</span>`:''}</div></div><div class="ltsEvolutionChart" data-min="${min}" data-max="${max}"><svg viewBox="0 0 ${w} ${h}" role="group" aria-label="${esc(label)}: ${m.points.length} medições, sem interpolação entre origens">${goal}${[max,(max+min)/2,min].filter((v,i,a)=>a.findIndex(n=>fmtNum(n,1)===fmtNum(v,1))===i).map(v=>`<line class="ltsEvolutionGrid" x1="${left}" x2="${w-right}" y1="${y(v)}" y2="${y(v)}"/><text x="${left-9}" y="${y(v)+7}" text-anchor="end">${fmtNum(v,1)}</text>`).join('')}${ticks.map((d,i)=>`<text class="ltsEvolutionTick" x="${x(d)}" y="${h-14}" text-anchor="${i===0?'start':i===ticks.length-1?'end':'middle'}">${span<90*86400000?d.slice(8,10)+'/'+d.slice(5,7):d.slice(5,7)+'/'+d.slice(2,4)}</text>`).join('')}${trend}${m.points.map(p=>`<a href="#" id="evolution-point-${p.id}" data-evolution-point="${p.id}" aria-label="${esc(`${fmtDate(p.date)}, ${fmtNum(p.value,1)} ${unit}, ${p.label}`)}"><circle class="ltsEvolutionHit" cx="${x(p.date)}" cy="${y(p.value)}" r="10"/><circle class="ltsEvolutionMark ${p.id===point.id?'selected':''}" cx="${x(p.date)}" cy="${y(p.value)}" r="${p.id===point.id?10:5.5}" fill="${p.color}"><title>${esc(`${fmtDate(p.date)} · ${fmtNum(p.value,1)} ${unit} · ${p.label}`)}</title></circle></a>`).join('')}</svg></div><div class="pgChartCaption">${fit?'<small>Linha de tendência</small>':''}${band?`<p class="pgChartKey">Meta · ${band.map(v=>fmtNum(v,0,1)).filter((v,i,a)=>a.indexOf(v)===i).join(' a ')} ${esc(unit)}</p>`:'<button type="button" data-edit-phase>Definir faixa da meta ›</button>'}</div><div data-reading-note><b>Origem da medição</b><p>${esc(point.label)}</p><div class="ltsEvolutionLegend" aria-label="Origens dos pontos" ${m.origins.length===1?'hidden':''}>${m.origins.map(o=>`<span><i style="background:${o.color}"></i>${esc(o.label)}</span>`).join('')}</div></div><div class="ltsEvolutionPointControl"><label for="evolution-point"><select aria-label="Consultar medição" id="evolution-point" data-evolution-point-select>${options}</select></label>${point.linkable?`<button data-evolution-body="${esc(point.recordKey)}">Ver registro</button>`:`<button data-evolution-body="${esc(point.recordKey)}" disabled title="Identidade documental ambígua">Registro com identificação ambígua</button>`}</div><div data-reading-note><b>Gráfico das medições</b><p class="ltsEvolutionChartNote">${m.points.length===m.allCount?(m.allCount===1?'1 medição':m.allCount+' medições'):m.points.length+' de '+m.allCount+' medições'} · ${fmtDate(m.start)} a ${fmtDate(m.end)}</p><p>${esc(cue)}</p><p>Origens e aparelhos podem diferir. A escala acompanha as medidas e a meta escolhida. A linha resume as últimas medidas em dias diferentes, com a mesma origem e aparelho. Variações pequenas podem refletir água ou horário. Repita pela manhã, em jejum e antes de treinar. Datas repetidas permanecem disponíveis no seletor.</p></div>`;
}
