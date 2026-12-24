import {state,sb,esc,fmtNum,fmtDate} from './core.js';
import {localDay} from './week-model.js';
import {mealDays} from './native-meal-model.js';
import {mealVision} from '../meal-pilot/meal-api.js';
import {mealDraft} from '../meal-pilot/meal-model.js';
import {openMealPilot} from '../meal-pilot/meal-ui.js';

const number=value=>fmtNum(value,0,1);
const macros=t=>number(t.protein)+' g de proteína · '+number(t.carbs)+' g de carboidratos · '+number(t.fat)+' g de gordura'+(Number.isFinite(t.fiber)?' · '+number(t.fiber)+' g de fibra':'');
const clock=t=>t?new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}).format(new Date(t)):'';
let writing=false,modal=null,message='',messageOwner;
export function closeMeal(){modal?.close();modal=null;message='';}
export function mealActionButton(store){
  const disabled=writing||store.status.mealEntries!=='ready'?'disabled':'';
  return `<button type="button" data-meal-open ${disabled}>+ Refeição</button>`;
}
export function mealJournal(store,date=localDay(),points={},allowAdd=true,separateAction=false){
  const day=mealDays(store.data.mealEntries).get(date);
  const rows=day?.meals||[],total=day?.totals,status=store.status.mealEntries;
  const disabled=writing||status!=='ready'?'disabled':'';
  const hasImport=points.energy?.imported||points.protein?.imported||points.energy?.overlap||points.protein?.overlap;
  const imported=points.energy?.imported;
  const choices=total&&(hasImport||day.choice)&&points.energy?`
    <p>${day.choice==='use_imported'?'Total importado selecionado.':day.choice?'Total do Health selecionado.':'O total parcial usa só o Health.'} Escolha uma fonte para o dia. Os valores não se somam.</p>
    <div class="mealChoices"><button data-meal-choice="use_native" data-date="${date}" aria-pressed="${day.choice!=='use_imported'}" ${disabled}>Health · ${number(total.kcal)} kcal</button>
    <button data-meal-choice="use_imported" data-date="${date}" aria-pressed="${day.choice==='use_imported'}" ${imported?.value==null?'disabled':disabled}>Importado${imported?.value!=null?' · '+number(imported.value)+' kcal':' indisponível'}</button></div>`:'';
  return `<section class="nativeDiary" data-meal-diary>
    <div class="mealTop"><b>${allowAdd?'Refeições de hoje':'Refeições · '+fmtDate(date)}</b>${allowAdd&&!separateAction?mealActionButton(store):''}</div>
    ${message&&messageOwner===state.session?.user?.id?`<p role="status">${esc(message)}</p>`:''}
    ${status==='error'?'<p>Diário indisponível. Atualize antes de registrar.</p>':''}
    ${day?.invalid?'<p>Registro incompleto. Total parcial.</p>':''}
    ${total?`<div class="mealSum"><b data-meal-kcal="${total.kcal}">${number(total.kcal)} kcal</b> · ${rows.length} ${rows.length===1?'refeição':'refeições'} no Health<small>${macros(total)}</small></div>`:''}
    ${choices}
    ${rows.map(row=>`<details data-meal-row data-disclosure="meal-${esc(row.id)}"><summary>${esc(clock(row.created))} · ${esc(row.items.map(x=>x.food).join(', '))} · ${number(row.totals.kcal)} kcal</summary>
      ${row.items.map(x=>`<p><b>${esc(x.food)} · ${number(x.grams)} g${x.unitCount?" · "+number(x.unitCount)+" un.":""} · ${number(x.kcal)} kcal</b><small>${macros(x)}</small><small>${[x.uncertainty.portion?'Porção estimada':'',x.uncertainty.oil?'Óleo a conferir':'',x.uncertainty.sauce?'Molho a conferir':''].filter(Boolean).join(' · ')}</small></p>`).join('')}
      <small>Estimativa confirmada${row.photoUsed?' com foto':''}</small></details>`).join('')}
  </section>`;
}

async function save(owner,entry,refresh){
  if(!owner||state.session?.user?.id!==owner||writing)throw Error('unavailable');
  writing=true;message='';messageOwner=owner;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
    const {error}=await sb.from('health_meal_diary').upsert({...entry,user_id:owner},
      {onConflict:'user_id,entry_id',ignoreDuplicates:true}).abortSignal(controller.signal);
    if(error)throw error;
    if(state.session?.user?.id!==owner)return;
    if(entry.kind==='meal'&&entry.entry_date===localDay()){
      // The optional invitation must never change a confirmed save into a retry.
      try{document.dispatchEvent(new CustomEvent('lts-water-invite',{detail:'meal'}));}catch{}
    }
    delete state.domainStatus.mealEntries;
    delete state.data.mealEntries;
    // A failed reread must never turn a persisted meal into another write.
    void refresh().catch(()=>{message='Registro salvo. Atualize para conferir o total.';});
  }finally{writing=false;clearTimeout(timer);}
}

export async function mealAction(button,refresh,redraw){
  const owner=state.session?.user?.id;
  if(!owner||writing||button.disabled||modal?.dialog?.isConnected)return;
  message='';
  if(button.hasAttribute('data-meal-open')){
    const date=localDay();
    const history=state.route==='nutricao'?state.data.mealEntries:
      state.week?.owner===owner?state.week.data.mealEntries:[];
    modal=openMealPilot({history:history||[],vision:mealVision(sb,owner,()=>state.session?.user?.id),onConfirm:async draft=>{
      const reviewed=mealDraft(draft.items,{photoUsed:draft.photoUsed});
      await save(owner,{entry_id:draft.entry_id,entry_date:date,kind:'meal',items:reviewed.items,photo_used:reviewed.photoUsed},refresh);
    }});
  }else if(['use_native','use_imported'].includes(button.dataset.mealChoice)){
    try{
      const done=save(owner,{entry_id:crypto.randomUUID(),entry_date:button.dataset.date,kind:button.dataset.mealChoice},refresh);
      redraw();await done;
    }catch{message='Não foi possível trocar a fonte. Tente novamente.';}
    finally{if(state.session?.user?.id===owner)redraw();}
  }
}
