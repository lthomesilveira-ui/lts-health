// A personal comparison selected on this device. No inference from the
// medicine's name, prescription date, dose or timing of a blood draw.
import {esc,fmtDate} from './core.js';
import {protocolKey} from './protocol-dates.js';
import {planDay} from './documented-training-plan.js';
import {labGroups} from './labs-layout-v2.js';
import {compareLabResults,labResultReading} from './health-dashboard-labs.js';

const count=(n,s,p)=>n+' '+(n===1?s:p);
const fmt=x=>x.toLocaleString('pt-BR',{maximumSignificantDigits:7});
export function protocolChoices(data,today){
  const choices=new Map();
  for(const [list,kind] of [[data.treatments,'event'],[data.regimens,'plan']]){
    for(const r of list||[]){
      const name=r.medication?.trim(),key=protocolKey(name);
      if(!key||kind==='event'&&r.event_type!=='application')continue;
      const day=kind==='event'?r.event_date:r.start_date;
      if(kind==='event'&&(!planDay(day)||day>today))continue;
      if(!choices.has(key))choices.set(key,{key,name,starts:new Set(),events:new Set()});
      if(planDay(day)&&day<=today){
        if(kind==='event')choices.get(key).events.add(day);
        else if(r.started_by_user_confirmation===true)choices.get(key).starts.add(day);
      }
    }
  }
  return [...choices.values()].map(({key,name,starts,events})=>{
    const first=[...events].sort()[0];
    const known=starts.size===1?[...starts][0]:null;
    const start=known&&(!first||known<=first)?known:null;
    return {key,name,first,start,days:[...events].sort()};
  }).sort((a,b)=>Number(!!b.first)-Number(!!a.first)||a.name.localeCompare(b.name,'pt-BR'));
}
function safePair(group,from,until){
  const one=d=>{
    const rows=group.rows.filter(r=>r.collection_date===d);
    return rows.length===1&&!group.identityConflicts.has(rows[0])&&!rows[0].ambiguous?rows[0]:null;
  };
  const before=one(from),after=one(until);
  if(!before||!after||!compareLabResults(after,before).rangeComparable)return null;
  const a=labResultReading(before),b=labResultReading(after);
  return {a:a.exactValue,b:b.exactValue,unit:b.unit,changed:a.referencePosition!==b.referencePosition};
}
export function protocolInsight(groups,drug,link,today){
  const target=groups.find(g=>g.key===link.marker);
  if(!target||!drug||link.key!==drug.key)return null;
  const date=link.date,base=link.basis;
  if(!planDay(date)||date>today||!['custom','first','start'].includes(base)||
     base==='first'&&date!==drug.first||base==='start'&&date!==drug.start)return null;
  const anchor=(base==='first'?'Primeira aplicação registrada':base==='start'?'Início documentado':'Início informado')+' em '+fmtDate(date)+'.';
  const dates=[...new Set(target.rows.map(r=>r.collection_date).filter(d=>planDay(d)&&d<=today))].sort();
  const before=dates.filter(d=>d<date).at(-1),after=dates.find(d=>d>date);
  const result={id:'protocol',title:target.label+' · '+drug.name,confidence:'Baixa',score:0,empty:true,
    period:fmtDate(date),sample:count(dates.length,'coleta','coletas'),details:[anchor]};
  if(!before||!after)return {...result,
    headline:!before&&!after?'Faltam coletas antes e depois da data escolhida.':
      !before?'Falta uma coleta anterior à data escolhida.':'Ainda não há coleta posterior à data escolhida.',
    action:'Confira o histórico de exames ou inclua o laudo que falta.'};
  const pair=safePair(target,before,after);
  result.period=fmtDate(before)+' a '+fmtDate(after);
  if(!pair)return {...result,headline:'As coletas próximas da data não permitem comparar '+target.label.toLocaleLowerCase('pt-BR')+'.',
    action:'Confira os dois laudos com seu médico.',details:[anchor,'Exigimos um resultado único em cada data, com o mesmo exame, laboratório, método, unidade e faixa. Não pulamos uma coleta incompatível.']};
  const peers=groups.filter(g=>g.key!==target.key).map(g=>safePair(g,before,after)).filter(Boolean);
  const changed=peers.filter(p=>p.changed).length;
  const context=peers.length?changed+' de '+peers.length+(peers.length===1?' outro marcador mudou de faixa.':' outros marcadores mudaram de faixa.'):'Só este marcador pôde ser comparado nas duas datas.';
  const seen=drug.days.filter(d=>d>=date&&d<after).length;
  return {...result,empty:false,score:84,
    headline:target.label+' '+(pair.a===pair.b?'ficou em '+fmt(pair.b):'passou de '+fmt(pair.a)+' para '+fmt(pair.b))+' '+pair.unit+'. '+context,
    sample:'2 coletas · '+count(seen,'dia com aplicação registrada','dias com aplicação registrada'),
    action:'Leve os dois laudos à consulta antes de tirar conclusões.',
    details:[anchor,base==='first'?'A primeira aplicação registrada pode ser posterior ao início real.':'',
      'Comparamos a última coleta antes e a primeira depois da data escolhida. Excluímos o próprio dia porque a ordem pode ser incerta.',
      'Os outros resultados são das mesmas datas, cada um com seu método e faixa preservados. Eles dão contexto, mas também podem mudar por outros motivos.',
      'A sequência das datas não demonstra efeito do protocolo. Dose, alimentação, treino e outras mudanças podem coincidir.'].filter(Boolean)};
}

