import {esc,fmtDate,fmtNum,num,norm} from './core.js';
import {validDay,rowKey} from './history-tools.js';
import {bodySourceLabel,localHealthDay} from './health-context.js';
const colors=['#00796b','#40555a','#61988f','#64787c','#195e55','#839798'];
const monthStart=(end,months)=>{const [y,m,d]=end.split('-').map(Number),first=new Date(Date.UTC(y,m-1-months,1));const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();first.setUTCDate(Math.min(d,last));return first.toISOString().slice(0,10);};
function originLabel(row){
 const source=String(row.source_name||row.source||'').trim(),device=bodySourceLabel(row);
 const clean=value=>norm(value).replace(/\s+(?:report|laudo|relatorio)$/,'').replace(/\s+/g,'');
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
export function renderEvolutionBodyChart(m,{label,unit,band=null}){
 if(!m.points.length)return `<div class="ltsEvolutionEmpty"><b>Sem medições nesta janela</b><p>${m.allCount?`Há ${m.allCount} medições no histórico. Última em ${fmtDate(m.latest.date)}.`:'Nenhuma medição disponível para esta métrica.'}</p>${m.allCount?'<button data-evolution-period="all">Ver todo o histórico</button>':'<button data-entry="body">Registrar medição</button>'}</div>`;
 const w=640,h=302,left=72,right=18,top=12,bottom=50,time=d=>Date.parse(d+'T12:00:00Z');
 const min=0,max=Math.max(5,5*Math.ceil(Math.max(...m.points.map(p=>p.value),band?.[1]||0)*1.06/5));
 const span=time(m.end)-time(m.start)||1,x=d=>left+(time(d)-time(m.start))/span*(w-left-right),y=v=>top+(max-v)/(max-min)*(h-top-bottom);
 const goal=band?`<rect x="${left}" y="${y(band[1])-1}" width="${w-left-right}" height="${Math.max(3,y(band[0])-y(band[1])+2)}" fill="#72c5ae" opacity=".48"/><line x1="${left}" x2="${w-right}" y1="${y(band[0])}" y2="${y(band[0])}" stroke="#00796b" stroke-width="2" stroke-dasharray="8 6"/>`:'';
 const ticks=[...new Set(Array.from({length:5},(_,i)=>new Date(time(m.start)+span*i/4).toISOString().slice(0,10)))];
 // Join consecutive observations only when the instrument is known and
 // both dates are unique. A source change interrupts the line.
 const frequencies=new Map();
 for(const p of m.points)frequencies.set(p.date,(frequencies.get(p.date)||0)+1);
 const trend=m.points.map((p,i)=>{
   const a=m.points[i-1],device=norm(JSON.parse(p.origin)[1]);
   if(!a||a.origin!==p.origin||!device||/unknown|nao inform|not reported/.test(device)||
      frequencies.get(a.date)!==1||frequencies.get(p.date)!==1)return '';
   return `<line x1="${x(a.date)}" y1="${y(a.value)}" x2="${x(p.date)}" y2="${y(p.value)}" stroke="${p.color}" stroke-width="2.5" opacity=".72" pointer-events="none"/>`;
 }).join('');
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
   return `<option value="${p.id}" title="${full}" aria-label="${full}" ${p.id===point.id?'selected':''}>${esc(caption)}</option>`;
 }).reverse().join('');
 return `<div class="ltsEvolutionReading" aria-live="polite"><div><span>${esc(label)}${point.id===m.points.at(-1).id?'':' · seleção'}</span><strong>${fmtNum(point.value,1)} <small>${esc(unit)}</small></strong></div><div><b>${fmtDate(point.date)}</b>${sameDay.length>1?`<span>${sameDay.length} registros nesta data · selecionado ${pointPosition}</span>`:''}<span>${esc(point.label)}</span></div></div><div class="ltsEvolutionChart"><svg viewBox="0 0 ${w} ${h}" role="group" aria-label="${esc(label)}: ${m.points.length} medições, sem interpolação entre origens">${goal}${[max,max/2,min].filter((v,i,a)=>a.findIndex(n=>fmtNum(n,1)===fmtNum(v,1))===i).map(v=>`<line class="ltsEvolutionGrid" x1="${left}" x2="${w-right}" y1="${y(v)}" y2="${y(v)}"/><text x="${left-9}" y="${y(v)+7}" text-anchor="end">${fmtNum(v,1)}</text>`).join('')}${ticks.map((d,i)=>`<text class="ltsEvolutionTick" x="${x(d)}" y="${h-14}" text-anchor="${i===0?'start':i===ticks.length-1?'end':'middle'}">${span<90*86400000?d.slice(8,10)+'/'+d.slice(5,7):d.slice(5,7)+'/'+d.slice(2,4)}</text>`).join('')}${trend}${m.points.map(p=>`<a href="#" id="evolution-point-${p.id}" data-evolution-point="${p.id}" aria-label="${esc(`${fmtDate(p.date)}, ${fmtNum(p.value,1)} ${unit}, ${p.label}`)}"><circle class="ltsEvolutionHit" cx="${x(p.date)}" cy="${y(p.value)}" r="10"/><circle class="ltsEvolutionMark ${p.id===point.id?'selected':''}" cx="${x(p.date)}" cy="${y(p.value)}" r="${p.id===point.id?10:5.5}" fill="${p.color}"><title>${esc(`${fmtDate(p.date)} · ${fmtNum(p.value,1)} ${unit} · ${p.label}`)}</title></circle></a>`).join('')}</svg></div>${band?`<p class="pgChartKey">Meta · ${band.map(v=>fmtNum(v,0,1)).filter((v,i,a)=>a.indexOf(v)===i).join(' a ')} ${esc(unit)}</p>`:''}<div class="ltsEvolutionLegend" aria-label="Origens dos pontos" ${m.origins.length===1?'hidden':''}>${m.origins.map(o=>`<span><i style="background:${o.color}"></i>${esc(o.label)}</span>`).join('')}</div><div class="ltsEvolutionPointControl"><label for="evolution-point"><select aria-label="Consultar medição" id="evolution-point" data-evolution-point-select>${options}</select></label>${point.linkable?`<button data-evolution-body="${esc(point.recordKey)}">Ver registro</button>`:`<button data-evolution-body="${esc(point.recordKey)}" disabled title="Identidade documental ambígua">Registro com identificação ambígua</button>`}</div><p class="ltsEvolutionChartNote">${m.points.length===m.allCount?(m.allCount===1?'1 medição':m.allCount+' medições'):m.points.length+' de '+m.allCount+' medições'} · ${fmtDate(m.start)} a ${fmtDate(m.end)}</p><details class="ltsEvolutionLimits"><summary>Sobre as medições</summary><p>Origens e aparelhos podem diferir. A linha une datas únicas da mesma origem e aparelho. Ela mostra as leituras, sem atribuir a variação a treino ou alimentação. Datas repetidas permanecem disponíveis no seletor.</p></details>`;
}
