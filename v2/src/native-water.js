import {sb,state} from './core.js';
import {localDay} from './week-model.js';
import {waterVolume,waterScope,repeatsLastDrink} from './native-water-model.js';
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
    const volume=waterVolume(raw);
    // Use the same scoped, owner-bound diary as the control that was tapped.
    // Check before minting an id. Retries reuse the pending id without a prompt.
    const rows=state.route==='nutricao'?state.data.waterEntries:
     state.week?.owner===owner?state.week.data.waterEntries:null;
    if(repeatsLastDrink(rows,volume)){
     busy=true;notice='';
     const accepted=await confirmRepeat(volume);
     if(!accepted||state.session?.user?.id!==owner)return false;
    }
    op={kind:'drink',entry_id:crypto.randomUUID(),entry_date:localDay(),volume_ml:volume};
   }
   else if(action==='correct'||action==='undo'){
    const recent=action==='undo'&&waterUi().undo;
    const row=recent&&recent.id===raw.id?recent.op:state.week?.data?.waterEntries?.find(r=>r.entry_id===raw.id&&r.kind==='drink'&&r.entry_date<=localDay());
    if(!row)throw new Error('not_found');
    op={kind:'correct',entry_id:row.entry_id,entry_date:row.entry_date,volume_ml:action==='undo'?0:waterVolume(raw.value)};
   }else if(action==='use_manual'||action==='use_imported')op={kind:action,entry_id:crypto.randomUUID(),entry_date:raw||localDay(),volume_ml:0};
   else return;
  }
  if(!op)return;
  busy=true;notice='Salvando…';persist(owner,op);redraw();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  try{
   let query;
   if(op.kind==='correct')query=sb.from('health_water_diary').update({volume_ml:op.volume_ml}).eq('scope',scope).eq('user_id',owner).eq('entry_id',op.entry_id).eq('entry_date',op.entry_date).eq('kind','drink').select('entry_id').single();
   else query=sb.from('health_water_diary').upsert({...op,user_id:owner,scope},{onConflict:'user_id,scope,entry_id',ignoreDuplicates:true});
   const {error}=await query.abortSignal(controller.signal);
   if(error)throw error;
  }finally{clearTimeout(timeout);}
  persist(owner,null);notice=action==='undo'?'Registro desfeito':'Registro salvo';
  if(state.session?.user?.id===owner){
   if(op.kind==='drink')receipt={owner,op,id:op.entry_id,until:performance.now()+5000};
   if(op.kind==='correct'&&receipt?.id===op.entry_id)receipt=null;
   // Invalidate the independent, all-dates report read, too.
   delete state.domainStatus.waterEntries;
   delete state.data.waterEntries;
   // loadWeek marks the diary loading synchronously. Its own status locks
   // further taps until that read returns, even if imports are still pending.
   void refreshTotals(refresh,owner,redraw);
   return true;
  }
 }catch(err){
  notice=err.message==='invalid_volume'?'Informe um volume inteiro, maior que zero.':err.message==='pending'?'Há um registro pendente. Tente novamente.':err.message==='not_found'?'Registro não encontrado. Atualize.':'Não foi possível confirmar. Tente novamente.';
 }finally{
  busy=false;if(state.session?.user?.id===owner)redraw();
 }
}

async function refreshTotals(refresh,owner,redraw){
 try{await refresh(true);}
 catch{
  if(state.session?.user?.id===owner){notice='Registro salvo. Atualize para rever o total.';redraw();}
 }
}