// Store only explicit preferences, separate from the health diary and scoped
// to this account. A stale link is never rebound to a different item.
const keyFor=id=>'lts.insights.lab.v1:'+id;
function preferences(id){
  if(!id)return [];
  try{
    const items=JSON.parse(localStorage.getItem(keyFor(id)));
    if(Array.isArray(items))return items.filter(l=>typeof l?.key==='string'&&typeof l.marker==='string'&&planDay(l.date));
  }catch{}
  return [];
}
export function contextFor(data,status,today,id){
  if(!['labs','treatments','regimens'].every(k=>status[k]==='ready'&&Array.isArray(data[k])))return {failed:true,items:[]};
  const groups=labGroups(data.labs),drugs=protocolChoices(data,today);
  const items=preferences(id).map(link=>{
    const insight=protocolInsight(groups,drugs.find(x=>x.key===link.key),link,today);
    return {link,insight};
  });
  return {items,groups,drugs,today};
}
function dateFields(drug,today){
  const date=drug?.start||drug?.first||'';
  return `<label>Data da comparação<select name="basis">
    ${drug?.start?'<option value="start">Início documentado · '+fmtDate(drug.start)+'</option>':''}
    ${drug?.first?'<option value="first">Primeiro registro · '+fmtDate(drug.first)+'</option>':''}
    <option value="custom">Informar quando começou</option></select></label>
    <label ${date?'hidden':''}>Início do protocolo<input type="date" name="date" max="${today}" ${date?'disabled':'required'}></label>`;
}
export function linkEditor(ctx){
  const intro='<summary>Ligar um protocolo a um exame</summary>';
  let body;
  if(ctx.failed)body='<p>Os exames ou protocolos não carregaram.</p><button type="button" data-home-refresh>Atualizar</button>';
  else if(!ctx.groups.length||!ctx.drugs.length)body='<p>Inclua o laudo e o protocolo que quer comparar.</p><button type="button" data-route="dados">Ver dados e fontes</button>';
  else body=`<form data-insight-link>
    <p>Escolha o que acompanhar. A ligação fica só neste aparelho.</p>
    <label>Protocolo<select name="drug" required><option value="">Escolha um protocolo</option>${ctx.drugs.map(d=>'<option value="'+esc(d.key)+'">'+esc(d.name)+'</option>').join('')}</select></label>
    <label>Exame<select name="marker" required><option value="">Escolha um marcador</option>${ctx.groups.map(g=>'<option value="'+esc(g.key)+'">'+esc(g.label)+'</option>').join('')}</select></label>
    <div data-link-date></div>
    <button type="submit">Comparar antes e depois</button>
    <small role="status"></small>
  </form>`;
  return `<details data-disclosure="ix-link" class="ixLink">${intro}${body}</details>`;
}
export function bindInsightLinks(state,now,redraw){
  const onPage=()=>state.route==='evolucao'&&state.session?.user?.id;
  function save(id,items,el){
    try{localStorage.setItem(keyFor(id),JSON.stringify(items));}
    catch{el.querySelector('[role=status]').textContent='O navegador não permitiu guardar a ligação neste aparelho.';return;}
    redraw();
    requestAnimationFrame(()=>{
      const target=document.querySelector('[data-linked-result]')||document.querySelector('.ixLink');
      target?.scrollIntoView({block:'center'});
      target?.querySelector('summary')?.focus({preventScroll:true});
    });
  }
  document.addEventListener('change',e=>{
    const form=e.target.closest('[data-insight-link]');
    if(!form||!onPage())return;
    if(e.target.name==='drug'){
      const drug=protocolChoices(state.data,now()).find(d=>d.key===e.target.value);
      form.querySelector('[data-link-date]').innerHTML=drug?dateFields(drug,now()):'';
    }
    if(e.target.name==='basis'){
      const input=form.elements.namedItem('date'),custom=e.target.value==='custom';
      input.required=custom;input.disabled=!custom;input.parentElement.hidden=!custom;
    }
  });
  document.addEventListener('submit',e=>{
    if(!e.target.matches('[data-insight-link]'))return;
    e.preventDefault();
    const id=onPage();if(!id)return;
    const form=e.target,fields=new FormData(form),today=now();
    const ctx=contextFor(state.data,state.domainStatus,today,id);
    const drug=ctx.drugs?.find(d=>d.key===fields.get('drug'));
    const basis=fields.get('basis'),date=basis==='custom'?fields.get('date'):drug?.[basis];
    const link={key:drug?.key,marker:fields.get('marker'),basis,date};
    if(!drug||!protocolInsight(ctx.groups,drug,link,today)){
      form.querySelector('[role=status]').textContent='Confira o protocolo, o exame e a data.';return;
    }
    save(id,[link,...preferences(id).filter(l=>l.key!==link.key||l.marker!==link.marker)],form);
  });
  document.addEventListener('click',e=>{
    const btn=e.target.closest('[data-unlink-marker]'),id=onPage();
    if(!btn||!id)return;
    const links=preferences(id);
    save(id,links.filter(l=>JSON.stringify(l)!==btn.dataset.unlinkMarker),btn.parentElement);
  });
}
