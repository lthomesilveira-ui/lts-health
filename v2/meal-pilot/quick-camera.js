// The viewfinder is local. Only a capture or an explicit gallery selection
// gives the caller one image to analyse. No microphone or ongoing uploads.
export function startMealCamera(dialog,{receive,manual,close}){
 const form=dialog.querySelector('form');
 const camera=document.createElement('div');
 camera.className='snapCamera';
 camera.innerHTML=`
  <div class="snapBar"><strong>Foto da refeição</strong><button type="button" data-snap-close aria-label="Fechar câmera">×</button></div>
  <div class="snapView">
   <video muted autoplay playsinline aria-label="Prévia da câmera"></video>
   <div class="snapInfo" role="status">Abrindo a câmera…</div>
  </div>
  <div class="snapControls">
   <p>Ao fotografar ou escolher, você envia só a foto reduzida à Groq via Supabase. Confira antes de salvar.</p>
   <div class="snapButtons">
    <label><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="2"/><path d="m4 17 4-4 3 3 4-5 6 6"/></svg>
     Galeria<input type="file" accept="image/*" data-snap-gallery></label>
    <button type="button" disabled data-snap-shutter aria-label="Fotografar e identificar com Groq"></button>
    <label hidden data-snap-fallback>Usar câmera<input type="file" accept="image/*" capture="environment" data-snap-native></label>
    <button type="button" data-snap-manual><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>Buscar</button>
   </div>
  </div>`;
 const get=sel=>camera.querySelector(sel);
 const video=get('video'),shutter=get('[data-snap-shutter]'),info=get('.snapInfo');
 let stream,disposed=false,processing=false,timer,attempt=0;
 form.hidden=true;dialog.append(camera);
 function stop(){
  ++attempt;
  clearTimeout(timer);
  stream?.getTracks().forEach(track=>track.stop());
  stream=null;video.srcObject=null;shutter.disabled=true;
 }
 function dispose(){
  if(disposed)return;
  disposed=true;stop();
  document.removeEventListener('visibilitychange',visibility);
  window.removeEventListener('pagehide',stop);
  window.removeEventListener('pageshow',visibility);
  camera.remove();form.hidden=false;
 }
 function accept(file){
  if(disposed||!dialog.isConnected||!file)return;
  dispose();receive(file);
 }
 function fallback(message){
  if(disposed)return;
  stop();processing=false;
  camera.classList.add('unavailable');
  info.textContent=message;
  shutter.hidden=true;get('[data-snap-fallback]').hidden=false;
 }
 function ready(){
  if(disposed||processing||!stream||!video.videoWidth||!video.videoHeight||video.readyState<2)return;
  clearTimeout(timer);shutter.disabled=false;info.textContent='';
 }
 video.onloadeddata=video.onplaying=video.oncanplay=ready;
 async function start(){
  if(disposed||processing||document.hidden||camera.classList.contains('unavailable'))return;
  stop();
  const id=attempt;
  info.textContent='Abrindo a câmera…';
  if(!navigator.mediaDevices?.getUserMedia){
   fallback('A câmera ao vivo não está disponível. Use a câmera do aparelho ou a galeria.');
   get('[data-snap-native]').click();
   return;
  }
  try{
   const feed=await navigator.mediaDevices.getUserMedia({audio:false,video:{
    facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:1200}
   }});
   if(disposed||id!==attempt||document.hidden||!dialog.isConnected){feed.getTracks().forEach(t=>t.stop());return;}
   stream=feed;
   stream.getVideoTracks()[0]?.addEventListener('ended',()=>{
    if(id===attempt)fallback('A câmera foi interrompida. Tente de novo ou escolha uma foto.');
   },{once:true});
   timer=setTimeout(()=>{if(id===attempt)fallback('A câmera não exibiu imagem. Use a câmera do aparelho ou a galeria.');},10000);
   video.muted=true;video.srcObject=stream;
   await video.play();if(id===attempt)ready();
  }catch(e){
   if(id!==attempt)return;
   fallback(e?.name==='NotAllowedError'?'Câmera sem permissão. Autorize o acesso no navegador ou escolha uma foto.':'Não foi possível abrir a câmera. Tente a câmera do aparelho ou a galeria.');
  }
 }
 function visibility(){
  if(document.hidden)stop();
  else if(!stream&&!processing&&!disposed&&!camera.classList.contains('unavailable'))start();
 }
 document.addEventListener('visibilitychange',visibility);
 window.addEventListener('pagehide',stop);
 window.addEventListener('pageshow',visibility);
 get('[data-snap-close]').onclick=close;
 get('[data-snap-manual]').onclick=()=>{if(!processing){dispose();manual();}};
 for(const input of camera.querySelectorAll('input'))input.onchange=()=>{if(!processing)accept(input.files?.[0]);};
 shutter.onclick=()=>{
  if(disposed||shutter.disabled||processing||!stream)return;
  processing=true;shutter.disabled=true;
  const canvas=document.createElement('canvas');
  try{
   const w=video.videoWidth,h=video.videoHeight,scale=Math.min(1,1600/Math.max(w,h));
   canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
   canvas.getContext('2d',{alpha:false}).drawImage(video,0,0,canvas.width,canvas.height);
   stop();info.textContent='Preparando a foto…';
   canvas.toBlob(blob=>{
    canvas.width=canvas.height=0;
    if(blob?.size)accept(blob);
    else fallback('Não foi possível capturar a foto. Tente de novo.');
   },'image/jpeg',.94);
  }catch{fallback('Não foi possível capturar a foto. Tente de novo.');}
 };
 get('[data-snap-close]').focus({preventScroll:true});
 void start();
 return dispose;
}
