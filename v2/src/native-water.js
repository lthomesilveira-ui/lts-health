import {sb,state} from './core.js';
import {localDay} from './week-model.js';
import {waterDate,waterVolume,waterScope,repeatsLastDrink} from './native-water-model.js';
const scope=waterScope(location.search);
const key=owner=>'lts-water-pending:'+owner+':'+scope;
let busy=false,notice='',memory=null,ownerAtStart=null;
// An acknowledged write can be undone even if the following read is slow.
// This receipt is memory-only, scoped to this owner and this page.
let receipt=null,question=null;
export function clearWaterReceipt(){receipt=null;question?.close('cancel');}

function confirmRepeat(volume){
 const dialog=document.createElement('dialog');
 dialog.id='repeatWater';
 dialog.setAttribute('aria-labelledby','repeatWaterTitle');
 dialog.innerHTML=`<form method="dialog">
   <h2 id="repeatWaterTitle">Você acabou de lançar ${volume.toLocaleString('pt-BR')} mL. Lançar de novo?</h2>
   <button value="cancel" autofocus>Cancelar</button>
   <button value="repeat">Lançar de novo</button>
 </form>`;
 document.body.append(dialog);
 question=dialog;
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>{
   question=null;
   dialog.remove();
   resolve(dialog.returnValue==='repeat');
  },{once:true});
  dialog.showModal();
 });
}
export function waterUi(){
 const owner=state.session?.user?.id;
 let pending=null;
 if(owner){try{pending=JSON.parse(sessionStorage.getItem(key(owner))||'null');}catch{}}
 if(memory?.owner===owner)pending=memory.op;
 const undo=receipt?.owner===owner&&receipt&&performance.now()<receipt.until?receipt:null;
 return {busy:busy&&ownerAtStart===owner,notice:ownerAtStart===owner?notice:'',pending,undo};
}
function persist(owner,op){
 memory=op?{owner,op}:null;
 try{if(op)sessionStorage.setItem(key(owner),JSON.stringify(op));else sessionStorage.removeItem(key(owner));}catch{}
}
export const waterDay=()=>state.route==='hoje'&&state.ui.diaryDay||localDay();

