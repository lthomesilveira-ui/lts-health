import {esc,fmtDate,fmtNum,countLabel} from './core.js';
import {shift} from './week-model.js';
import {trainingSessionSummary} from './training-session-summary.js';
import {coachBalance,getDisplayGroup} from './coach-balance.js';
import {coachProgress} from './coach-progression.js';
import {nextWorkout} from './coach-next.js';
import {coachVolume} from './coach-volume.js';

const date=d=>fmtDate(d).slice(0,5);
const dates=(a,b)=>date(a)+'–'+date(b);
const age=n=>n===0?'hoje':n===1?'ontem':'há '+n+' dias';
const fmt=n=>fmtNum(n,0,1);
const signed=n=>(n>0?'+':n<0?'−':'')+fmt(Math.abs(n));
const arrow='<i class="tcChevron" aria-hidden="true"></i>';
const heading=(title,period)=>`<span class="tcHeading"><b>${title}</b><small>${period}</small>${arrow}</span>`;
const labels={up:'Subiu',same:'Manteve',down:'Caiu',mixed:'Misto',reference:'Referência'};

// Preserve the session reader's global conflict checks without scanning every
// historical set for every session. Conflicting rows follow all their parents.
function indexRows(list,parents){
  const byParent=new Map(),byId=new Map();
  for(const row of list||[]){
    if(!row)continue;
    const id=row.source_record_id||row;
    if(!byId.has(id))byId.set(id,{rows:[],keys:new Set()});
    const group=byId.get(id);
    group.rows.push(row);
    for(const key of parents(row))if(key)group.keys.add(key);
  }
  for(const {rows,keys} of byId.values())for(const key of keys){
    if(!byParent.has(key))byParent.set(key,[]);
    byParent.get(key).push(...rows);
  }
  return byParent;
}
export function coachSessions(rows,data,status){
  const parent='workout_source_record_id',linked=new Map();
  const exercises=indexRows(data.exercises,r=>{
    if(r.source_record_id){
      if(!linked.has(r.source_record_id))linked.set(r.source_record_id,new Set());
      linked.get(r.source_record_id).add(r[parent]);
    }
    return [r[parent]];
  });
  const sets=indexRows(data.sets,r=>[r[parent],...(linked.get(r.exercise_source_record_id)||[])]);
  const seen=new Set(),sessions=[];
  for(const w of rows){
    const id=w.source_record_id;
    if(!id||seen.has(id))continue;
    seen.add(id);
    const summary=trainingSessionSummary(w,{workouts:data.workouts,
      exercises:Array.isArray(data.exercises)?exercises.get(id)||[]:null,
      sets:Array.isArray(data.sets)?sets.get(id)||[]:null},status);
    if(summary.sessionAvailable)sessions.push({w,summary});
  }
  return sessions;
}

