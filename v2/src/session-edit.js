import {state,sb,esc,fmtDate,num} from './core.js';
import {localDay} from './week-model.js';

const pencil='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m16 4 4 4-12 12-5 1 1-5zM14 6l4 4M16 4l1.5-1.5a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L20 8"/></svg>';
const pin='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/></svg>';
const unitNames={kg:'kg',lb:'lb',plate_index:'Placa',unitless:'Sem unidade'};

function editable(w){
  return w?.is_canonical===true&&w.record_status==='validated'&&
    /^manual-structured:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(w.source_record_id);
}
export {editable as canEditSession};
function linkedDrop(w,row){
  return editable(w)&&row?.phase==='drop'&&row.workout_source_record_id===w.source_record_id&&
    row.workout_date===w.workout_date&&row.source_record_id?.startsWith(w.source_record_id+':set:');
}

export function sessionPlace(w){
  if(!editable(w))return '<small>'+esc(w.location||'Local não informado')+'</small>';
  const label=w.location?'Editar local · '+w.location:'Adicionar local';
  return `<button type="button" class="sessionPlace" data-edit-session="${esc(w.source_record_id)}" aria-label="${esc(label)}, data e horário">${pin}<span data-session-place-value>${esc(w.location||'Adicionar local')}</span>${pencil} Editar treino</button>`;
}

export function dropAction(w,row,load,reps){
  if(!linkedDrop(w,row))return '';
  const label='Drop '+(load||'—')+' × '+(reps??'—');
  return `<button type="button" class="sessionDrop" data-edit-session="${esc(w.source_record_id)}" data-edit-drop="${esc(row.source_record_id)}" aria-label="Editar ${esc(label)}">${esc(label)}${pencil}</button>`;
}

// Keep edits local to the row selected in the active view. The RPC compares
// the original values so a stale tab cannot overwrite a more recent edit.
function resolve(button,owner){
  const data=button.closest('.wkHome')?(state.week?.owner===owner?state.week.data:null):state.data;
  const workouts=data?.workouts?.filter(w=>w.source_record_id===button.dataset.editSession);
  if(workouts?.length!==1||!editable(workouts[0]))return null;
  const workout=workouts[0];
  if(!button.hasAttribute('data-edit-drop'))return {workout};
  const rows=data.sets?.filter(s=>s.source_record_id===button.dataset.editDrop);
  if(rows?.length!==1||!linkedDrop(workout,rows[0]))return null;
  const set=rows[0];
  const exercise=data.exercises?.find(e=>e.source_record_id===set.exercise_source_record_id&&e.workout_source_record_id===workout.source_record_id);
  return exercise?{workout,set,name:exercise.exercise}:null;
}

const decimal=value=>value==null?'':String(value).replace('.',',');
const positive=(value,max)=>{
  const literal=String(value??'').trim().replace(',','.');
  return /^(?:\d+|\d*\.\d{1,3})$/.test(literal)&&+literal>0&&+literal<=max?+literal:null;
};

function inputs(workout,set){
  if(!set)return `<div class="workoutWhen">
    <label>Data<input type="date" name="workout_date" required max="${localDay()}" value="${esc(workout.workout_date)}"></label>
    <label>Início<input type="time" name="start_clock" value="${esc(workout.reported_start_clock)}"></label>
    </div><label>Local<input name="place" autocomplete="off" maxlength="120" value="${esc(workout.location)}" placeholder="Academia ou cidade"></label>`;
  const unit=set.weight==null&&set.weight_unit==='unitless'?'kg':set.weight_unit||'kg';
  return `<div class="sessionFields">
    <label>Carga<input name="load" inputmode="decimal" autocomplete="off" autofocus required value="${esc(decimal(set.weight))}"></label>
    <label>Unidade<select name="unit">${Object.entries(unitNames).map(([value,label])=>`<option value="${value}" ${value===unit?'selected':''}>${label}</option>`).join('')}</select></label>
    <label>Repetições<input name="reps" inputmode="decimal" autocomplete="off" required value="${esc(decimal(set.reps_numeric))}"></label>
  </div>`;
}

