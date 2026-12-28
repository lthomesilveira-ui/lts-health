// No retries, storage or diary writes. Only allowlisted reasons reach the UI.
const provider='groq-free';
const reasons=new Set(['unauthorized','auth_unavailable','not_configured','consent_required',
  'invalid_image','too_large','provider_key','provider_quota','provider_model','provider_timeout',
  'provider_error','rate_limited','invalid_estimate','cancelled']);
const problem=code=>Object.assign(new Error('meal_photo_'+code),{code});
const offline=()=>globalThis.navigator?.onLine===false;

async function failureCode(error,signal){
  if(signal.aborted||error?.name==='TimeoutError')return 'timeout';
  if(offline())return 'offline';
  const res=error?.context;
  if(!res)return 'unavailable';
  try{
    const reason=(await res.json())?.error;
    if(reasons.has(reason))return reason;
  }catch{/* A gateway may return HTML instead of JSON. */}
  return ({401:'session',403:'unauthorized',408:'timeout',413:'too_large',
    429:'rate_limited',504:'timeout'})[res.status]||'unavailable';
}

export function mealVision(client,owner,currentOwner) {
  if(!owner||!client?.functions?.invoke)return null;
  async function request(body,signal){
    if(signal.aborted||owner!==currentOwner())throw problem('session');
    if(offline())throw problem('offline');
    let result;
    try{
      result=await client.functions.invoke('health-meal-vision',{body,signal});
    }catch(error){throw problem(await failureCode(error,signal));}
    if(owner!==currentOwner())throw problem('session');
    if(signal.aborted)throw problem('timeout');
    if(result?.error)throw problem(await failureCode(result.error,signal));
    const data=result?.data;
    if(body.action==='status'){
      if(data?.provider!==provider || typeof data.configured!=='boolean'||typeof data.invalidKey!=='boolean'||
        !/^LTS_MEAL_GROQ_FREE_[a-f0-9]{32}$/.test(data.secretName)||data.invalidKey&&data.configured)
        throw problem('invalid_response');
      return {configured:data.configured,secretName:data.secretName,invalidKey:data.invalidKey};
    }
    if(!Array.isArray(data?.items)||data.items.length>12)throw problem('invalid_response');
    return {items:data.items};
  }
  return {
    status:signal=>request({action:'status',provider},signal),
    analyze:(image,signal)=>request({action:'analyze',provider,image,consent:true},signal)
  };
}

export function photoCopy(img){
  // Redraw locally to omit EXIF, location and name. Try smaller encodings
  // before sending, never submit twice or spend a second unit of the allowance.
  const w=img?.naturalWidth,h=img?.naturalHeight;
  if(!w||!h)throw problem('image');
  const canvas=document.createElement('canvas');
  try{
    for(const [side,quality] of [[1024,.82],[896,.76],[768,.7]]){
      const scale=Math.min(1,side/Math.max(w,h));
      canvas.width=Math.max(1,Math.round(w*scale));
      canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext('2d',{alpha:false});
      if(!ctx)throw problem('image');
      ctx.fillStyle='white';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/jpeg',quality);
      if(data.startsWith('data:image/jpeg;base64,')&&data.length<=1333300)return data;
    }
    throw problem('image');
  }finally{canvas.width=canvas.height=0;}
}