// A timed-out edit may already be committed under a new date. Check the
// owner-bound primary key, not just the former date, before replaying it.
// A stale draft may not overwrite a newer correction made on another device.
async function verifyWater(owner,op,signal){
 const {data,error}=await sb.from('health_water_diary').select('entry_id,entry_date,volume_ml,kind')
  .eq('scope',scope).eq('user_id',owner).eq('entry_id',op.entry_id).abortSignal(signal);
 if(error)throw error;
 if(!Array.isArray(data))throw new Error('invalid_read');
 const row=data[0];
 if(!row&&op.kind!=='correct')return false;
 const kind=op.kind==='correct'?'drink':op.kind;
 if(row?.kind===kind&&row.entry_date===op.entry_date&&row.volume_ml===op.volume_ml)return true;
 if(op.kind==='correct'&&row?.kind==='drink'&&row.entry_date===(op.original_date??op.entry_date)&&
    (op.original_volume==null||row.volume_ml===op.original_volume))return false;
 throw new Error('water_changed');
}
async function commitWater(owner,op,retry,signal){
 if(retry&&await verifyWater(owner,op,signal))return;
 if(state.session?.user?.id!==owner)throw new Error('owner_changed');
 if(op.kind==='correct'){
  const patch={volume_ml:op.volume_ml};
  if(op.original_date&&op.original_date!==op.entry_date)patch.entry_date=op.entry_date;
  let query=sb.from('health_water_diary').update(patch).eq('scope',scope).eq('user_id',owner)
   .eq('entry_id',op.entry_id).eq('entry_date',op.original_date??op.entry_date).eq('kind','drink');
  if(op.original_volume!=null)query=query.eq('volume_ml',op.original_volume);
  const {error}=await query.select('entry_id').single().abortSignal(signal);
  // A filtered single-row update can miss an edit that was committed by a
  // previous request. Only an exact replay of the desired state is success.
  if(error&&!(error.code==='PGRST116'&&await verifyWater(owner,op,signal)))throw error;
 }else{
  const {error}=await sb.from('health_water_diary').upsert({...op,user_id:owner,scope},
   {onConflict:'user_id,scope,entry_id',ignoreDuplicates:true}).abortSignal(signal);
  if(error)throw error;
 }
}
export async function waterAction(action,raw,redraw,refresh){
 const owner=state.session?.user?.id;
 if(!owner||busy)return;
 ownerAtStart=owner;
 const old=waterUi().pending;
 let op=old;
 try {
  if(action!=='retry'){
   if(old)throw new Error('pending');
   if(action==='add'){
    const volume=waterVolume(raw?.value??raw);
    const day=waterDate(raw?.date??waterDay(),localDay());
    // Use the same scoped, owner-bound diary as the control that was tapped.
    // Check before minting an id. Retries reuse the pending id without a prompt.
    const rows=state.route==='nutricao'?state.data.waterEntries:
     state.week?.owner===owner?state.week.data.waterEntries:null;
    if(repeatsLastDrink(rows?.filter(row=>row.entry_date===day),volume)){
     busy=true;notice='';
     const accepted=await confirmRepeat(volume);
     if(!accepted||state.session?.user?.id!==owner)return false;
    }
    op={kind:'drink',entry_id:crypto.randomUUID(),entry_date:day,volume_ml:volume};
   }
   else if(action==='correct'||action==='undo'){
    const recent=action==='undo'&&waterUi().undo;
    const entries=state.route==='nutricao'?state.data.waterEntries:state.week?.owner===owner?state.week.data.waterEntries:null;
    const row=recent&&recent.id===raw.id?recent.op:entries?.find(r=>r.entry_id===raw.id&&r.kind==='drink'&&r.volume_ml>0&&r.entry_date<=localDay());
    if(!row)throw new Error('not_found');
    const day=waterDate(action==='undo'?row.entry_date:raw.date??row.entry_date,localDay());
    op={kind:'correct',entry_id:row.entry_id,original_date:row.entry_date,original_volume:row.volume_ml,
      entry_date:day,volume_ml:action==='undo'?0:waterVolume(raw.value)};
   }else if(action==='use_manual'||action==='use_imported')op={kind:action,entry_id:crypto.randomUUID(),entry_date:waterDate(raw??waterDay(),localDay()),volume_ml:0};
   else return;
  }
  if(!op)return;
  waterDate(op.entry_date,localDay());
  busy=true;notice='Salvando…';persist(owner,op);redraw();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  try{
   await commitWater(owner,op,action==='retry',controller.signal);
  }finally{clearTimeout(timeout);}
  persist(owner,null);notice=op.kind==='correct'&&!op.volume_ml?'Registro desfeito':
    op.entry_date===localDay()?'Registro salvo':'Salvo em '+op.entry_date.split('-').reverse().join('/');
  if(state.session?.user?.id===owner){
   if(op.kind==='drink')receipt={owner,op,id:op.entry_id,until:performance.now()+5000};
   if(op.kind==='correct'&&receipt?.id===op.entry_id)receipt=null;
   void refreshTotals(refresh,owner,redraw,op);
   return true;
  }
 }catch(err){
  if(err.message==='water_changed')persist(owner,null);
  notice=err.message==='water_changed'?'Este registro mudou. Atualize antes de editar.':
   err.message==='invalid_date'?'Selecione uma data válida até hoje.':
   err.message==='invalid_volume'?'Informe um volume inteiro, maior que zero.':err.message==='pending'?'Há um registro pendente. Tente novamente.':err.message==='not_found'?'Registro não encontrado. Atualize.':'Não foi possível confirmar. Tente novamente.';
 }finally{
  busy=false;if(state.session?.user?.id===owner)redraw();
 }
}

async function refreshTotals(refresh,owner,redraw,op){
 try{await refresh(op);}
 catch{
  if(state.session?.user?.id===owner){notice='Registro salvo. Atualize para rever o total.';redraw();}
 }
}
