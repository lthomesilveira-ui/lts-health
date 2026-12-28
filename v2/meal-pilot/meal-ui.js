import {foodKey,portionHistory,resizePortion} from './meal-portions.js';
import {photoCopy} from './meal-api.js';
import {catalog,estimate,fiberEstimate,mealDraft,nutrients,reference} from './meal-model.js';
import {suggestFromPhoto} from './meal-vision.js';

import {quickMarkup,populateQuick,localSlot,slots} from './meal-fast.js';
import {mountBarcode} from './meal-barcode.js';

const labels={kcal:'Calorias (kcal)',protein:'Proteína (g)',carbs:'Carboidratos (g)',fat:'Gorduras (g)',fiber:'Fibra (g)'};
const fields=[...nutrients,'fiber'];
const decimal=value=>value.trim().replace(',','.');
const format=value=>value.toLocaleString('pt-BR',{maximumFractionDigits:1});
const summary=t=>`${format(t.kcal)} kcal · P ${format(t.protein)} g · C ${format(t.carbs)} g · G ${format(t.fat)} g`+(Number.isFinite(t.fiber)?` · Fibra ${format(t.fiber)} g`:" · Fibra —");

const styles=`
.ltsMealPilot [hidden]{display:none!important}
.ltsMealPilot [data-recent]{display:flex;gap:6px;overflow:auto;padding-bottom:5px}
.ltsMealPilot [data-recent] button{font-size:13px;text-align:left;flex-shrink:0;max-width:210px}
.ltsMealPilot [data-recent] small{display:block;font-weight:450;margin-top:3px}
.ltsMealPilot [data-vision] p,.ltsMealPilot [data-confidence],.ltsMealPilot [data-origin]{font-size:13px;line-height:1.4}
.ltsMealPilot [data-confidence]{font-weight:600;color:#315960}
.ltsMealPilot [data-vision] a{color:#00685e}
.ltsMealPilot [data-vision] code{display:block;user-select:all;overflow-wrap:anywhere;padding:8px 0}
.ltsMealPilot :is([data-more],[data-swap],[data-delete],[data-usual]){font-size:14px;border:0;background:transparent;padding:5px;color:#056c62}
.ltsMealPilot [data-compact] .meal-row:first-child{justify-content:flex-start;gap:5px}
.ltsMealPilot [data-compact] strong{flex:1}
.ltsMealPilot [data-compact]{margin:6px 0;padding:6px 0;gap:3px}
.ltsMealPilot [data-compact] strong{font-size:16px;line-height:1.25}
.ltsMealPilot [data-compact] .meal-pair label{font-size:13px;color:#36534e}
body dialog.ltsMealPilot [data-compact] [data-more]{background:transparent!important;padding:2px 0;min-height:39px;font-weight:550}
.ltsMealPilot [data-projection] span{font-weight:500;display:grid;grid-template-columns:1.02fr 1.45fr 1fr .75fr;line-height:1.4}
.ltsMealPilot [data-projection] span small{color:#3b5451;font-size:12px;white-space:nowrap}
.ltsMealPilot [data-projection] span em{display:block;font:650 15px system-ui;color:#1b3434}
.ltsMealPilot [data-compact] [data-confidence]{font-weight:500}
.ltsMealPilot [data-analyze]{width:100%}
.ltsMealPilot [data-check]:empty{display:none}
.ltsMealPilot [data-compact] .meal-row button{padding:6px;font-size:13px}
.ltsMealPilot [data-compact] .meal-row{gap:3px}
.ltsMealPilot [data-compact] .meal-pair input{margin-top:2px}
.ltsMealPilot [data-compact] [data-more]::after{content:'  ›'}
.ltsMealPilot [data-compact] [data-more][aria-expanded=true]::after{content:'  ⌃'}
.ltsMealPilot [data-compact] [data-more]{text-align:left}
.ltsMealPilot [data-macros]{display:grid;gap:7px}
.ltsMealPilot [data-projection]{font-size:13px;color:#466267;line-height:1.6}
.ltsMealPilot [data-projection] b{display:block;color:#193430;font-size:18px}
.ltsMealPilot .meal-confirm [data-status]{font-size:13px}
.ltsMealPilot::backdrop{background:#0b1a3080}
dialog.ltsMealPilot{position:fixed;inset:auto;margin:0;border:0;padding:0;box-sizing:border-box;max-height:none;max-width:none;background:#fff;color:#162d32;border-radius:18px;font:15px/1.38 system-ui,sans-serif;overflow:hidden;overflow-wrap:anywhere;box-shadow:0 15px 45px #11264335}
.ltsMealPilot *{box-sizing:border-box;min-width:0}
.ltsMealPilot form{height:100%;margin:0;display:grid;grid-template-rows:auto minmax(0,1fr) auto}
.ltsMealPilot header,.ltsMealPilot .meal-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ltsMealPilot header{padding:8px 14px;border-bottom:1px solid #dbe4ec}
.ltsMealPilot h2{margin:0;font-size:20px;letter-spacing:-.4px}
.ltsMealPilot p{color:#4d647a;margin:8px 0;font-size:14px}
.ltsMealPilot .meal-scroll{overflow-y:auto;overscroll-behavior:contain;padding:14px;scroll-padding:14px}
.ltsMealPilot .meal-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.ltsMealPilot button,.ltsMealPilot .meal-file{min-height:44px;padding:8px 10px;border:1px solid #cfdfdb;border-radius:10px;background:#eff9f7;font:600 15px/1.3 system-ui;color:#00685e;touch-action:manipulation;cursor:pointer}
.ltsMealPilot button:disabled{opacity:.6}
.ltsMealPilot .meal-file{position:relative;display:grid;place-items:center;overflow:hidden}
.ltsMealPilot .meal-file:focus-within{outline:2px solid #007368;outline-offset:2px}
.ltsMealPilot [type=file]{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.ltsMealPilot [data-close],.ltsMealPilot [data-delete]{border:0;background:transparent}
.ltsMealPilot [data-close]{width:44px;font-size:24px;line-height:1}
.ltsMealPilot [data-preview] img{display:block;width:100%;height:104px;object-fit:contain;background:#f3f7fa;border-radius:12px;margin:10px 0}
.ltsMealPilot [data-suggest]{display:grid;text-align:left;width:100%;gap:4px;margin-bottom:8px}
.ltsMealPilot [data-suggest] span{font-size:13px;font-weight:500}
.ltsMealPilot section{border-top:1px solid #d7e3ed;padding:10px 0;margin:8px 0;display:grid;gap:6px}
.ltsMealPilot section label{font-size:14px;font-weight:550;display:block}
.ltsMealPilot section input:not([type=checkbox]),.ltsMealPilot select{margin-top:4px;border:1px solid #a5bacc;width:100%;max-width:100%;height:44px;background:#fff;color:#122f4c;border-radius:8px;padding:8px;font:400 16px system-ui}
.ltsMealPilot label.meal-check{display:flex;align-items:center;min-height:38px;gap:8px}
.ltsMealPilot input[type=checkbox]{accent-color:#007368;width:19px;height:19px;margin:0}
.ltsMealPilot details{margin-top:10px;font-size:14px;color:#365978}
.ltsMealPilot summary{cursor:pointer;padding:8px 0}
.ltsMealPilot .meal-confirm{padding:9px 14px max(10px,env(safe-area-inset-bottom));border-top:1px solid #d7e3ed;text-align:center}
.ltsMealPilot [data-totals]{font-size:14px;font-weight:650;color:#162d32;margin:0 0 8px}
.ltsMealPilot [data-status]{color:#903719}
.ltsMealPilot [data-status]:empty{display:none}
.ltsMealPilot button[type=submit]{width:100%;background:#007368;color:white;border-color:#007368;font-size:16px}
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

// Only a separately authorized analysis can send rendered pixels.
export function openMealPilot({onConfirm,history=[],vision=null,fastIndex=null,initial=null,loadedIndex=null,capture=false,initialSlot=null}){
 const recent=portionHistory(history);
 const dialog=document.createElement('dialog');
 dialog.className='ltsMealPilot'+(fastIndex?' mfEditor':'');
 dialog.setAttribute('aria-label','Registrar refeição');
 dialog.innerHTML=`<style>${styles}</style><form autocomplete="off">
  <header><h2>Registrar refeição</h2><button type="button" data-close aria-label="Fechar">×</button></header>
  <div class="meal-scroll">
   ${fastIndex?quickMarkup(true)+`<div data-slot role="group" aria-label="Refeição">${Object.entries(slots).map(([key,label])=>'<button type="button" data-slot-pick="'+key+'">'+(key==='breakfast'?'Café':label)+'</button>').join('')}</div>
   <div data-cart></div>`:''}
   <div class="meal-pair mfTools">
    <label class="meal-file">Tirar foto<input type="file" accept="image/*" capture="environment" data-photo="camera"></label>
    <label class="meal-file">Escolher foto<input type="file" accept="image/*" data-photo="gallery"></label>
    ${fastIndex?'<button data-code-toggle type="button" aria-expanded="false">Código de barras</button>':''}
   </div>
   <div data-code-panel hidden></div>
   <p data-origin>Foto opcional. Nada é enviado ao escolher a foto.</p>
   <div data-preview></div><button hidden type="button" data-remove-photo>Remover foto</button>
   <div data-vision hidden>
    <p data-check role="status"></p>
    <div data-permission hidden>
     <p>Ao analisar, uma cópia reduzida vai pelo Supabase à OpenAI. Custo estimado de US$ 0,004 por foto.</p>
     <button type="button" data-analyze>Analisar com IA</button>
    </div>
    <details data-setup><summary>IA, privacidade e custo</summary>
     <p>A análise é opcional. A OpenAI recebe só a imagem reduzida, sem localização ou histórico. Evite rostos e documentos. O LTS não salva a foto. A OpenAI pode reter dados de segurança por até 30 dias.</p>
     <p data-key hidden>Para usar a IA, cadastre uma <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">chave da OpenAI</a> nos <a href="https://supabase.com/dashboard/project/plztdqyuqcjohiimudnr/functions/secrets" target="_blank" rel="noopener noreferrer">segredos do projeto</a> com o nome abaixo. Nunca cole a chave no diário. Uma análise custa cerca de US$ 0,004, conforme o prato.<code></code></p>
     <button type="button" data-recheck>Verificar conexão</button>
    </details>
   </div>
   <div data-suggestions aria-live="polite"></div>
   <div data-usuals hidden><p>Suas porções habituais</p><div data-recent></div></div>
   <div data-items></div>
   <div data-favorite hidden><label class="meal-check"><input type="checkbox" data-pin>Salvar como favorita</label>
   <input hidden data-pin-name maxlength="64" aria-label="Nome da refeição favorita" placeholder="Nome, ex. Meu café"></div>
   <button type="button" data-add>${fastIndex?'Preencher à mão':'+ Alimento'}</button>
   <details><summary>Como as estimativas são calculadas?</summary>
    <p>Na busca, as porções do seu diário e do MyFitnessPal aparecem com a origem. Se só houver uma medida caseira, ajuste nessa unidade.</p>
    <p>Tabela Brasileira de Composição de Alimentos (TACO), NEPA/UNICAMP, 4ª ed., Campinas, 2011. Medidas caseiras aproximadas da POF/IBGE, 2008–2009.</p>
    <p>As sugestões usam suas porções confirmadas mais recentes, até nove por alimento. Nada é aprendido com rascunhos.</p>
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
 const pin=find('[data-pin]'),title=find('[data-pin-name]'),favorite=find('[data-favorite]');
 let explicitSlot=Object.hasOwn(slots,initialSlot);
 let slot=explicitSlot?initialSlot:localSlot(),disposeCode=null,replacing=null;
 function chooseSlot(value){
  if(!Object.hasOwn(slots,value))return;
  slot=value;
  find('header h2').textContent=slots[slot];
  title.placeholder='Nome, ex. '+slots[slot];
  for(const b of dialog.querySelectorAll('[data-slot-pick]'))b.setAttribute('aria-pressed',String(b.dataset.slotPick===slot));
 }
 pin.onchange=()=>{title.hidden=!pin.checked;if(pin.checked)title.focus();};
 let url=null,photoUsed=false,busy=false,submitted=null,analysis=null,checking=null;
 const panel=find('[data-vision]'),check=find('[data-check]'),permission=find('[data-permission]');
 const analyze=find('[data-analyze]'),key=find('[data-key]'),usuals=find('[data-usuals]');
 function releasePhoto(){
  checking?.abort();checking=null;
  analysis?.abort();analysis=null;
  panel.hidden=permission.hidden=key.hidden=true;
  check.textContent='';key.querySelector('code').textContent='';
  if(!busy&&!submitted){save.disabled=false;find('[data-items]').inert=false;usuals.inert=false;suggestions.inert=false;add.disabled=container.children.length>=40;}
  analyze.disabled=false;find('[data-setup]').hidden=false;
  if(url)URL.revokeObjectURL(url);
  url=null;photoUsed=false;
  preview.replaceChildren();suggestions.replaceChildren();
  find('[data-remove-photo]').hidden=true;
  for(const input of dialog.querySelectorAll('[data-photo]'))input.value='';
  status.textContent='';
 }
 function readRow(row){
  const field=name=>row.querySelector('[name='+name+']');
  return {...row.meta,referenceId:row.querySelector('select').value,food:field('food').value,grams:decimal(field('grams').value),
   ...Object.fromEntries([...fields,'unitCount'].map(k=>[k,decimal(field(k).value)])),
   uncertainty:Object.fromEntries(['portion','oil','sauce'].map(k=>[k,field(k).checked]))};
 }
 const readRows=()=>[...container.children].map(readRow);
 const empty=row=>![...row.querySelectorAll('input:not([type=checkbox]),select')].some(e=>e.value);
 function totals(){
  const target=find('[data-totals]');
  try{
   if(!container.children.length&&fastIndex){target.textContent='Escolha um alimento ou uma refeição.';target.removeAttribute('data-projection');return;}
   const t=mealDraft(readRows(),{photoUsed}).totals;
   const amount=document.createElement('b'),details=document.createElement('span');
   amount.textContent=format(Math.round(t.kcal))+' kcal';
   for(const [k,label] of Object.entries({protein:'Proteína',carbs:'Carboidratos',fat:'Gordura',fiber:'Fibra'})){
    const group=document.createElement('small'),v=document.createElement('em');
    v.textContent=t[k]==null?'—':t[k]>0&&t[k]<1?'<1 g':format(Math.round(t[k]))+' g';
    group.textContent=label;group.append(v);details.append(group);
   }
   target.replaceChildren(amount,details);target.setAttribute('data-projection','');
  }catch{target.removeAttribute('data-projection');target.textContent='Complete os alimentos para ver o total.';}
 }
 function renumber(){
  [...container.children].forEach((row,index)=>row.querySelector('strong').textContent=row.hasAttribute('data-compact')?row.querySelector('[name=food]').value:'Alimento '+(index+1));
  add.disabled=container.children.length>=40;
  favorite.hidden=!fastIndex||!container.children.length;
  form.toggleAttribute('data-filled',!!container.children.length);
  if(!busy&&!analysis&&!submitted)save.disabled=!container.children.length;
  totals();
 }
 function numberField(name,label){
  const optional=['fiber','unitCount'].includes(name);
  return `<label>${label}<input name="${name}" ${optional?'':'required'} inputmode="decimal" pattern="[0-9]+([.,][0-9]+)?" maxlength="10"></label>`;
 }
 function addRow(){
  const row=document.createElement('section');
  row.innerHTML=`<div class="meal-row"><strong></strong><button type="button" data-swap hidden>Trocar</button><button type="button" data-delete>Remover</button></div>
   <label data-source>Tabela ou preenchimento manual<select><option value="">Preencher manualmente</option></select></label>
   <label data-name>Alimento<input name="food" required maxlength="140"></label>
   <span data-confidence hidden></span>
   <div class="meal-pair">${numberField('grams','Porção (g)')}${numberField('unitCount','Unidades')}</div>
   <button type="button" data-usual hidden></button>
   <button type="button" data-more aria-expanded="false" hidden>Conferir nutrientes</button>
   <div data-macros>
    <div class="meal-pair">${fields.map(key=>numberField(key,labels[key])).join('')}</div>
    <button type="button" data-estimate hidden>Recalcular pela tabela</button>
    <div><label class="meal-check"><input name="portion" type="checkbox" checked> Porção estimada</label>
    <label class="meal-check"><input name="oil" type="checkbox" checked> Óleo não confirmado</label>
    <label class="meal-check"><input name="sauce" type="checkbox" checked> Molho não confirmado</label></div>
   </div>`;
  const el=selector=>row.querySelector(selector),input=name=>el('[name='+name+']');
  const select=el('select'),grams=input('grams'),units=input('unitCount'),recalculate=el('[data-estimate]');
  const confidence=el('[data-confidence]'),more=el('[data-more]'),swap=el('[data-swap]'),source=el('[data-source]'),usual=el('[data-usual]');
  let base=null;
  function updateMore(){
   if(more.hidden||!el('[data-macros]').hidden)return;
   const raw=decimal(input('kcal').value);
   more.textContent=(raw?format(Math.round(Number(raw)))+' kcal · ':'')+'Ver nutrientes';
  }
  const currentOption=new Option('Manter este alimento','current');
  currentOption.disabled=currentOption.hidden=true;
  select.add(currentOption);
  for(const item of catalog)select.add(new Option(item.name,item.id));
  for(const [i,item] of recent.slice(0,20).entries())select.add(new Option(item.food+' · '+format(item.grams)+' g','recent-'+i));
  const showNumbers=show=>{
   el('[data-macros]').hidden=!show;more.setAttribute('aria-expanded',String(show));
   more.textContent=show?'Recolher nutrientes':'Conferir nutrientes';updateMore();
  };
  more.onclick=()=>showNumbers(el('[data-macros]').hidden);
  row.addEventListener('invalid',()=>showNumbers(true),true);
  function fill(item){
   for(const k of fields)input(k).value=item?.[k]??'';
  }
  function setItem(item,mode){
   base=item;select.value=item.id||'current';
   const compact=['ia','history','quick'].includes(mode);
   input('food').readOnly=compact;
   row.meta={unitOnly:!!item.unitOnly,unitLabel:item.unitLabel,barcode:item.barcode};
   input('food').value=item.food;grams.value=item.grams??'';units.value=item.unitCount??'';
   grams.required=!item.unitOnly;grams.parentElement.hidden=!!item.unitOnly;
   units.required=!!item.unitOnly;units.parentElement.firstChild.textContent=item.unitLabel||'Unidades';
   units.parentElement.hidden=mode==='quick'&&!item.unitCount;
   row.toggleAttribute('data-quick-row',mode==='quick');
   for(const k of ['portion','oil','sauce'])input(k).checked=mode==='quick'?!!item.uncertainty?.[k]:true;
   fill(item);recalculate.hidden=!item.id;
   row.toggleAttribute('data-compact',compact);
   el('[data-name]').hidden=compact;
   renumber();
   more.hidden=!compact;source.hidden=compact;showNumbers(!compact);
   swap.hidden=false;confidence.hidden=mode==='quick';
   confidence.textContent=mode==='ia'?'Confiança '+item.confidence+' · Porção estimada':
     mode==='history'?'Da sua lista · Confira a porção':mode==='local'?'Sugestão por cor · Confiança baixa':'Porção da tabela';
   const known=mode==='ia'&&recent.find(x=>foodKey(x.food)===foodKey(item.food));
   usual.hidden=!known;
   if(known){
    usual.textContent='Usar minha porção de '+format(known.grams)+' g';
    usual.onclick=()=>setItem(known,'history');
   }
   totals();
  }
  row.setItem=setItem;
  swap.onclick=()=>{
   if(fastIndex&&row.hasAttribute('data-quick-row')){
    replacing=row;
    const q=find('[data-food-query]');
    q.placeholder='Trocar '+input('food').value;
    find('.meal-scroll').scrollTop=0;q.focus();
    find('[data-cancel-swap]').hidden=false;
    return;
   }
   source.hidden=false;select.focus();
   try{select.showPicker?.();}catch{}
  };
  function fromTable(mode){
   const item=catalog.find(x=>x.id===select.value);
   if(!item)return;
   const g=Number(decimal(grams.value))||100;
   setItem({id:item.id,food:item.name,grams:g,...estimate(item.id,g),fiber:fiberEstimate(item.id,g)},mode);
  }
  select.addEventListener('change',()=>{
   if(select.value.startsWith('recent-'))return setItem(recent[Number(select.value.slice(7))],'history');
   if(select.value)return fromTable('catalog');
   row.removeAttribute('data-compact');el('[data-name]').hidden=false;renumber();
   row.meta={};grams.required=true;grams.parentElement.hidden=false;
   units.required=false;units.parentElement.hidden=false;units.parentElement.firstChild.textContent='Unidades';
   row.removeAttribute('data-quick-row');
   base=null;input('food').readOnly=false;fill(null);grams.value=units.value=input('food').value='';
   more.hidden=swap.hidden=usual.hidden=confidence.hidden=recalculate.hidden=true;
   showNumbers(true);input('food').focus();totals();
  });
  recalculate.onclick=()=>fromTable('catalog');
  function anchor(){
   const current=readRow(row);
   if(current.unitOnly){
    try{base=mealDraft([current]).items[0];}catch{}
    return;
   }
   base=resizePortion(current,current.grams);
  }
  for(const name of fields)input(name).addEventListener('input',anchor);
  grams.oninput=()=>{
   const g=decimal(grams.value);
   if(!base){anchor();return;}
   const item=resizePortion(base,g);
   if(base.unitCount!=null)units.value=item?.unitCount??'';
   fill(item);
  };
  units.oninput=()=>{
   const n=Number(decimal(units.value));
   if(!base?.unitCount){anchor();return;}
   if(!n){if(base.unitOnly)fill(null);return;}
   if(base.unitOnly){
     fill(Object.fromEntries(fields.map(k=>[k,base[k]==null?'':Math.round(base[k]*n/base.unitCount*100)/100])));
     return;
   }
   const item=resizePortion(base,base.grams*n/base.unitCount);
   grams.value=item?.grams??'';fill(item);
  };
  units.onchange=anchor;
  units.onblur=()=>{if(!units.value)anchor();};
  input('food').oninput=()=>{
   usual.hidden=true;confidence.hidden=!base;
   if(base)confidence.textContent='Nome editado. Confira se os nutrientes ainda correspondem ao alimento.';
   if(row.hasAttribute('data-compact'))showNumbers(true);
  };
  row.querySelector('[data-delete]').onclick=()=>{
   row.remove();
   if(replacing===row)cancelSwap();
   if(!container.children.length&&!fastIndex)addRow();
   renumber();
  };
  row.addEventListener('input',()=>{status.textContent='';updateMore();totals();});
  container.append(row);renumber();return row;
 }
 function include(item,mode){
  let row=[...container.children].find(empty);
  if(!row&&add.disabled){status.textContent='Limite de 40 alimentos por refeição.';return;}
  row??=addRow();
  row.setItem(item,mode);
  return row;
 }
 for(const item of recent.slice(0,8)){
  usuals.hidden=false;
  const chip=document.createElement('button'),size=document.createElement('small');
  chip.type='button';chip.textContent='+ '+item.food;
  size.textContent=format(item.grams)+' g · '+format(item.kcal)+' kcal';
  chip.append(size);chip.onclick=()=>include(item,'history')?.scrollIntoView({block:'start'});
  find('[data-recent]').append(chip);
 }
 async function checkAI(){
  if(!vision||!photoUsed||analysis||busy||submitted)return;
  checking?.abort();
  const req=checking=new AbortController();
  panel.hidden=false;permission.hidden=key.hidden=true;
  check.textContent='Verificando se a IA está ativa…';
  const timer=setTimeout(()=>req.abort(),9000);
  try{
   const info=await vision.status(req.signal);
   if(req!==checking)return;
   permission.hidden=info.configured!==true;
   if(!permission.hidden&&!suggestions.querySelector('button'))suggestions.replaceChildren();
   if(permission.hidden&&/^LTS_MEAL_OPENAI_[a-f0-9]{32}$/.test(info.secretName)){
    key.hidden=false;key.querySelector('code').textContent=info.secretName;
   }
   check.textContent=permission.hidden?'IA desativada. Você pode registrar sem custo.':'';
  }catch{if(req===checking)check.textContent='IA indisponível. Continue sem enviar a foto.';}
  finally{clearTimeout(timer);if(req===checking)checking=null;}
 }
 find('[data-recheck]').onclick=checkAI;
 analyze.onclick=async()=>{
  if(!photoUsed||!vision||analysis||checking||busy||submitted||permission.hidden)return;
  const req=analysis=new AbortController();
  const timer=setTimeout(()=>req.abort(),45000);
  analyze.disabled=save.disabled=add.disabled=container.inert=usuals.inert=suggestions.inert=true;
  check.textContent='Identificando alimentos…';status.textContent='';
  try{
   const {items}=await vision.analyze(photoCopy(preview.querySelector('img')),req.signal);
   if(req!==analysis)return;
   if(!Array.isArray(items)||items.some(x=>!Number.isFinite(x?.fiber)||!['alta','média','baixa'].includes(x.confidence)))throw Error();
   if(!items.length){check.textContent='Não identifiquei alimentos. Tente outra foto ou preencha abaixo.';return;}
   mealDraft(items);
   const existing=[...container.children].filter(r=>!empty(r));
   if(container.children.length+Math.max(0,items.length-(container.children.length-existing.length))>40){check.textContent='Não cabem todos os itens. Revise a lista antes de continuar.';return;}
   suggestions.replaceChildren();permission.hidden=true;
   find('[data-setup]').hidden=true;
   check.textContent='Confira as porções, o óleo e o molho.'+(existing.length?' Mantive os itens que você preencheu. Confira se há repetidos.':'');
   add.disabled=false;
   for(const item of items)include(item,'ia');
   check.scrollIntoView({block:'start'});
  }catch{if(req===analysis)check.textContent='A análise não foi concluída. Confira a conexão ou preencha à mão.';}
  finally{
   clearTimeout(timer);
   if(req===analysis){
    analysis=null;analyze.disabled=save.disabled=container.inert=usuals.inert=suggestions.inert=false;
    renumber();
   }
  }
 };
 function showSuggestions(img){
  const candidates=suggestFromPhoto(img);
  const note=document.createElement('p');
  note.textContent=(candidates.length?'Sugestões por cor e textura. Confira o alimento e ajuste a porção de referência. ':'Sem sugestão local. ')+
   'A foto não mede o peso, o óleo nem o molho.';
  suggestions.append(note);
  for(const item of candidates){
   const button=document.createElement('button'),values=document.createElement('span');
   button.type='button';button.dataset.suggest=item.id;
   button.textContent='+ '+item.name;
   values.textContent=`${item.grams} g · ${summary(item)}`;
   button.append(values);
   button.onclick=()=>{
    const row=include({...item,food:item.name,fiber:fiberEstimate(item.id,item.grams)},'local');
    if(!row)return;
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
  img.onload=()=>{if(url===source){photoUsed=true;status.textContent='';showSuggestions(img);checkAI();}};
  img.onerror=()=>{if(url===source){releasePhoto();status.textContent='Não foi possível abrir a foto. Você pode continuar sem ela.';}};
  preview.append(img);find('[data-remove-photo]').hidden=false;img.src=source;
 });
 find('[data-remove-photo]').onclick=releasePhoto;
 add.onclick=()=>addRow().scrollIntoView({block:'start'});
 const detach=fitToScreen(dialog);
 // The application may dismiss on sign-out even during an outstanding write.
 function close(){
  if(!dialog.isConnected)return;
  disposeCode?.();detach();releasePhoto();dialog.close();dialog.remove();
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
  if(busy||analysis||event.submitter!==save)return;
  if(url&&!photoUsed){status.textContent='Aguarde a foto abrir ou remova a foto.';return;}
  try{
   submitted??={entry_id:crypto.randomUUID(),slot,shortcut:pin.checked?(title.value.trim()||slots[slot]):null,...mealDraft(readRows(),{photoUsed})};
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
 function cancelSwap(){
  replacing=null;find('[data-cancel-swap]').hidden=true;
  find('[data-food-query]').placeholder='Buscar outro alimento';
 }
 if(fastIndex){
  const cart=find('[data-cart]'),scroller=find('.meal-scroll'),search=find('.mealFast'),q=find('[data-food-query]');
  const code=find('[data-code-panel]'),toggle=find('[data-code-toggle]');
  const cancel=document.createElement('button');
  cancel.type='button';cancel.textContent='Cancelar troca';cancel.hidden=true;cancel.dataset.cancelSwap='';
  cancel.onclick=cancelSwap;
  search.after(cancel);
  scroller.prepend(find('[data-slot]'));
  cart.append(container,favorite);
  chooseSlot(slot);
  for(const b of dialog.querySelectorAll('[data-slot-pick]'))b.onclick=()=>{if(busy||submitted)return;explicitSlot=true;chooseSlot(b.dataset.slotPick);};
  function showCode(show){
    code.hidden=!show;toggle.setAttribute('aria-expanded',String(show));
    if(show){
      disposeCode=mountBarcode(code,item=>{showCode(false);pick({item});});
      code.scrollIntoView({block:'nearest'});
    }else{disposeCode?.();disposeCode=null;}
  }
  toggle.onclick=()=>showCode(code.hidden);
  function pick({item,combo,manual}){
   if(busy||analysis||submitted)return;
   if(combo){
     if(container.children.length||combo.items.length>40)return;
     if(!explicitSlot)chooseSlot(combo.slot);
     for(const i of combo.items)include(i,'quick');
   }else if(item){
     if(replacing?.isConnected)replacing.setItem(item,'quick');
     else include(item,'quick');
   }else if(manual&&!add.disabled){
     const row=addRow();
     row.querySelector('[name=food]').value=manual;
     row.scrollIntoView({block:'start'});return;
   }
   cancelSwap();
   scroller.scrollTop=0;
  }
  populateQuick(search,fastIndex,pick);
  loadedIndex?.then(index=>{if(index&&dialog.isConnected&&!submitted)populateQuick(search,index,pick);});
  if(initial)pick(initial);
  renumber();
  if(!initial)q.placeholder='Buscar alimento, ex. arroz';
  if(capture){search.before(find('.mfTools'),code,find('[data-origin]'),preview,find('[data-remove-photo]'),panel,suggestions);}
 }else addRow();
 document.body.append(dialog);dialog.showModal();
 if(fastIndex&&!initial&&!capture)find('[data-food-query]').focus({preventScroll:true});
 return {dialog,close};
}
