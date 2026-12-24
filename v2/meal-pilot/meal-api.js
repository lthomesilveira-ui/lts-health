// This transport has no diary writes, no local persistence and no automatic retry.
export function mealVision(client,owner,currentOwner) {
  if(!owner||!client?.functions?.invoke)return null;
  async function request(body,signal){
    if(signal.aborted||owner!==currentOwner())throw Error('session');
    const {data,error}=await client.functions.invoke('health-meal-vision',{body,signal});
    if(error||!data||signal.aborted||owner!==currentOwner())throw Error('vision');
    return data;
  }
  return {
    status:signal=>request({action:'status'},signal),
    analyze:(image,signal)=>request({action:'analyze',image,consent:true},signal)
  };
}

export function photoCopy(img){
  // Only rendered pixels, never the original file, GPS, filename or diary.
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1024/Math.max(img.naturalWidth,img.naturalHeight));
  canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='white';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const data=canvas.toDataURL('image/jpeg',.82);
  if(!data.startsWith('data:image/jpeg;base64,')||data.length>1333300)throw Error('image');
  return data;
}