function observation(p){
  return p?`<span>${fmtDate(p.date)} · ${esc(p.text)}</span>`:'';
}
function movement(row){
  const pair=[row.previous,row.current].filter(Boolean);
  const source=[...new Set(pair.map(p=>[p.machine,p.location].filter(Boolean).join(' · ')).filter(Boolean))];
  const label=labels[row.direction]+(row.direction==='reference'||row.direction==='same'?'':' · '+esc(row.label));
  return `<div class="tcDetail">
    <b>${esc(row.name)}</b><strong${row.direction==='reference'?' class="tcNeutral"':''}>${label}</strong>
    ${pair.map(observation).join('')||'<span>Sem série identificada</span>'}
    ${source.length?`<small>${esc(source.join(' → '))}</small>`:''}
    ${row.reason?`<small>${esc(row.reason)}</small>`:''}
  </div>`;
}
function progressCard(p,start,end,available){
  const rows=p.total?p.rows:p.fallback;
  const title=p.compared>1&&p.up>Math.max(p.same,p.down,p.mixed)?'Mais avanços':
    p.compared>1&&p.down>Math.max(p.same,p.up,p.mixed)?'Mais quedas':'Progressão';
  const score=p.compared?`<span class="tcNumbers">${[['up','Subiu','Subiram','↗'],['same','Manteve','Mantiveram','→'],['down','Caiu','Caíram','↘']].map(([k,one,many,icon])=>
    `<span><b>${p[k]}<i aria-hidden="true">${icon}</i></b><small>${p[k]===1?one:many}</small></span>`).join('')}</span>`:'';
  const history=`${p.withHistory} com histórico · ${p.withoutHistory} sem histórico`;
  const fallback=rows.filter(r=>r.direction==='reference'&&(r.current||r.previous))
    .sort((a,b)=>Number(!!b.previous)-Number(!!a.previous)||b.date.localeCompare(a.date)).slice(0,2);
  const signals=p.signals.map(({name,current:c,previous:o})=>
    `<span class="tcSignal"><b>${esc(name)}</b><span>${fmt(c.weight)} kg · <strong>${fmt(o.reps)} → ${fmt(c.reps)}</strong></span><small>${date(o.date)} → ${date(c.date)}</small></span>`).join('');
  const readings=signals||fallback.map(r=>{
    const ref=r.current||r.previous;
    return `<span class="tcHighlight"><span>${esc(r.name)} <small>${fmtDate(ref.date)}</small></span><strong>${esc(ref.text)}</strong></span>`;
  }).join('');
  const highlights=p.top.length?p.top.map(r=>`<span class="tcHighlight"><span>${esc(r.name)}</span><strong>${esc(r.label)}</strong></span>`).join(''):readings;
  const priority=new Set([...p.signals,...p.top].map(r=>r.name));
  const named=[...priority];
  const ordered=rows.slice().sort((a,b)=>Number(priority.has(b.name))-Number(priority.has(a.name))||
    named.indexOf(a.name)-named.indexOf(b.name)||
    Number(!!b.previous)-Number(!!a.previous));
  const total=`${p.compared} de ${p.total} ${p.total===1?'comparável':'comparáveis'}`;
  return `<details class="tcCard tcProgress" data-disclosure="coach-progress">
    <summary data-coach-verdict>
      ${heading(title,'4 semanas · '+dates(start,end))}
      ${!available?'<span class="tcNotice">A ficha não carregou por completo.</span>':!p.total?'<span class="tcNotice">Sem exercícios nas quatro semanas encerradas.</span>':score||
        `<span class="tcNoBase"><b aria-label="${total}">0<span>/${p.total}</span><small>comparáveis</small></b>
          <span>Sem base para concluir<small>${history}</small></span></span>`}
      ${highlights?`<span class="tcHighlights${p.top.length?'':' tcRefs'}">${!p.top.length?'<small>Somente referência'+(signals?' · reps na mesma carga':'')+'</small>':''}${signals&&!p.top.length?`<span class="tcSignalGrid">${highlights}</span>`:highlights}</span>`:''}
      ${p.total&&available?(p.compared?`<span class="tcCaption">${total}${p.mixed?' · '+countLabel(p.mixed,'misto'):''}${p.references?' · '+countLabel(p.references,'referência'):''}</span>`:
         '<span class="tcCaption">Complete as fichas com ordem, máquina e amplitude.</span>'):''}
    </summary>
    <div class="tcMore">
      <p>${fmtDate(start)} a ${fmtDate(end)} · ${p.total&&available?total+' · '+history:'Sem veredito'}.</p>
      ${p.compared?'<p>Última série de trabalho completa contra a primeira comparável. Avanços ordenados pela variação percentual de carga ou, com carga igual, de repetições.</p>':''}
      ${p.mixed?'<p>Misto indica que a carga e as repetições mudaram em sentidos opostos.</p>':''}
      ${p.references||p.fallback.length?'<p>O histórico inclui datas anteriores à janela. Os sinais pontuais mostram registros e ficam fora do veredito.</p>':''}
      ${ordered.map(movement).join('')}
    </div>
  </details>`;
}
const zoneText={below:'Abaixo',above:'Acima',within:'Na faixa',partial:'Parcial',missing:'Sem registro',unrated:'Sem faixa'};
// Within an incomplete week a shaded extension shows the upper bound if
// every untyped primary set were a working set. Never supply a zero for a gap.
const ceiling=g=>(g.sets||0)+(g.possible||0);
const setText=g=>g.zone==='missing'?(g.weekRecorded||g.partial?'—':'0 reg.'):g.possible?(g.sets?g.sets+'–':'até ')+ceiling(g):String(g.sets);
function band(g){
  const {sets,min,max,zone}=g;

  const cap=Math.max(ceiling(g),(max||ceiling(g))*1.2,1);
  const pct=v=>(100*v/cap).toFixed(2)+'%';
  const zoneBand=min==null?'':`<i style="left:${pct(min)};width:${pct(max-min)}"></i>`;
  const label=zoneText[zone];
  const sign=({below:'↓',above:'↑',within:'✓',partial:'*'})[zone]||'';
  return `<span class="tcGroup" data-zone="${zone}">
    <span>${esc(g.name)}${g.inferred?'*':''}</span><b>${setText(g)}</b>
    <span class="tcTrack" aria-hidden="true">${zoneBand}${g.possible?'<em style="width:'+pct(ceiling(g))+'"></em>':''}${sets?'<span style="width:'+pct(sets)+'"></span>':''}</span>
    <small>${min==null?'Sem faixa':min+'–'+max} <i aria-hidden="true">${sign}</i><span class="tcSR">${label}</span></small>
  </span>`;
}
function balanceCard(b,weekText,today){
  const counted=b.groups.filter(g=>g.inWindow!==false).map(g=>{
    if(g.zone!=='partial'||!g.min||b.unassignedSets||b.incomplete)return g;
    const zone=ceiling(g)<g.min?'below':g.sets>g.max?'above':g.sets>=g.min&&ceiling(g)<=g.max?'within':'partial';
    return {...g,zone};
  });
  const rank=g=>g.zone==='missing'?10:g.lastInferred&&g.sets==null&&g.possible?4.5:
    g.zone==='partial'?1:g.zone==='within'?2:3+Math.abs(g.zone==='above'?g.sets-g.max:ceiling(g)-g.min)/g.max;
  const ranked=counted.slice().sort((a,b)=>rank(b)-rank(a)||b.recentDays-a.recentDays||b.days-a.days);
  const total=k=>counted.filter(g=>g.zone===k).length;
  const counts=[['missing','sem registro'],['below','abaixo'],['above','acima'],['within','na faixa']]
    .filter(([k])=>total(k)).map(([k,label])=>total(k)+' '+label);
  const overview=counts.slice(0,2).join(' · ')||(!counted.length?'Sem séries na semana':'Leitura parcial');
  const plan=b.monthlyPlan,month=new Date(today+'T12:00:00Z').toLocaleDateString('pt-BR',{month:'long',timeZone:'UTC'});
  const expected=b.monthExpected;
  const pace=expected!=null&&b.monthSessions!=null?(b.monthSessions>=expected?'Na meta':'Abaixo do ritmo'):'';
  const weekPlan=b.weeklyPlan;
  const weekly=!b.weekSessions?'Sem registro':!weekPlan?countLabel(b.weekSessions,'sessão','sessões'):
    b.weeklyGap?'Abaixo':'Meta atingida';
  const streak=b.streak?countLabel(b.streak,'semana','semanas')+' com ≥1 treino por semana':'Sem sequência confirmada';
  const coverage=[b.inferredSets?'* Grupo estimado':'',b.unknownSets?'Listras incluem séries sem tipo':''].filter(Boolean).join(' · ');
  return `<section class="tcCard tcBalance">
    <details data-coach-groups data-disclosure="coach-groups">
      <summary>${heading('Séries por grupo',dates(b.weekStart,b.end))}
        <span class="tcCaption">${overview}${counted.length?' · faixa inicial':''}</span>
        <span class="tcBars">${ranked.slice(0,3).map(band).join('')}</span>
      </summary>
      <div class="tcMore">
        ${ranked.length>3?`<div class="tcBars">${ranked.slice(3).map(band).join('')}</div>`:''}
        ${coverage?`<p>${coverage}.</p>`:''}
        <p data-coach-week>${esc(weekText)}</p>
        ${counts.length>2?`<p>${counts.join(' · ')}.</p>`:''}
        <p>A faixa sombreada é a referência semanal inicial. Cada série entra em um grupo. Aquecimentos e prolongamentos ficam de fora.</p>
        ${total('missing')?'<p>0 reg. indica que não há séries registradas no grupo. O treino pode ter ocorrido sem registro.</p>':''}
        ${b.unknownSets?'<p>O trecho listrado inclui as séries sem tipo. A seta só aparece se todo o intervalo ficar fora da faixa.</p>':''}
        ${b.partial?`<p>Parcial · ${[b.inferredSets?countLabel(b.inferredSets,'série com grupo estimado pelo nome','séries com grupo estimado pelo nome'):'',b.unknownSets?countLabel(b.unknownSets,'série sem tipo','séries sem tipo'):'',b.unassignedSets?countLabel(b.unassignedSets,'série sem grupo','séries sem grupo'):''].filter(Boolean).join(' · ')||'Há fichas incompletas'}.</p>`:''}
        ${b.groups.length?'<h3>Último treino por grupo · 4 semanas</h3>':''}
        ${b.groups.slice().sort((a,b)=>b.days-a.days).map(g=>`<div class="tcLast"><span>${esc(g.name)}${g.lastInferred?'*':''}<small>${g.sets==null&&!g.possible?'Sem séries na semana':(g.possible?setText(g)+' séries':countLabel(g.sets,'série'))+' · '+zoneText[g.zone]}</small></span><b>${age(g.days)}<small>${fmtDate(g.last)}</small></b></div>`).join('')}
      </div>
    </details>
    <details class="tcConsistency" data-disclosure="coach-consistency">
      <summary><span><small>Sessões em ${month}</small><b>${b.monthSessions??'—'}</b>${expected!=null?`<strong> / ~${expected}</strong>`:plan?`<strong> / ${plan}</strong>`:''}
        <small class="tcPace">${pace||(!b.monthSessions?'Sem registro':plan?'planejadas':'sem meta')}</small></span>
        <span><small>7 dias encerrados</small><b>${b.weekSessions??'—'}</b>${weekPlan?`<strong> / ${weekPlan}</strong>`:''}<small class="tcPace">${weekly}</small></span>${arrow}
        <small class="tcStreak">${streak}</small>
      </summary>
      <div class="tcMore">
        ${b.weeklyGap?`<p>${dates(b.weekStart,b.end)} · ${countLabel(b.weeklyGap,'sessão abaixo','sessões abaixo')} do plano.</p>`:''}
        <p>${dates(b.monthStart,today)} · ${b.monthSessions?countLabel(b.monthSessions,'sessão registrada','sessões registradas'):'Sem sessão registrada'}. ${weekPlan?countLabel(weekPlan,'sessão','sessões')+' por semana no plano. Ritmo proporcional aos dias do mês até hoje, arredondado.':plan?countLabel(plan,'ficha planejada','fichas planejadas')+' até '+fmtDate(b.monthEnd)+'.':'Sem meta confirmada.'}</p>
        <p>${b.streak?fmtDate(b.streakStart)+' a '+fmtDate(b.end)+' · a sequência conta blocos de sete dias encerrados com pelo menos um treino, mesmo nas semanas abaixo da meta.':'Sem sequência nos sete dias encerrados.'}</p>
      </div>
    </details>
  </section>`;
}
function nextCard(next,b,alert){
  if(!next)return '<section class="tcCard tcNotice">Próximo treino · sem série recente com carga e repetições válidas para sugerir metas.</section>';
  const {focus:g,title,rows}=next;
  const recorded=g.zone==='missing'?'sem séries registradas':g.possible?setText(g)+' séries':countLabel(g.sets,'série');
  const gap=g.zone==='missing'?'sem registro':g.possible?setText(g)+' séries':countLabel(g.sets,'série');
  const justification=esc(g.name)+(g.days===1?' · ontem':' há '+g.days+' dias')+' · '+(g.zone==='missing'?'sem registro':gap)+' · faixa '+g.min+'–'+g.max;
  const allRepeat=rows.every(r=>!r.increase&&!r.limit);
  const allUnknown=rows.every(r=>!r.typed);
  return `<details class="tcCard tcNext" data-coach-next data-disclosure="coach-next">
    <summary>${heading('Próximo · '+esc(title),'Sugestão')}
      <small>${justification}</small>
      <span class="tcTargets">${rows.map(r=>`<span class="tcHighlight"><span>${esc(r.name)}</span><strong>${esc(r.target)}</strong></span>`).join('')}</span>
    </summary>
    <div class="tcMore">
      <p>${esc(g.name)} · último registro em ${fmtDate(g.last)}. Na semana, ${recorded} para uma faixa inicial de ${g.min}–${g.max}.${title!==g.name?' O treino inclui grupos relacionados abaixo da faixa.':''}</p>
      <p>${allRepeat?'Repita a carga e as repetições da série registrada no mesmo equipamento.':'Metas para uma série no mesmo equipamento. Aumento só com base comparável.'}${allUnknown?' As séries de referência não têm tipo informado.':''}${rows.length<3?' Só há base para estes movimentos no grupo.':''}</p>
      ${alert?`<p>${esc(alert)}</p>`:''}
      ${rows.map(r=>`<div class="tcDetail">
        <b>${esc(r.name)}</b><strong>Meta ${esc(r.target)}</strong>
        <span>${fmtDate(r.date)} · ${esc(r.current)}${r.typed||allUnknown?'':' · tipo não informado'}</span>
        <small>${esc([r.machine,r.location].filter(Boolean).join(' · ')||'Equipamento não identificado')}</small>${allRepeat?'':'<span>'+esc(r.reason)+'</span>'}
      </div>`).join('')}
    </div>
  </details>`;
}

