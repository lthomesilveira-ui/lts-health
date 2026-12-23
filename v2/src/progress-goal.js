import {esc,state,fmtNum} from './core.js';
import {localHealthDay} from './health-context.js';

export const phases={loss:'Perder gordura',gain:'Ganhar massa',maintain:'Manter'};
export const targets={body_fat_pct:['Gordura','%'],skeletal_muscle_mass_kg:['Músculo','kg'],weight_kg:['Peso','kg']};
const key=id=>'lts.progress.v1:'+id;
const temporary=new Map();
export function validRange(a,b,metric){
  const low=Number(a),high=Number(b);
  if(!Number.isFinite(high)||!(low>0&&high>=low&&high<=(metric==='body_fat_pct'?100:650)))return null;
  return [low,high];
}
function clean(raw){
  if(!raw||!Object.hasOwn(phases,raw.phase))return null;
  const bands={};
  for(const metric of Object.keys(targets)){
    const pair=raw.bands?.[metric];
    if(Array.isArray(pair)&&validRange(pair[0],pair[1],metric))bands[metric]=validRange(pair[0],pair[1],metric);
  }
  return {phase:raw.phase,bands,from:/^\d{4}-\d{2}-\d{2}$/.test(raw.from)?raw.from:null};
}
export function currentGoal(){
  const id=state.session?.user?.id;
  if(!id)return null;
  if(temporary.has(id))return temporary.get(id);
  try{return clean(JSON.parse(localStorage.getItem(key(id))));}catch{return null;}
}
function save(id,value){
  if(!id||id!==state.session?.user?.id)return;
  const goal=clean(value);
  try{
    if(goal)localStorage.setItem(key(id),JSON.stringify(goal));
    else localStorage.removeItem(key(id));
    temporary.delete(id);
  }catch{temporary.set(id,goal);}
}
export function phasePicker(){
  const goal=currentGoal();
  return goal?`<div class="pgPhase"><button type="button" data-edit-phase>${esc(phases[goal.phase])}<span>${Object.keys(goal.bands).length?'Editar metas':'Definir metas'} ›</span></button>${temporary.has(state.session?.user?.id)?'<small>Só nesta sessão</small>':''}</div>`:
    '<div class="pgChoose" role="group" aria-label="Escolher objetivo neste aparelho">'+
    Object.entries(phases).map(([k,v])=>`<button type="button" data-phase="${k}">${v}</button>`).join('')+'</div>';
}
export function closeGoalEditor(){document.querySelector('#pgDialog')?.remove();}
export function editGoal(render){
  const id=state.session?.user?.id,previous=currentGoal();
  if(!id)return;
  closeGoalEditor();
  const d=document.createElement('dialog');
  d.id='pgDialog';d.setAttribute('aria-labelledby','pgGoalTitle');
  const field=(k,i)=>{
    const v=previous?.bands[k]?.[i],hint=i?'Até':'De';
    return `<input name="${k}${i}" value="${v==null?'':fmtNum(v,0,1)}" placeholder="${hint}" inputmode="decimal" autocomplete="off" aria-label="${targets[k][0]} · ${hint}">`;
  };
  d.innerHTML=`<form><h2 id="pgGoalTitle">Seu objetivo</h2>
    <p>Salvo nesta conta, somente neste navegador.</p>
    <select name="phase" aria-label="Objetivo" required><option value="">Escolha o objetivo</option>${Object.entries(phases).map(([k,v])=>`<option value="${k}" ${previous?.phase===k?'selected':''}>${v}</option>`).join('')}</select>
    <p>Metas opcionais. Preencha um valor ou os dois limites de cada faixa.</p>
    ${Object.entries(targets).map(([k,[label,unit]])=>`<div><span>${label} · ${unit}</span>${field(k,0)}${field(k,1)}</div>`).join('')}
    <small role="alert"></small>
    <button type="submit">Salvar objetivo</button>
    <button type="button" data-dismiss>Cancelar</button>
    ${previous?'<button type="button" data-clear>Remover objetivo deste aparelho</button>':''}</form>`;
  document.body.append(d);
  d.querySelector('[data-dismiss]').onclick=()=>d.close();
  d.querySelector('[data-clear]')?.addEventListener('click',()=>{save(id,null);d.close();render();});
  d.addEventListener('close',()=>d.remove());
  d.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    const fields=new FormData(e.currentTarget),phase=fields.get('phase'),bands={};
    for(const k of Object.keys(targets)){
      const [a,b]=[0,1].map(i=>fields.get(k+i).trim().replace(',','.'));
      if(!a&&!b)continue;
      if([a,b].some(v=>v&&!/^\d{1,3}(?:\.\d)?$/.test(v))||!(bands[k]=validRange(a||b,b||a,k))){
        d.querySelector('small').textContent=targets[k][0]+' precisa de valores positivos em ordem, com até uma casa decimal.';
        return;
      }
    }
    save(id,{phase,bands,from:previous?.phase===phase?previous.from:localHealthDay()});
    d.close();render();
  };
  d.showModal();
}
export function handleGoalAction(event,render){
  const el=event.target.closest('[data-edit-phase],[data-phase]');
  if(!el)return false;
  event.preventDefault();
  if(el.dataset.phase&&Object.hasOwn(phases,el.dataset.phase)){
    save(state.session?.user?.id,{phase:el.dataset.phase,from:localHealthDay(),bands:{}});
    render();
  }else editGoal(render);
  return true;
}