function applyReceipt(owner,workout,set,receipt){
  if(state.session?.user?.id!==owner)return;
  const patch=set?{weight:receipt.weight,weight_unit:receipt.weight_unit,reps_numeric:receipt.reps_numeric,reps_raw:receipt.reps_raw}
    :{location:receipt.location,workout_date:receipt.workout_date,reported_start_clock:receipt.reported_start_clock};
  for(const data of [state.data,state.week?.owner===owner?state.week.data:null]){
    const key=set?'sets':'workouts';
    if(data?.[key])data[key]=data[key].map(row=>row.source_record_id===(set||workout).source_record_id&&
      (!set||linkedDrop(workout,row))?{...row,...patch}:row);
    if(!set&&receipt.workout_date!==workout.workout_date){
      for(const child of ['exercises','sets','evidence','workoutEvidence']){
        if(data?.[child])data[child]=data[child].map(row=>row.workout_source_record_id===workout.source_record_id?
          {...row,workout_date:receipt.workout_date}:row);
      }
    }
  }
}

export function closeSessionEditor(){
  const dialog=document.getElementById('sessionEditor');
  if(dialog){dialog.close();dialog.remove();}
}

export function bindSessionEditor({render,onSaved}){
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-edit-session]');
    const owner=state.session?.user?.id;
    if(!button||!owner||!sb)return;
    const selection=resolve(button,owner);
    if(!selection)return;
    event.preventDefault();
    closeSessionEditor();
    const {workout,set,name}=selection;
    const before=set?{weight:num(set.weight),weight_unit:set.weight_unit??null,
      reps_numeric:num(set.reps_numeric),reps_raw:set.reps_raw??null}:
      {workout_date:workout.workout_date,reported_start_clock:workout.reported_start_clock??null,location:workout.location??null};
    const dialog=document.createElement('dialog');
    dialog.id='sessionEditor';
    dialog.setAttribute('aria-labelledby','sessionEditTitle');
    dialog.innerHTML=`<form>
      <h2 id="sessionEditTitle">${set?'Editar drop':'Editar treino'}</h2>
      <p>${esc([fmtDate(workout.workout_date),name||workout.workout_type].filter(Boolean).join(' · '))}</p>
      ${inputs(workout,set)}
      <small role="alert"></small>
      <div class="sessionActions"><button type="button" data-cancel>Cancelar</button><button type="submit">Salvar</button></div>
    </form>`;
    const form=dialog.querySelector('form'),message=dialog.querySelector('[role="alert"]');
    let busy=false;
    dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
    dialog.addEventListener('close',()=>dialog.remove());
    dialog.querySelector('[data-cancel]').onclick=closeSessionEditor;
    form.onsubmit=async e=>{
      e.preventDefault();
      if(busy||!dialog.open||state.session?.user?.id!==owner)return;
      const fields=new FormData(form);
      const after=set?{weight:positive(fields.get('load'),10000),weight_unit:fields.get('unit'),
        reps_numeric:positive(fields.get('reps'),1000)}:
        {workout_date:fields.get('workout_date'),reported_start_clock:fields.get('start_clock')||null,location:fields.get('place').trim()||null};
      if(set&&(!after.weight||!after.reps_numeric||!Object.hasOwn(unitNames,after.weight_unit))){
        message.textContent='Use uma carga até 10.000 e repetições até 1.000, maiores que zero, com até três casas decimais.';
        return;
      }
      if(!set&&(!after.workout_date||after.workout_date>localDay())){
        message.textContent='Escolha hoje ou uma data passada.';return;
      }
      if(!set&&after.location&&(/[\u0000-\u001f\u007f]/.test(after.location)||after.location.length>120)){
        message.textContent='Informe o local em uma linha de até 120 caracteres.';return;
      }
      if(set?before.weight===after.weight&&before.weight_unit===after.weight_unit&&before.reps_numeric===after.reps_numeric:
        Object.keys(before).every(key=>before[key]===after[key])){closeSessionEditor();return;}
      busy=true;
      message.textContent='';
      for(const field of form.elements)field.disabled=true;
      form.querySelector('[type=submit]').textContent='Salvando…';
      try{
        const {data,error}=await sb.rpc(set?'health_edit_session_detail':'health_edit_session_day',{
          p_workout_id:workout.source_record_id,...(set?{p_set_id:set.source_record_id}:{}),p_before:before,p_after:after
        });
        if(error||data?.ok!==true)throw new Error('edit_failed');
        if(!set&&(data.source_record_id!==workout.source_record_id||Object.keys(after).some(key=>data[key]!==after[key])))throw new Error('receipt_mismatch');
        if(state.session?.user?.id!==owner)return;
        applyReceipt(owner,workout,set,data);
      }catch{
        message.textContent='Não foi possível confirmar. Atualize a sessão e confira antes de tentar novamente.';
        for(const field of form.elements)field.disabled=false;
        form.querySelector('[type=submit]').textContent='Salvar';
        busy=false;
        return;
      }
      dialog.close();
      render();
      onSaved?.();
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
