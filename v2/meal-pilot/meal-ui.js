import {catalog,estimate,mealDraft,nutrients,reference} from './meal-model.js';
import {suggestFromPhoto} from './meal-vision.js';

const labels={kcal:'Calorias (kcal)',protein:'Proteína (g)',carbs:'Carboidratos (g)',fat:'Gorduras (g)'};
const decimal=value=>value.trim().replace(',','.');
const format=value=>value.toLocaleString('pt-BR',{maximumFractionDigits:1});
const summary=t=>`${format(t.kcal)} kcal · P ${format(t.protein)} g · C ${format(t.carbs)} g · G ${format(t.fat)} g`;

const styles=`
.ltsMealPilot::backdrop{background:#0b1a3080}
dialog.ltsMealPilot{position:fixed;inset:auto;margin:0;border:0;padding:0;box-sizing:border-box;max-height:none;max-width:none;background:#fff;color:#17324f;border-radius:18px;font:15px/1.38 system-ui,sans-serif;overflow:hidden;overflow-wrap:anywhere;box-shadow:0 15px 45px #11264335}
.ltsMealPilot *{box-sizing:border-box;min-width:0}
.ltsMealPilot form{height:100%;margin:0;display:grid;grid-template-rows:auto minmax(0,1fr) auto}
.ltsMealPilot header,.ltsMealPilot .meal-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ltsMealPilot header{padding:8px 14px;border-bottom:1px solid #dbe4ec}
.ltsMealPilot h2{margin:0;font-size:20px;letter-spacing:-.4px}
.ltsMealPilot p{color:#4d647a;margin:8px 0;font-size:14px}
.ltsMealPilot .meal-scroll{overflow-y:auto;overscroll-behavior:contain;padding:14px;scroll-padding:14px}
.ltsMealPilot .meal-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.ltsMealPilot button,.ltsMealPilot .meal-file{min-height:44px;padding:8px 10px;border:1px solid #b3cadc;border-radius:10px;background:#eff6ff;font:600 15px/1.3 system-ui;color:#125789;touch-action:manipulation;cursor:pointer}
.ltsMealPilot button:disabled{opacity:.6}
.ltsMealPilot .meal-file{position:relative;display:grid;place-items:center;overflow:hidden}
.ltsMealPilot .meal-file:focus-within{outline:2px solid #1466a5;outline-offset:2px}
.ltsMealPilot [type=file]{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.ltsMealPilot [data-close],.ltsMealPilot [data-delete]{border:0;background:transparent}
.ltsMealPilot [data-close]{width:44px;font-size:24px;line-height:1}
.ltsMealPilot [data-preview] img{display:block;width:100%;height:140px;object-fit:contain;background:#f3f7fa;border-radius:12px;margin:10px 0}
.ltsMealPilot [data-suggest]{display:grid;text-align:left;width:100%;gap:4px;margin-bottom:8px}
.ltsMealPilot [data-suggest] span{font-size:13px;font-weight:500}
.ltsMealPilot section{border:1px solid #d7e3ed;padding:8px 12px 12px;border-radius:13px;margin:12px 0;display:grid;gap:10px}
.ltsMealPilot section label{font-size:14px;font-weight:550;display:block}
.ltsMealPilot section input:not([type=checkbox]),.ltsMealPilot select{margin-top:4px;border:1px solid #a5bacc;width:100%;max-width:100%;height:44px;background:#fff;color:#122f4c;border-radius:8px;padding:8px;font:400 16px system-ui}
.ltsMealPilot label.meal-check{display:flex;align-items:center;min-height:38px;gap:8px}
.ltsMealPilot input[type=checkbox]{accent-color:#1466a5;width:19px;height:19px;margin:0}
.ltsMealPilot details{margin-top:10px;font-size:14px;color:#365978}
.ltsMealPilot summary{cursor:pointer;padding:8px 0}
.ltsMealPilot .meal-confirm{padding:9px 14px max(10px,env(safe-area-inset-bottom));border-top:1px solid #d7e3ed;text-align:center}
.ltsMealPilot [data-totals]{font-size:14px;font-weight:650;color:#17324f;margin:0 0 8px}
.ltsMealPilot [data-status]{color:#903719}
.ltsMealPilot [data-status]:empty{display:none}
.ltsMealPilot button[type=submit]{width:100%;background:#1466a5;color:white;border-color:#1466a5;font-size:16px}
`;