function volumeCard(v,start,end){
  const weeks=v.weeks.map(w=>v.reference?{...w,kg:w.recordedKg,sets:w.recordedSets,partial:w.recordedPartial}:w);
  const peak=Math.max(...weeks.map(w=>w.kg||0));
  const n=v.normalized;
  const sub=n?'Por série '+signed(n.percent)+'%':'Sem tendência';
  return `<details class="tcCard tcVolume" data-disclosure="coach-volume">
    <summary>${heading('Volume e sono',dates(start,end))}
      ${v.reference?'<small>Volume registrado · só referência</small>':''}
      <span class="tcTrend"><b>${sub}</b><span>${v.sleepTrend?'Sono '+signed(v.sleepMinutes)+' min/noite':''}</span></span>
      ${v.interpretation?`<span class="tcReading">${esc(v.interpretation)}</span>`:''}
      ${peak?`<span class="tcChart">${weeks.map(w=>`<span><b>${w.kg==null?'Sem dado':(w.kg<100?fmt(w.kg)+' kg':fmt(w.kg/1000)+' t')+(w.partial?'*':'')}</b>
        <i>${w.kg==null?'':`<i style="height:${100*w.kg/peak}%"></i>`}</i>
        <small>${date(w.end)}</small></span>`).join('')}</span>`:''}
      <span class="tcCaption">${esc(v.comparison||v.reason)}${peak?' · fim da semana':''}</span>
      ${weeks.some(w=>w.partial&&w.kg)?'<small>* Volume parcial</small>':''}
      ${v.alert?`<span class="tcAlert">${esc(v.alert)}</span>`:v.sleepReason?`<small>${esc(v.sleepReason)}</small>`:''}
    </summary>
    <div class="tcMore">
      ${n?`<p>Por série · ${fmt(n.before.perSet)} → ${fmt(n.after.perSet)} kg. Volume total ${signed(v.percent??v.referencePercent)}% · sessões de ${n.before.sessions} para ${n.after.sessions}. A soma varia com o número de séries e exercícios.</p>`:''}
      ${weeks.map(w=>`<div class="tcLast"><span>${dates(w.start,w.end)}<small>${w.kg!=null?(v.reference?w.sets+' de '+countLabel(w.primary,'série'):countLabel(w.sets,'série'))+(w.partial?' · parcial':''):'Sem volume válido'}</small></span>
        <b>${w.kg!=null?fmt(w.kg)+' kg':'—'}<small>${w.sleep==null?'Sem sono registrado':fmt(w.sleep)+' h · '+w.nights+'/7 noites'}</small></b></div>`).join('')}
      <p>Carga em kg × repetições completas. ${v.reference?'Inclui séries sem tipo e cargas anotadas sem estimar o total dos dois lados. Compara o volume anotado quando a cobertura chega a 70% em cada semana. Sem alerta de recuperação.':'Somente séries de trabalho com carga identificada.'} Exercícios diferentes podem alterar o total.</p>
      <p>Variações abaixo de 5% no volume ou de 15 min no sono aparecem como estáveis. O sono exige pelo menos 5 noites por semana, nos mesmos dias e da mesma fonte. Este cruzamento não mede fadiga.</p>
    </div>
  </details>`;
}

export function renderCoach(rows,data,status,today,weekText,sessionHTML){
  const start=shift(today,-28),end=shift(today,-1);
  const sessions=coachSessions(rows,data,status);
  const input={sessions,data,status,today,start,end};
  const b=coachBalance(input),v=coachVolume(input);
  const p=coachProgress({...input,preferredGroup:b.preferredGroup,groupFor:getDisplayGroup});
  const w=rows[0],available=status.exercises==='ready'&&status.sets==='ready';
  const last=sessionHTML?`<details class="tcLastSession" data-disclosure="coach-last-${esc(w.source_record_id)}" data-coach-latest>
    <summary class="tcCard">${heading('Último treino',fmtDate(w.workout_date))}<span>${esc(w.workout_type||w.location||'Ver ficha')}</span></summary>
    <div class="tcSessionBody">${sessionHTML}</div>
  </details>`:'';
  return `<div class="tcBoard">
    ${progressCard(p,start,end,available)}
    ${balanceCard(b,weekText,today)}
    ${nextCard(nextWorkout(input,b,p.next,v.alert),b,v.alert)}
    ${volumeCard(v,start,end)}
  </div>${last}`;
}
