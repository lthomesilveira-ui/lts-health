import {esc,fmtDate,fmtNum,countLabel} from './core.js';
import {shift} from './week-model.js';
import {trainingSessionSummary} from './training-session-summary.js';
import {coachBalance,getDisplayGroup} from './coach-balance.js';
import {coachProgress} from './coach-progression.js';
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
  const verdict=p.up>p.down&&p.up>p.same?'Mais avanços':p.down>p.up&&p.down>p.same?'Mais quedas':p.same>p.up&&p.same>p.down?'Estabilidade':'Progressão';
  const title=p.compared?(p.compared===1||p.mixed>=Math.max(p.up,p.down,p.same)?'Progressão':verdict):p.total||p.fallback.length?'Referências':'Progressão';
  // A missing safe pair does not erase the two observed values. Prioritize
  // recent references with the same equipment. Never show a directional delta.
  const quality=r=>!r.previous||!r.current?0:1+Number(r.previous.date>=start)+
    Number(!!r.current.machine&&r.current.machine===r.previous.machine)+
    Number(!!r.current.location&&r.current.location===r.previous.location);
  const sample=p.top.length?p.top:rows.filter(r=>r.direction==='reference'&&(r.current||r.previous))
    .sort((a,b)=>quality(b)-quality(a)||b.date.localeCompare(a.date)).slice(0,p.compared?1:2);
  const numbers=p.compared?`<span class="tcNumbers">${[['up','Subiu','Subiram','↗'],['same','Manteve','Mantiveram','→'],['down','Caiu','Caíram','↘']].map(([k,one,many,icon])=>
    `<span><b>${p[k]}<i aria-hidden="true">${icon}</i></b><small>${p[k]===1?one:many}</small></span>`).join('')}</span>`:'';
  const pairs=rows.filter(r=>r.current&&r.previous).length;
  const caption=!available?'A ficha não carregou por completo.':p.total?`${p.compared} de ${p.total} ${p.total===1?'comparável':'comparáveis'}${p.mixed?' · '+countLabel(p.mixed,'misto'):''}${p.references&&p.compared?' · '+countLabel(p.references,'referência'):!p.compared?(pairs?' · '+pairs+' com histórico':' · sem veredito'):''}`:'Sem exercícios registrados nestas 4 semanas';
  const highlights=sample.map(r=>{
    const ref=r.current||r.previous;
    if(!p.top.length&&r.previous&&r.current){
      const item=p=>`<span><small>${p.date.slice(0,4)===end.slice(0,4)?date(p.date):fmtDate(p.date)}</small>${esc(p.text)}</span>`;
      return `<span class="tcPair"><b>${esc(r.name)}</b>${item(r.previous)}${item(r.current)}</span>`;
    }
    return `<span class="tcHighlight"><span>${esc(r.name)}${p.top.length?'':'<small>'+date(ref.date)+'</small>'}</span><strong>${p.top.length?esc(r.label):esc(ref.text)}</strong></span>`;
  }).join('');
  const fallback=!available||!p.total||sample.length?'':!p.compared?'Identifique a máquina e a série de trabalho para comparar.':
    p.down>p.same?'Houve mais quedas do que manutenções.':p.same===p.compared?'Todas as comparações ficaram estáveis.':'Sem avanço confirmado no período.';
  return `<details class="tcCard tcProgress" data-disclosure="coach-progress">
    <summary data-coach-verdict>
      ${heading(title,'4 semanas · '+dates(start,end))}
      ${numbers}
      ${highlights?`<span class="tcHighlights${p.top.length?'':' tcRefs'}" aria-label="${p.top.length?'Maiores avanços':'Referências'}">${p.compared&&!p.top.length?'<small>Só referência</small>':''}${highlights}</span>`:
        fallback?`<span class="tcNotice">${fallback}</span>`:''}
      <span class="tcCaption">${caption}</span>
    </summary>
    <div class="tcMore"><p>${fmtDate(start)} a ${fmtDate(end)} · última série de trabalho completa contra a primeira comparável. Avanços em ordem percentual de carga ou, com carga igual, de repetições.</p>
      ${p.mixed?'<p>Misto indica que a carga e as repetições mudaram em sentidos opostos.</p>':''}
      ${p.references||p.fallback.length?'<p>As referências mostram registros disponíveis e ficam fora do veredito.</p>':''}
      ${rows.map(movement).join('')}
    </div>
  </details>`;
}
const zoneText={below:'Abaixo',above:'Acima',within:'Na faixa',partial:'Parcial',missing:'Sem registro',unrated:'Sem faixa'};
// Within an incomplete week a shaded extension shows the upper bound if
// every untyped primary set were a working set. Never supply a zero for a gap.
const ceiling=g=>(g.sets||0)+(g.possible||0);
const setText=g=>g.possible?(g.sets?g.sets+'–':'até ')+ceiling(g):String(g.sets);
function band(g){
  const {sets,min,max,zone}=g;
  if(!ceiling(g))return '';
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
  const counted=b.groups.filter(g=>ceiling(g)>0).map(g=>{
    if(g.zone!=='partial'||!g.min||b.unassignedSets||b.incomplete)return g;
    // Only flag deviations that hold across the entire interval.
    const zone=ceiling(g)<g.min?'below':g.sets>g.max?'above':g.sets>=g.min&&ceiling(g)<=g.max?'within':'partial';
    return {...g,zone};
  });
  const order=g=>g.min==null?0:g.zone==='partial'?1:g.zone==='within'?2:3+Math.abs(g.zone==='above'?g.sets-g.max:ceiling(g)-g.min)/g.max;
  const ranked=counted.slice().sort((a,b)=>order(b)-order(a));
  const total=k=>counted.filter(g=>g.zone===k).length;
  const counts=[['below','abaixo'],['above','acima'],['within','na faixa']].filter(([k])=>total(k)).map(([k,label])=>total(k)+' '+label).join(' · ');
  const state=counts||(!counted.length?'':'Sem faixa aplicável');
  const missing=b.groups.filter(g=>g.days<29&&g.days>=7&&!ceiling(g)&&g.min!=null).length;
  const reference=b.partial?(counts?counts+' · parcial':'Parcial'):state;
  const plan=b.monthlyPlan,month=new Date(today+'T12:00:00Z').toLocaleDateString('pt-BR',{month:'long',timeZone:'UTC'});
  const monthText=plan?'de '+plan+' planejadas':b.planState==='error'||b.planState==='invalid'?'plano indisponível':b.planState==='loading'?'verificando plano':'sem plano mensal';
  return `<section class="tcCard tcBalance">
    <details data-coach-groups data-disclosure="coach-groups">
      <summary>${heading('Séries por grupo',dates(b.weekStart,b.end))}
        <span class="tcCaption">${reference||'Sem séries de trabalho registradas'}${counted.length?' · Referência inicial':''}</span>
        <span class="tcBars">${ranked.slice(0,3).map(band).join('')}</span>
        ${b.inferredSets||b.unknownSets?`<small>${[b.inferredSets?'* Grupo estimado':'',b.unknownSets?countLabel(b.unknownSets,'série sem tipo','séries sem tipo'):''].filter(Boolean).join(' · ')}</small>`:''}
      </summary>
      <div class="tcMore">
        <p data-coach-week>${esc(weekText)}</p>
        ${ranked.length>3?`<div class="tcBars">${ranked.slice(3).map(band).join('')}</div>`:''}
        <p>Faixa sombreada · referência inicial de séries de trabalho por semana. Cada série entra em um só grupo. Aquecimentos e prolongamentos ficam de fora.</p>
        ${b.unknownSets?'<p>O intervalo vai das séries de trabalho confirmadas ao máximo possível com as séries sem tipo. A seta só aparece se o intervalo inteiro ficar fora da faixa.</p>':''}
        ${b.partial?`<p>Parcial · ${[b.inferredSets?countLabel(b.inferredSets,'série com grupo estimado pelo nome','séries com grupo estimado pelo nome'):'',b.unknownSets?countLabel(b.unknownSets,'série sem tipo','séries sem tipo'):'',b.unassignedSets?countLabel(b.unassignedSets,'série sem grupo','séries sem grupo'):''].filter(Boolean).join(' · ')||'Há fichas incompletas'}.</p>`:''}
        ${b.groups.length?'<h3>Último treino por grupo</h3>':''}
        ${missing?`<p>${countLabel(missing,'grupo recente sem registro','grupos recentes sem registro')} nos últimos 7 dias.</p>`:''}
        ${b.groups.map(g=>`<div class="tcLast"><span>${esc(g.name)}${g.lastInferred?'*':''}<small>${!ceiling(g)?'Sem séries na semana':(g.possible?setText(g)+' séries':countLabel(g.sets,'série'))+' · '+zoneText[g.zone]}</small></span><b>${age(g.days)}<small>${fmtDate(g.last)}</small></b></div>`).join('')}
      </div>
    </details>
    <details class="tcConsistency" data-disclosure="coach-consistency">
      <summary><span><small>Sessões em ${month}</small><b>${b.monthSessions??'—'}</b>${plan?`<strong> / ${plan}</strong>`:''}<small>${plan?'planejadas no mês':monthText}</small></span>
        <span><small>Sequência</small><b>${b.streak??'—'}</b> <strong>${b.streak===1?'semana':b.streak?'semanas':''}</strong><small>${b.weekSessions?countLabel(b.weekSessions,'sessão','sessões')+' em 7 dias':'Sem treino em 7 dias'}</small></span>${arrow}
      </summary>
      <div class="tcMore">
        <p>${dates(b.monthStart,today)} · ${b.monthSessions?countLabel(b.monthSessions,'sessão registrada','sessões registradas'):'Sem sessão registrada'}. ${plan?countLabel(plan,'ficha planejada','fichas planejadas')+' até '+fmtDate(b.monthEnd)+'. Contagem de fichas, sem confirmar adesão.':b.weeklyPlan?'Plano recebido · '+countLabel(b.weeklyPlan,'sessão','sessões')+' por semana.':'Sem meta mensal confirmada.'}</p>
        <p>${b.streak?dates(b.streakStart,b.end)+' · blocos consecutivos de 7 dias encerrados com pelo menos um treino.':'Sem sequência confirmada nos 7 dias encerrados.'}</p>
      </div>
    </details>
  </section>`;
}
function nextCard(next,b,alert){
  if(!next?.rows?.length)return '<section class="tcCard tcNotice">Próximo treino · registre grupo, carga e repetições para ter uma referência.</section>';
  const g=b.groups.find(g=>g.name===next.group);
  const ordered=[...next.rows].sort((a,b)=>['increase','maintain','reference'].indexOf(a.action)-['increase','maintain','reference'].indexOf(b.action));
  const first=ordered.find(item=>item.target||item.current)||ordered[0],hasTargets=!!first.target;
  const reminder=!hasTargets&&g&&b.preferredGroup===g.name&&first.current?.date===g.last;
  const group=esc(next.group);
  const badge=hasTargets?'Sugestão':'Referência';
  return `<details class="tcCard tcNext" data-coach-next data-disclosure="coach-next">
    <summary>${heading('Próximo · '+group,badge)}
      <span class="tcHighlight"><span>${esc(first.name)}</span><strong>${esc(first.target||first.current?.text||'Sem carga')}</strong></span>
      <span class="tcCaption">${first.action==='increase'?(alert?'Se recuperado':'Subir carga'):first.action==='maintain'?'Manter carga':reminder?'Valide a carga e registre as reps':first.current?fmtDate(first.current.date):'Sem série confirmada'}${first.target&&first.current?' · última '+esc(first.current.text):''}${g&&(!first.current||first.current.date===g.last)?' · '+age(g.days):''}</span>
    </summary>
    <div class="tcMore">
      <p>${g&&b.preferredGroup===g.name?'Prioridade a grupos recorrentes há mais tempo sem treino.':'Grupo do histórico, sem confirmar a ordem do plano.'}${hasTargets?' Sugestões para o mesmo equipamento.':reminder?' Sugestão para criar uma base comparável. Repita a variação e anote máquina, técnica e esforço na série de trabalho.':''}${g?.lastInferred?' Grupo estimado pelo nome do exercício.':''}</p>
      ${alert?`<p>${esc(alert)}</p>`:''}
      ${ordered.map(r=>`<div class="tcDetail">
        <b>${esc(r.name)}</b><strong${r.target?'':' class="tcNeutral"'}>${r.target?(r.target==='Menor incremento'?'Subir · menor passo':'Meta '+esc(r.target)):'Referência'}</strong>
        ${observation(r.current)}${r.current?.machine?`<small>${esc([r.current.machine,r.current.location].filter(Boolean).join(' · '))}</small>`:''}
        ${r.range?`<small>${esc(r.range)}</small>`:''}<span>${esc(r.reason)}</span>
      </div>`).join('')}
    </div>
  </details>`;
}
function volumeCard(v,start,end){
  const weeks=v.weeks.map(w=>v.reference?{...w,kg:w.recordedKg,sets:w.recordedSets,partial:w.recordedPartial}:w);
  const peak=Math.max(...weeks.map(w=>w.kg||0));
  const state={up:'Subindo',down:'Caindo',flat:'Estável'};
  const sub=v.trend?state[v.trend]+' · '+signed(v.percent)+'%':v.referenceTrend?state[v.referenceTrend]+' · '+signed(v.referencePercent)+'%':'Sem tendência';
  return `<details class="tcCard tcVolume" data-disclosure="coach-volume">
    <summary>${heading('Volume e sono',dates(start,end))}
      ${v.reference?'<small>Volume registrado · só referência</small>':''}
      <span class="tcTrend"><b>${sub}</b><span>${v.sleepTrend?'Sono '+signed(v.sleepMinutes)+' min/noite':''}</span></span>
      ${peak?`<span class="tcChart">${weeks.map(w=>`<span><b>${w.kg==null?'Sem dado':(w.kg<100?fmt(w.kg)+' kg':fmt(w.kg/1000)+' t')+(w.partial?'*':'')}</b>
        <i>${w.kg==null?'':`<i style="height:${100*w.kg/peak}%"></i>`}</i>
        <small>${date(w.end)}</small></span>`).join('')}</span>`:''}
      <span class="tcCaption">${esc(v.comparison||v.reason)}${peak?' · fim da semana':''}</span>
      ${weeks.some(w=>w.partial&&w.kg)?'<small>* Volume parcial</small>':''}
      ${v.alert?`<span class="tcAlert">${esc(v.alert)}</span>`:v.sleepReason?`<small>${esc(v.sleepReason)}</small>`:''}
    </summary>
    <div class="tcMore">${weeks.map(w=>`<div class="tcLast"><span>${dates(w.start,w.end)}<small>${w.kg!=null?(v.reference?w.sets+' de '+countLabel(w.primary,'série'):countLabel(w.sets,'série'))+(w.partial?' · parcial':''):'Sem volume válido'}</small></span>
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
    ${nextCard(p.next,b,v.alert)}
    ${volumeCard(v,start,end)}
  </div>${last}`;
}