// Keep actions outside the only scrolling region. The iOS keyboard can shrink
// and pan the visual viewport while the layout viewport remains unchanged.
function fitToScreen(dialog){
 const viewport=window.visualViewport;
 function fit(){
  const w=viewport?.width??innerWidth,h=viewport?.height??innerHeight;
  const width=Math.min(520,w-20),height=Math.min(780,h-24);
  Object.assign(dialog.style,{width:width+'px',height:height+'px',
   top:((viewport?.offsetTop||0)+(h-height)/2)+'px',
   left:((viewport?.offsetLeft||0)+(w-width)/2)+'px'});
 }
 fit();
 const target=viewport||window;
 target.addEventListener('resize',fit);
 viewport?.addEventListener('scroll',fit);
 return ()=>{target.removeEventListener('resize',fit);viewport?.removeEventListener('scroll',fit);};
}

// The caller persists only the explicitly confirmed draft. All image data
// stays in the local preview and is discarded on replacement or dismissal.
export function openMealPilot({onConfirm}){
 const dialog=document.createElement('dialog');
 dialog.className='ltsMealPilot';
 dialog.setAttribute('aria-label','Registrar refeição');
 dialog.innerHTML=`<style>${styles}</style><form autocomplete="off">
  <header><h2>Registrar refeição</h2><button type="button" data-close aria-label="Fechar">×</button></header>
  <div class="meal-scroll">
   <div class="meal-pair">
    <label class="meal-file">Tirar foto<input type="file" accept="image/*" capture="environment" data-photo="camera"></label>
    <label class="meal-file">Escolher foto<input type="file" accept="image/*" data-photo="gallery"></label>
   </div>
   <p>Foto opcional. Ela fica só nesta tela. Para registrar sem foto, preencha os campos abaixo.</p>
   <div data-preview></div><button hidden type="button" data-remove-photo>Remover foto</button>
   <div data-suggestions aria-live="polite"></div>
   <div data-items></div>
   <button type="button" data-add>+ Alimento</button>
   <details><summary>Como as estimativas são calculadas?</summary>
    <p>As calorias e os nutrientes variam com a porção em gramas. Ajuste os campos pelo rótulo ou inclua o óleo e o molho como outros alimentos.</p>
    <a target="_blank" rel="noopener noreferrer" href="${reference}">Tabela TACO da Unicamp, 4ª edição</a></details>
  </div>
  <footer class="meal-confirm">
   <p data-totals role="status"></p><p data-status role="alert"></p>
   <button type="submit">Confirmar refeição</button>
  </footer></form>`;
 const find=selector=>dialog.querySelector(selector);
 const form=find('form'),container=find('[data-items]'),status=find('[data-status]'),preview=find('[data-preview]');
 const suggestions=find('[data-suggestions]'),save=find('[type=submit]'),add=find('[data-add]');
 let url=null,photoUsed=false,busy=false,submitted=null;
 function releasePhoto(){
  if(url)URL.revokeObjectURL(url);
  url=null;photoUsed=false;
  preview.replaceChildren();suggestions.replaceChildren();
  find('[data-remove-photo]').hidden=true;
  for(const input of dialog.querySelectorAll('[data-photo]'))input.value='';
  status.textContent='';
 }
 function readRows(){
  return [...container.children].map(row=>{
   const field=name=>row.querySelector('[name='+name+']');
   return {referenceId:row.querySelector('select').value,food:field('food').value,grams:decimal(field('grams').value),
    ...Object.fromEntries(nutrients.map(k=>[k,decimal(field(k).value)])),
    uncertainty:Object.fromEntries(['portion','oil','sauce'].map(k=>[k,field(k).checked]))};
  });
 }
 function totals(){
  try{find('[data-totals]').textContent=summary(mealDraft(readRows(),{photoUsed}).totals);}
  catch{find('[data-totals]').textContent='Complete os campos para ver o total.';}
 }
 function renumber(){
  [...container.children].forEach((row,index)=>row.querySelector('strong').textContent='Alimento '+(index+1));
  add.disabled=container.children.length>=40;
  totals();
 }
 function numberField(name,label){
  return `<label>${label}<input name="${name}" required inputmode="decimal" pattern="[0-9]+([.,][0-9]+)?" maxlength="10"></label>`;
 }
 function addRow(){
  const row=document.createElement('section');
  row.innerHTML=`<div class="meal-row"><strong></strong><button type="button" data-delete>Remover</button></div>
   <label>Referência para o cálculo<select><option value="">Preencher manualmente</option></select></label>
   <label>Alimento<input name="food" required maxlength="140"></label>
   ${numberField('grams','Porção (g)')}
   <div class="meal-pair">${nutrients.map(key=>numberField(key,labels[key])).join('')}</div>
   <button type="button" data-estimate hidden>Recalcular pela tabela</button>
   <div><label class="meal-check"><input name="portion" type="checkbox" checked> Porção estimada</label>
   <label class="meal-check"><input name="oil" type="checkbox" checked> Óleo não confirmado</label>
   <label class="meal-check"><input name="sauce" type="checkbox" checked> Molho não confirmado</label></div>`;
  const select=row.querySelector('select'),grams=row.querySelector('[name=grams]'),recalculate=row.querySelector('[data-estimate]');
  for(const item of catalog)select.add(new Option(item.name,item.id));
  function apply(){
   const values=estimate(select.value,decimal(grams.value));
   if(select.value)for(const k of nutrients)row.querySelector('[name='+k+']').value=values?.[k]??'';
   totals();
  }
  select.addEventListener('change',()=>{
   const item=catalog.find(x=>x.id===select.value);
   recalculate.hidden=!item;
   if(item){
    row.querySelector('[name=food]').value=item.name;
    if(!grams.value)grams.value='100';
   }
   apply();
  });
  recalculate.addEventListener('click',apply);
  grams.addEventListener('input',apply);
  row.querySelector('[data-delete]').onclick=()=>{
   row.remove();
   if(!container.children.length)addRow();
   renumber();
  };
  row.addEventListener('input',()=>{status.textContent='';totals();});
  container.append(row);renumber();return row;
 }
 function showSuggestions(img){
  const candidates=suggestFromPhoto(img);
  const note=document.createElement('p');
  note.textContent=(candidates.length?'Sugestões por cor e textura. Confira o alimento e ajuste a porção de referência. ':'Sem sugestão segura. Informe os alimentos abaixo. ')+
   'A foto não mede o peso, o óleo nem o molho.';
  suggestions.append(note);
  for(const item of candidates){
   const button=document.createElement('button'),values=document.createElement('span');
   button.type='button';button.dataset.suggest=item.id;
   button.textContent='+ '+item.name;
   values.textContent=`${item.grams} g · ${summary(item)}`;
   button.append(values);
   button.onclick=()=>{
    let row=[...container.children].find(r=>![...r.querySelectorAll('input:not([type=checkbox]),select')].some(e=>e.value));
    if(!row&&add.disabled){status.textContent='Limite de 40 alimentos por refeição.';return;}
    row??=addRow();
    const select=row.querySelector('select');
    row.querySelector('[name=grams]').value=item.grams;
    select.value=item.id;select.dispatchEvent(new Event('change'));
    button.disabled=true;button.textContent='Incluído · '+item.name;
    row.scrollIntoView({block:'start'});
   };
   suggestions.append(button);
  }
 }
 for(const input of dialog.querySelectorAll('[data-photo]'))input.addEventListener('change',()=>{
  const file=input.files?.[0];
  if(!file)return;
  releasePhoto();
  if(!file.type.startsWith('image/')||file.type==='image/svg+xml'||file.size>20*1024*1024){
   status.textContent='Selecione uma foto de até 20 MB.';return;
  }
  const source=URL.createObjectURL(file),img=document.createElement('img');
  url=source;img.alt='Foto da refeição para conferência';
  img.onload=()=>{if(url===source){photoUsed=true;status.textContent='';showSuggestions(img);}};
  img.onerror=()=>{if(url===source){releasePhoto();status.textContent='Não foi possível abrir a foto. Você pode continuar sem ela.';}};
  preview.append(img);find('[data-remove-photo]').hidden=false;img.src=source;
 });
 find('[data-remove-photo]').onclick=releasePhoto;
 add.onclick=()=>addRow().scrollIntoView({block:'start'});
 const detach=fitToScreen(dialog);
 // The application may dismiss on sign-out even during an outstanding write.
 function close(){
  if(!dialog.isConnected)return;
  detach();releasePhoto();dialog.close();dialog.remove();
 }
 find('[data-close]').onclick=close;
 dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)close();});
 form.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&event.target.matches('input:not([type=file])')){
   event.preventDefault();event.target.blur();
  }
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy||event.submitter!==save)return;
  if(url&&!photoUsed){status.textContent='Aguarde a foto abrir ou remova a foto.';return;}
  try{
   submitted??={entry_id:crypto.randomUUID(),...mealDraft(readRows(),{photoUsed})};
   busy=true;
   for(const el of form.elements)el.disabled=true;
   status.textContent='Salvando…';
   await onConfirm(submitted);
   busy=false;close();
  }catch(error){
   busy=false;
   // An uncertain write can only retry the same immutable entry.
   if(submitted){
    save.disabled=false;find('[data-close]').disabled=false;
    save.textContent='Tentar novamente';
    status.textContent='Não foi possível confirmar. Tente novamente para conferir a mesma refeição.';
   }else status.textContent=error.message;
  }
 });
 addRow();document.body.append(dialog);dialog.showModal();
 return {dialog,close};
}
