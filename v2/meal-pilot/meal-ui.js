import {isMl,renderPortions} from './food-portions.js';
import {openQuickFood} from './quick-food.js';
import {startMealCamera} from './quick-camera.js';
import {foodOptions,foodQuestion,personalPortions,photoSizes} from './meal-photo-review.js';
import {portionHistory,resizePortion} from './meal-portions.js';
import {photoCopy} from './meal-api.js';
import {catalog,estimate,fiberEstimate,mealDraft,nutrients,reference,mealDay,mealTime,mealWhen} from './meal-model.js';
import {suggestFromPhoto} from './meal-vision.js';

import {quickMarkup,populateQuick,localSlot,slots,shortcutFood,mealDateFields} from './meal-fast.js';
import {mountBarcode} from './meal-barcode.js';

const labels={kcal:'Calorias (kcal)',protein:'Proteína (g)',carbs:'Carboidratos (g)',fat:'Gorduras (g)',fiber:'Fibra (g)'};
const fields=[...nutrients,'fiber'];
const photoLabels={3:'Arroz branco',1:'Arroz integral',561:'Feijão carioca',328:'Carne de panela (acém)',410:'Frango grelhado',64:'Abóbora cabotiá',109:'Cenoura',147:'Quiabo cru',116:'Couve refogada',149:'Repolho cru',77:'Alface',157:'Tomate'};
const decimal=value=>value.trim().replace(',','.');
const format=value=>value.toLocaleString('pt-BR',{maximumFractionDigits:1});
const summary=t=>`${format(t.kcal)} kcal · P ${format(t.protein)} g · C ${format(t.carbs)} g · G ${format(t.fat)} g`+(Number.isFinite(t.fiber)?` · Fibra ${format(t.fiber)} g`:" · Fibra —");

// Use only our own explanations. Never display raw provider errors, tokens or
// the file name. Availability checks send no image, unlike an analysis.
const photoMessages={
 not_configured:'IA desativada. Falta a chave gratuita do Groq.',
 provider_key:'O Groq recusou a chave. Confira a configuração.',
 provider_quota:'Cota gratuita esgotada. Continue pela busca sem perder os itens.',
 rate_limited:'Limite de solicitações do Groq Free atingido. Use a busca ou tente mais tarde.',
 session:'A sessão expirou. Entre de novo para usar a IA.',
 unauthorized:'A sessão não foi reconhecida. Entre de novo para usar a IA.',
 auth_unavailable:'Não foi possível verificar sua sessão. Tente de novo em instantes.',
 consent_required:'Para enviar a foto, autorize a análise no botão abaixo.',
 image:'Não foi possível preparar a foto. Tente uma imagem menor em JPEG ou PNG.',
 invalid_image:'A imagem não pôde ser lida. Escolha outra foto em JPEG ou PNG.',
 too_large:'A imagem é muito grande. Escolha uma foto menor.',
 invalid_estimate:'A IA devolveu porções ou nutrientes incompletos. Nada foi adicionado.',
 invalid_response:'A resposta da IA não pôde ser lida. Nada foi adicionado.',
 provider_error:'O Groq não conseguiu analisar a foto. Use a busca ou tente mais tarde.',
 provider_model:'O modelo de visão do Groq está indisponível. Continue pela busca.',
 provider_timeout:'O Groq demorou demais para responder. Nada foi adicionado.',
 cancelled:'A análise foi interrompida. Nada foi adicionado.',
 offline:'Sem conexão com a internet. Confira a rede e tente de novo.',
 timeout:'O tempo da análise acabou. Nada foi adicionado.'
};
// A timed-out transport may ignore abort or deliver a result later. Unblock
// the draft at the deadline and let only the active request populate it.
async function photoRequest(controller,ms,send){
 let timer;
 const deadline=new Promise((_,reject)=>{
  timer=setTimeout(()=>{reject({code:'timeout'});controller.abort();},ms);
 });
 try{return await Promise.race([send(controller.signal),deadline]);}
 finally{clearTimeout(timer);}
}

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
.ltsMealPilot [data-review] {display:grid;gap:6px;color:#345650;font-size:13px}
.ltsMealPilot [data-review] [role=group]{display:flex;gap:5px}
body dialog.ltsMealPilot [data-review] button{flex:1;min-height:44px;border-radius:11px;padding:6px 2px;font-size:14px;background:#f1f6f5!important;color:#125f55!important;border:1px solid #d4e6e2!important}
body dialog.ltsMealPilot [data-photo-item] [data-usual][aria-pressed=true],body dialog.ltsMealPilot [data-review] button[aria-pressed=true]{background:#006d61!important;color:white!important;border-color:#006d61!important}
.ltsMealPilot [data-review] small{font-size:12px}
.ltsMealPilot [data-review] [data-range]{font-weight:600}
.ltsMealPilot [data-photo-item]>.meal-pair>label:first-child{display:flex;flex-shrink:1;align-items:center;gap:8px}
.ltsMealPilot [data-photo-item]>.meal-pair>label:first-child input{width:84px;flex:1;text-align:center}
.ltsMealPilot [data-photo-item]>.meal-pair:has(label[hidden]){display:flex;align-items:center;justify-content:space-between}
.ltsMealPilot [data-photo-item] [data-usual]{font-size:14px;min-height:44px;padding:3px 6px}
.ltsMealPilot [data-photo-item]>.meal-pair:not(:has(label[hidden]))>label:first-child{display:block}
.ltsMealPilot [data-photo-item]>.meal-pair:not(:has(label[hidden]))>label:first-child input{width:100%}
.ltsMealPilot [data-check]:empty{display:none}
body dialog.ltsMealPilot [data-configure]{border:0;background:none;padding:0;font-size:14px;text-align:left}
body dialog.ltsMealPilot [data-analyze]{background:var(--hs-accent,#006d61)!important;color:white!important;border:0}
body dialog.ltsMealPilot [data-key] code{border-radius:10px;background:#eef6f4;padding:9px;color:#234948;font-size:13px}
body dialog.ltsMealPilot [data-copy-name]{font-size:14px;margin-top:5px}
body dialog.ltsMealPilot [data-check]{font-weight:550;color:var(--hs-ink,#253e41)!important;font-size:14px;line-height:1.45}
.ltsMealPilot [data-photo-actions]{display:flex;flex-wrap:wrap;gap:6px}
.ltsMealPilot [data-photo-actions] button{font-size:14px;flex:1;padding:7px 6px}
body dialog.ltsMealPilot [data-photo-actions] [data-photo-manual]{background:var(--hs-accent,#006d61)!important;color:#fff!important;border-color:transparent!important}
.ltsMealPilot [data-photo-row]{display:flex;gap:12px;align-items:center}
.ltsMealPilot [data-preview]{flex:1}
body dialog.ltsMealPilot [data-photo-row] [data-remove-photo]{font-size:13px;min-height:44px;background:none!important;border:none;padding:4px}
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
.ltsMealPilot .mealMatches{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.ltsMealPilot .mealMatches button[data-suggest]{display:inline-flex;align-items:center;min-height:44px;width:auto;margin:0;padding:8px 10px;font-size:14px;font-weight:550}
.ltsMealPilot .mealMatches button[data-suggest]:disabled{opacity:1;background:#007368;color:#fff}
.ltsMealPilot [data-review-photo]{width:100%;margin:4px 0 12px}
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

// The camera shutter and gallery explicitly describe automatic analysis.
// The manual editor keeps its separate opt-in and never sends a preview.
export function openMealPilot({onConfirm,history=[],vision=null,fastIndex=null,initial=null,loadedIndex=null,capture=false,initialSlot=null,quickPhoto=false,quickCode=false,initialImage=null,initialDate=mealDay(),indexForDay=null,library=null,onCreate=null,initialQuery=''}){
 const recent=portionHistory(history),usualGrams=personalPortions(history);
 const dialog=document.createElement('dialog');
 dialog.className='ltsMealPilot'+(fastIndex?' mfEditor':'');
 dialog.setAttribute('aria-label','Registrar refeição');
 dialog.innerHTML=`<style>${styles}</style><form autocomplete="off">
  <header>
   <h2>Registrar refeição</h2><button type="button" data-close aria-label="Fechar">×</button>
   ${fastIndex?`<div class="mealDestination">
     <div class="mealDestinationLabel">Refeição <span data-slot-hint></span></div>
     <div data-slot role="group" aria-label="Refeição">${Object.entries(slots).map(([key,label])=>'<button type="button" data-slot-pick="'+key+'">'+label+'</button>').join('')}</div>
   </div>`:''}
  </header>
  <div class="meal-scroll">
   ${mealDateFields}
   ${fastIndex?quickMarkup(true)+'<div data-cart></div>':''}
   <div class="meal-pair mfTools" ${fastIndex?'hidden':''}>
    <label class="meal-file">Tirar foto<input type="file" accept="image/*" capture="environment" data-photo="camera"></label>
    <label class="meal-file">Escolher foto<input type="file" accept="image/*" data-photo="gallery"></label>
   </div>
   <div data-origin><p>${fastIndex?'Foto envia a captura ao Groq. Imagem permite revisar antes do envio.':'Fotografe um prato por vez. A foto fica aqui até você autorizar o envio.'}</p>
    <button type="button" data-configure ${vision?'':'hidden'}>Configurar IA gratuita</button>
   </div>
   <div data-photo-row><div data-preview></div><button hidden type="button" data-remove-photo>Remover foto</button></div>
   <div data-vision hidden>
    <button type="button" data-back-search>Voltar à busca</button>
    <p data-check role="status" aria-atomic="true"></p>
    <div data-permission hidden>
     <p>Ao analisar, você envia a foto reduzida ao Groq pelo Supabase. Use apenas uma conta Free sem pagamento.</p>
     <button type="button" data-analyze>Analisar com Groq Free</button>
    </div>
    <div data-photo-actions hidden>
     <button type="button" data-photo-manual>${fastIndex?'Buscar alimentos':'Preencher à mão'}</button>
     <button type="button" data-photo-retry data-recheck>Verificar chave</button>
    </div>
    <details data-setup><summary>Ativação e privacidade</summary>
     <div data-key hidden>
      <p>1. Crie uma <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer">chave no Groq Free</a> sem cadastrar cartão. Ative <a href="https://console.groq.com/settings/data-controls" target="_blank" rel="noopener noreferrer">Zero Data Retention</a>.</p>
      <p>2. Nos <a href="https://supabase.com/dashboard/project/plztdqyuqcjohiimudnr/functions/secrets" target="_blank" rel="noopener noreferrer">segredos do Supabase</a>, use este nome e cole a chave somente no campo de valor.</p>
      <code></code><button type="button" data-copy-name>Copiar nome</button>
      <p>3. Salve e volte para verificar a configuração. O app detecta a chave, mas não consulta o plano do Groq. Mantenha a conta no Free.</p>
     </div>
     <p>O modelo Qwen 3.8 27B recebe só a imagem reduzida, sem localização ou diário. Evite rostos e documentos. O LTS não guarda a foto.</p>
     <p>O Groq não treina com a foto sem permissão. Sem retenção zero, pode guardar registros de falhas e abuso por até 30 dias. Ao atingir a cota, use a busca manual.</p>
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
    <p>“Sua porção” usa a mediana de até nove porções confirmadas no seu diário. Damos preferência à mesma refeição. Seu histórico fica fora da análise do Groq.</p>
    <p>P, M e G são opções de ajuste ao redor da estimativa visual. A faixa é aproximada. Digite o peso se souber.</p>
    <p>Nas trocas de carne, usamos valores aproximados da TACO e da TBCA/USP. O corte e o preparo podem mudar os nutrientes.</p>
    <p>As bebidas da TBCA usam medidas caseiras aproximadas. As vitaminas de leite integral variam com as frutas e o açúcar. A mista leva banana, mamão e maçã. As bebidas da TACO usam a aproximação de 100 g para 100 ml. Confira o rótulo.</p>
    <p>As calorias e os nutrientes variam com a porção em gramas ou ml. Ajuste os campos pelo rótulo ou inclua o óleo e o molho como outros alimentos.</p>
    <a target="_blank" rel="noopener noreferrer" href="${reference}">Tabela TACO da Unicamp, 4ª edição</a></details>
  </div>
  <footer class="meal-confirm">
   <p data-totals role="status"></p><p data-status role="alert"></p>
   <button type="submit">Confirmar refeição</button>
  </footer></form>`;
 const find=selector=>dialog.querySelector(selector);
 const date=find('[data-meal-date]'),time=find('[data-meal-time]');
 date.max=mealDay();
 date.value=initialDate;
 time.value=date.value===date.max?mealTime(new Date()):'';
 let chosenTime=false;
 time.oninput=()=>{chosenTime=true;};
 date.onchange=()=>{
  if(!chosenTime)time.value=date.value===date.max?mealTime(new Date()):'';
 };
 const form=find('form'),container=find('[data-items]'),status=find('[data-status]'),preview=find('[data-preview]');
 const suggestions=find('[data-suggestions]'),save=find('[type=submit]'),add=find('[data-add]');
 const pin=find('[data-pin]'),title=find('[data-pin-name]'),favorite=find('[data-favorite]');
 let explicitSlot=Object.hasOwn(slots,initialSlot);
 let slot=explicitSlot?initialSlot:fastIndex?.next||localSlot(),disposeCode=null,replacing=null;
 function chooseSlot(value){
  if(!Object.hasOwn(slots,value))return;
  slot=value;
  for(const row of container.children)row.updateUsual?.();
  updateHeading();
  title.placeholder='Nome, ex. '+slots[slot];
  find('[data-slot-hint]').textContent=explicitSlot?'Toque para mudar':'Sugestão · toque para mudar';
  for(const b of dialog.querySelectorAll('[data-slot-pick]'))b.setAttribute('aria-pressed',String(b.dataset.slotPick===slot));
 }
 pin.onchange=()=>{title.hidden=!pin.checked;if(pin.checked)title.focus();};
 let url=null,photoUsed=false,busy=false,submitted=null,analysis=null,checking=null,decodeTimer;
 let disposeCamera,openCamera,openScanner,instant=false;
 const scroll=find('.meal-scroll');
 function updateHeading(){
  if(fastIndex)find('header h2').textContent=dialog.dataset.snapStage==='review'?'Confira a refeição':
   !url&&!container.children.length?'Buscar alimento':'Registrar refeição';
 }
 function captureBusy(value){
  for(const button of dialog.querySelectorAll('.mfCapture button'))button.disabled=value||busy||!!submitted;
 }
 function setStage(stage){
  if(stage)dialog.dataset.snapStage=stage;
  else delete dialog.dataset.snapStage;
  updateHeading();
  scroll.scrollTop=0;
 }
 function showReview(){
  setStage('review');
  check.textContent='Porções estimadas. Toque no item para ajustar.';
  find('.mealWhen').after(panel,find('[data-cart]'),find('.mealFast'),find('[data-cancel-swap]'));
  scroll.scrollTop=0;
 }

 const panel=find('[data-vision]'),check=find('[data-check]'),permission=find('[data-permission]');
 const analyze=find('[data-analyze]'),key=find('[data-key]'),usuals=find('[data-usuals]');
 const photoActions=find('[data-photo-actions]'),retry=find('[data-photo-retry]'),setup=find('[data-setup]');
 const copyName=find('[data-copy-name]'),configure=find('[data-configure]');
 configure.onclick=()=>{
  if(analysis||busy||checking||submitted||url)return;
  photoFirst();setup.open=true;setup.hidden=false;
  checkAI();
 };
 copyName.onclick=async()=>{
  const code=key.querySelector('code');
  if(!code.textContent||key.hidden)return;
  try{
   await navigator.clipboard.writeText(code.textContent);
   copyName.textContent='Nome copiado';
  }catch{
   const range=document.createRange(),selection=window.getSelection();
   range.selectNodeContents(code);selection?.removeAllRanges();selection?.addRange(range);
   copyName.textContent='Selecione o nome e copie';
  }
 };
 function photoFirst(){
  // Both "+ Refeição" and "Mais opções" must put the review rows below
  // their status. Otherwise a successful analysis can scroll past the items.
  const search=find('.mealFast');
  if(search&&search.previousElementSibling!==suggestions)
   search.before(find('[data-origin]'),find('[data-photo-row]'),panel,suggestions);
 }
 function photoMessage(message,action=''){
  panel.hidden=false;
  check.textContent=message;
  photoActions.hidden=!action;
  if(instant&&action)setStage('error');
  retry.hidden=action!=='check'&&action!=='choose';
  retry.textContent=action==='choose'?'Escolher outra foto':'Verificar chave';
  retry.onclick=action==='choose'?()=>find('[data-photo=gallery]').click():checkAI;
 }
 function showPhotoError(err,stage){
  const code=err?.code;
  const checkingStatus=stage==='status';
  const message=checkingStatus&&code==='timeout'?'A verificação da IA demorou demais.':
    checkingStatus&&['invalid_response','unavailable'].includes(code)?'Não foi possível verificar se a IA está ativa.':
    photoMessages[code]||(checkingStatus?'Não foi possível conectar à IA.':'A análise não foi concluída. Confira a conexão.');
  const choose=['image','invalid_image','too_large'].includes(code);
  const exhausted=['provider_quota','rate_limited'].includes(code);
  const recheck=checkingStatus||['session','unauthorized','auth_unavailable','not_configured','provider_key','provider_model'].includes(code);
  permission.hidden=choose||recheck||exhausted;
  if(code==='provider_key'&&key.querySelector('code').textContent)key.hidden=false;
  analyze.textContent='Tentar de novo com Groq Free';
  photoMessage(message+(checkingStatus&&photoUsed?' A foto ficou no aparelho.':''),choose?'choose':recheck?'check':'manual');
 }
 function returnToSearch(){
  const query=find('[data-food-query]');
  if(query){
   // Keep the live search, existing quantities and meal slot together even
   // when the editor was opened from the photo-first shortcut.
   find('.mealWhen').after(find('.mealFast'),find('[data-cancel-swap]'),find('[data-cart]'));
   query.focus({preventScroll:true});
   scroll.scrollTop=0;
   return;
  }
  const row=[...container.children].find(empty)||(!add.disabled&&addRow());
  if(row){row.querySelector('[name=food]').focus();row.scrollIntoView({block:'start'});}
  else status.textContent='Limite de 40 alimentos por refeição.';
 }
 find('[data-photo-manual]').onclick=()=>{
  if(busy||submitted||analysis)return;
  if(instant)releasePhoto();
  returnToSearch();
 };
 find('[data-back-search]').onclick=()=>{releasePhoto();returnToSearch();};
 function releasePhoto(){
  clearTimeout(decodeTimer);
  checking?.abort();checking=null;
  analysis?.abort();analysis=null;
  panel.hidden=permission.hidden=key.hidden=photoActions.hidden=true;
  find('[data-origin]').hidden=false;
  check.textContent='';key.querySelector('code').textContent='';
  if(!busy&&!submitted){save.disabled=!container.children.length;container.inert=usuals.inert=suggestions.inert=false;add.disabled=container.children.length>=40;}
  analyze.disabled=false;analyze.textContent='Analisar com Groq Free';setup.hidden=setup.open=false;
  if(url)URL.revokeObjectURL(url);
  url=null;photoUsed=false;instant=false;setStage('');
  captureBusy(false);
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
  const pending=[...container.children].some(row=>row.pendingReview?.());
  if(!submitted)save.textContent=pending?'Revisar alimentos':instant?'Confirmar e salvar':'Confirmar refeição';
  for(const row of container.children)row.snapUpdate?.();
  try{
   if(!container.children.length&&fastIndex){target.textContent='Escolha um alimento ou uma refeição.';target.removeAttribute('data-projection');return;}
   const draft=mealDraft(readRows(),{photoUsed}),t=draft.totals;
   const fromLabel=draft.items.some(item=>item.barcode);
   const amount=document.createElement('b'),details=document.createElement('span');
   amount.textContent=(pending?'Estimativa · ':'')+format(Math.round(t.kcal))+' kcal';
   for(const [k,label] of Object.entries({protein:'Proteína',carbs:'Carboidratos',fat:'Gordura',fiber:'Fibra'})){
    const group=document.createElement('small'),v=document.createElement('em');
    v.textContent=t[k]==null?'—':fromLabel?format(t[k])+' g':t[k]>0&&t[k]<1?'<1 g':format(Math.round(t[k]))+' g';
    group.textContent=label;group.append(v);details.append(group);
   }
   target.replaceChildren(amount,details);target.setAttribute('data-projection','');
  }catch{target.removeAttribute('data-projection');target.textContent='Complete os alimentos para ver o total.';}
 }
 function renumber(){
  updateHeading();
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
   <div data-review hidden>
    <div data-kinds role="group" aria-label="Qual alimento?"></div>
    <small data-food-source hidden></small>
    <span data-range></span>
    <div data-sizes role="group" aria-label="Qual foi a porção?"></div>
   </div>
   <div class="meal-pair">${numberField('grams','Porção (g)')}${numberField('unitCount','Unidades')}</div>
   <div data-food-portions hidden></div>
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
  let base=null,updatePortions;
  const review=el('[data-review]'),sizes=el('[data-sizes]'),kinds=el('[data-kinds]'),ref=el('[data-food-source]');
  function resetReview(){
   updatePortions=null;el('[data-food-portions]').hidden=true;
   review.hidden=usual.hidden=ref.hidden=true;
   more.before(usual);
   row.removeAttribute('data-photo-item');
   row.removeAttribute('data-snap-open');
   el('[data-snap-edit]')?.remove();row.snapUpdate=null;
   kinds.replaceChildren();sizes.replaceChildren();
   row.updateUsual=row.pendingReview=row.reviewWeight=null;
   usual.onclick=null;usual.removeAttribute('aria-pressed');
  }
  function startReview(item){
   const options=foodOptions(item),needsSize=item.confidence!=='alta'||options.length>0;
   // In the direct flow the user can confirm all *displayed* model
   // suggestions together. Never resolve a generic cut or sausage for them.
   // Another image can switch the dialog mode. Each existing row keeps
   // its own portion checks and its own expand/collapse behavior.
   const quickCapture=instant;
   const named=quickCapture?foodQuestion(item.food)?.guess:null;
   let chosen=named,reviewed=!needsSize;
   row.setAttribute('data-photo-item','');
   review.hidden=!needsSize;
   kinds.hidden=!options.length;
   if(options.length)confidence.textContent='Qual é o alimento? · Confiança '+item.confidence;
   units.parentElement.hidden=!item.unitCount;
   const g=()=>Number(decimal(grams.value));
   function mark(){
    usual.setAttribute('aria-pressed',String(reviewed&&!usual.hidden&&g()===Number(usual.value)));
    for(const b of sizes.children)b.setAttribute('aria-pressed',String(reviewed&&g()===Number(b.value)));
    for(const b of kinds.children)b.setAttribute('aria-pressed',String(chosen===b.dataset.kind));
    status.textContent='';
   }
   row.pendingReview=()=>options.length&&!chosen?'food':!quickCapture&&!reviewed?'grams':null;
   if(quickCapture){
    const edit=document.createElement('button');
    edit.type='button';edit.dataset.snapEdit='';
    edit.innerHTML='<span><b></b><small></small></span><span class="snapQty"></span><svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m5 8 5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const expand=open=>{
     row.toggleAttribute('data-snap-open',open);
     edit.setAttribute('aria-expanded',String(open));
    };
    row.snapUpdate=()=>{
     const unsure=options.length&&!chosen;
     edit.querySelector('b').textContent=input('food').value;
     edit.querySelector('small').textContent=unsure?'Escolha o tipo de carne':
       chosen&&chosen!==named?'Tipo ajustado':('Confiança '+item.confidence);
     edit.toggleAttribute('data-attention',!!unsure||item.confidence==='baixa');
     edit.querySelector('.snapQty').textContent=g()>0?format(g())+' g':'Ajustar';
    };
    row.prepend(edit);expand(!!row.pendingReview());
    edit.onclick=()=>expand(!row.hasAttribute('data-snap-open'));
    row.addEventListener('invalid',()=>expand(true),true);
   }
   row.reviewWeight=()=>{reviewed=g()>0;mark();};
   function chooseWeight(amount){
    grams.value=amount;
    grams.dispatchEvent(new Event('input',{bubbles:true}));
   }
   row.updateUsual=()=>{
    if(units.parentElement.hidden)grams.parentElement.parentElement.append(usual);
    else more.before(usual);
    const amount=usualGrams(input('food').value,slot);
    usual.hidden=!amount||!resizePortion(base,amount);
    usual.textContent=usual.hidden?'':'Sua porção · '+format(amount)+' g';
    usual.value=amount??'';
    usual.setAttribute('aria-pressed',String(reviewed&&!usual.hidden&&g()===amount));
    usual.onclick=()=>chooseWeight(amount);
   };
   for(const option of options){
    const b=document.createElement('button');
    b.type='button';b.dataset.kind=option.key;b.textContent=option.label;
    b.onclick=()=>{
     if(chosen===option.key)return;
     const weight=g()||item.grams;
     const next=resizePortion(option.base,weight);
     if(!next){status.textContent='Confira o peso antes de trocar o alimento.';return;}
     chosen=option.key;
     base=option.base;
     input('food').value=next.food;grams.value=next.grams;
     units.value=next.unitCount??'';units.parentElement.hidden=!next.unitCount;
     fill(next);ref.textContent=option.source||'';ref.hidden=!option.source;
     confidence.textContent='Alimento conferido · Porção estimada';
     mark();row.updateUsual();renumber();updateMore();
    };
    kinds.append(b);
   }
   if(needsSize){
    const weights=photoSizes(item);
    el('[data-range]').textContent='Qual foi a porção? '+format(weights[0])+'–'+format(weights[2])+' g';
    for(const [i,amount] of weights.entries()){
     const b=document.createElement('button');
     b.type='button';b.dataset.size='PMG'[i];b.value=amount;
     b.textContent=b.dataset.size+' · '+format(amount)+' g';
     b.disabled=!resizePortion(item,amount)||i!==1&&amount===weights[1];
     b.onclick=()=>chooseWeight(amount);
     sizes.append(b);
    }
   }
   mark();row.updateUsual();
  }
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
   resetReview();
   row.resetPhotoChip?.();row.resetPhotoChip=null;
   base=item;select.value=item.id||'current';
   const compact=['ia','history','quick','local-choice'].includes(mode);
   input('food').readOnly=compact;
   row.meta={unitOnly:!!item.unitOnly,unitLabel:item.unitLabel,barcode:item.barcode};
   input('food').value=item.food;grams.value=item.grams??'';units.value=item.unitCount??'';
   grams.required=!item.unitOnly;grams.parentElement.hidden=!!item.unitOnly;
   units.required=!!item.unitOnly;units.parentElement.firstChild.textContent=isMl(item)?'Porção (ml)':item.unitLabel||'Unidades';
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
     mode==='history'?'Da sua lista · Confira a porção':mode==='local'?'Sugestão por cor · Confiança baixa':mode==='local-choice'?'Porção inicial da tabela. Ajuste a quantidade.':'Porção da tabela';
   if(mode==='quick'&&item.barcode){
     confidence.hidden=false;
     confidence.textContent=(item.barcodeOrigin||(item.source==='Pessoal'?'Meus alimentos':item.source==='LTS'?'Histórico':'Open Food Facts'))+' · '+item.barcode+' · Confira o rótulo';
   }
   if(mode==='quick'){
    updatePortions=renderPortions(el('[data-food-portions]'),item,isMl(item)?units:grams);
   }
   if(mode==='ia')startReview(item);
   totals();
  }
  row.setItem=setItem;
  swap.onclick=()=>{
   if(fastIndex&&(row.hasAttribute('data-quick-row')||row.snapUpdate)){
    find('[data-bar-more]')?.click();
    replacing=row;
    const q=find('[data-food-query]');
    q.placeholder='Trocar '+input('food').value;
    find('.meal-scroll').scrollTop=0;q.focus();q.scrollIntoView({block:'center'});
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
   resetReview();row.removeAttribute('data-compact');el('[data-name]').hidden=false;renumber();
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
  units.onchange=()=>{if(!base?.unitCount)anchor();};
  units.onblur=()=>{if(!units.value&&!base?.unitOnly)anchor();};
  input('food').oninput=()=>{
   usual.hidden=true;confidence.hidden=!base;
   if(base)confidence.textContent='Nome editado. Confira se os nutrientes ainda correspondem ao alimento.';
   if(row.hasAttribute('data-compact'))showNumbers(true);
  };
  row.querySelector('[data-delete]').onclick=()=>{
   row.resetPhotoChip?.();
   row.remove();
   if(!container.children.length)find('[data-bar-more]')?.click();
   if(replacing===row)cancelSwap();
   if(!container.children.length&&!fastIndex)addRow();
   renumber();
  };
  row.addEventListener('input',event=>{
   if(event.target===grams||event.target===units&&base?.unitCount&&Number(decimal(units.value))>0)row.reviewWeight?.();
   updatePortions?.();status.textContent='';updateMore();totals();
  });
  container.append(row);renumber();return row;
 }
 function include(item,mode){
  let row=[...container.children].find(empty);
  if(!row&&add.disabled){status.textContent='Limite de 40 alimentos por refeição.';return;}
  row??=addRow();
  row.setItem(item,mode);
  return row;
 }
 const shown=new Set();
 for(const item of recent){
  if(shown.size>=8)break;
  const key=shortcutFood(item.food);
  if(shown.has(key))continue;
  shown.add(key);
  usuals.hidden=false;
  const chip=document.createElement('button'),size=document.createElement('small');
  chip.type='button';chip.dataset.usualKey=key;chip.textContent='+ '+item.food;
  size.textContent=format(item.grams)+' g · '+format(item.kcal)+' kcal';
  chip.append(size);chip.onclick=()=>include(item,'history')?.scrollIntoView({block:'start'});
  find('[data-recent]').append(chip);
 }
 async function checkAI(auto=false){
  if(analysis||busy||submitted||(!photoUsed&&url))return;
  if(!vision){
   setup.hidden=true;
   photoMessage('Não foi possível acessar a IA. A foto ficou no aparelho.','manual');
   return;
  }
  checking?.abort();
  const req=checking=new AbortController();
  captureBusy(true);
  permission.hidden=key.hidden=true;
  analyze.textContent='Analisar com Groq Free';
  photoMessage('Verificando a chave do Groq…');
  try{
   const info=await photoRequest(req,9000,signal=>vision.status(signal));
   if(req!==checking)return;
   if(typeof info?.configured!=='boolean')throw Error();
   if(!/^LTS_MEAL_GROQ_FREE_[a-f0-9]{32}$/.test(info.secretName))throw Error();
   key.querySelector('code').textContent=info.secretName;
   copyName.textContent='Copiar nome';
   if(info.configured){
    permission.hidden=!photoUsed;
    setup.open=false;
    photoMessage(photoUsed?'':'Chave encontrada. Escolha uma foto para analisar.');
    return;
   }
   key.hidden=false;
   showPhotoError({code:info.invalidKey?'provider_key':'not_configured'},'status');
  }catch(error){if(req===checking)showPhotoError(error,'status');}
  finally{
   if(req===checking){
    checking=null;
    captureBusy(false);
    if(auto===true&&instant&&photoUsed&&!permission.hidden)void runAnalysis();
   }
  }
 }
 analyze.onclick=()=>runAnalysis();
 async function runAnalysis(){
  if(!photoUsed||!vision||analysis||checking||busy||submitted||permission.hidden)return;
  photoFirst();
  const req=analysis=new AbortController();
  captureBusy(true);
  if(instant)setStage('loading');
  analyze.disabled=save.disabled=add.disabled=container.inert=usuals.inert=suggestions.inert=true;
  setup.open=false;photoMessage('Identificando alimentos…');status.textContent='';
  try{
   let image;
   try{image=photoCopy(preview.querySelector('img'));}
   catch{throw {code:'image'};}
   const response=await photoRequest(req,45000,signal=>vision.analyze(image,signal));
   if(req!==analysis)return;
   const items=response?.items;
   if(!Array.isArray(items)||items.some(x=>!Number.isFinite(x?.fiber)||!['alta','média','baixa'].includes(x.confidence)))throw {code:'invalid_response'};
   if(!items.length){
    permission.hidden=true;
    photoMessage('Não identifiquei alimentos. Tente uma foto com o prato inteiro e boa luz.','choose');
    return;
   }
   try{mealDraft(items);}catch{throw {code:'invalid_estimate'};}
   const existing=[...container.children].filter(r=>!empty(r));
   if(container.children.length+Math.max(0,items.length-(container.children.length-existing.length))>40){check.textContent='Não cabem todos os itens. Revise a lista antes de continuar.';return;}
   suggestions.replaceChildren();permission.hidden=true;
   setup.hidden=true;
   check.textContent='Confira os alimentos, as porções e o preparo.'+(existing.length?' Mantive os itens que você preencheu. Confira se há repetidos.':'');
   add.disabled=false;
   for(const item of items)include(item,'ia');
   if(instant)showReview();
  }catch(error){if(req===analysis)showPhotoError(error,'analysis');}
  finally{
   if(req===analysis){
    analysis=null;analyze.disabled=save.disabled=container.inert=usuals.inert=suggestions.inert=false;
    captureBusy(false);
    renumber();
    if(instant){
     if(dialog.dataset.snapStage!=='review')setStage('error');
     scroll.scrollTop=0;
    }else check.scrollIntoView({block:'start'});
   }
  }
 }
 function showSuggestions(img){
  const candidates=suggestFromPhoto(img);
  if(!candidates.length)return;
  const note=document.createElement('p');
  if(candidates[0].group){
   // Alternatives, never predictions of the preparation or of a serving.
   const menu=document.createElement('div'),review=document.createElement('button');
   menu.className='mealMatches';review.type='button';review.dataset.reviewPhoto='';
   review.textContent='Revisar porções';review.hidden=true;
   review.onclick=()=>container.scrollIntoView({block:'start'});
   note.textContent='O que tem no prato? As cores ajudam a filtrar opções. Toque só nos alimentos presentes e ajuste os 100 g iniciais.';
   suggestions.append(note,menu,review);
   for(const item of candidates){
    const b=document.createElement('button'),label=photoLabels[item.id.slice(5)]||item.name;
    b.type='button';b.dataset.suggest=item.id;b.textContent='+ '+label;
    b.onclick=()=>{
      const row=include({...item,food:item.name,fiber:fiberEstimate(item.id,item.grams)},'local-choice');
      if(!row)return;
      b.disabled=true;b.textContent='✓ '+label;review.hidden=false;
      row.resetPhotoChip=()=>{
        b.disabled=false;b.textContent='+ '+label;
        review.hidden=!menu.querySelector('button:disabled');
      };
    };
    menu.append(b);
   }
   return;
  }
  note.textContent='Sugestões sem IA, só pela aparência. Confira cada item. A foto não mede o peso, o óleo nem o molho.';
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
 function invalidPhoto(message){
  releasePhoto();
  setup.hidden=find('[data-origin]').hidden=true;
  photoMessage(message,'choose');
  panel.scrollIntoView({block:'nearest'});
 }
 for(const input of dialog.querySelectorAll('[data-photo]'))input.addEventListener('change',()=>{
  receivePhoto(input.files?.[0],instant&&dialog.dataset.snapStage==='error');
 });
 function receivePhoto(file,auto){
  if(!file||busy||submitted||!dialog.isConnected)return;
  releasePhoto();
  instant=auto;
  if(instant)setStage('loading');
  photoFirst();
  find('.meal-scroll').scrollTop=0;
  if(file.size>20*1024*1024)return invalidPhoto('A foto tem mais de 20 MB. Escolha uma menor.');
  // Some mobile pickers omit the MIME type. The actual image still has to
  // decode before it can be rendered on canvas or considered for analysis.
  const likelyImage=file.type.startsWith('image/')||(!file.type&&/\.(?:jpe?g|png|webp|heic|heif|avif)$/i.test(file.name));
  if(!file.size||!likelyImage||file.type==='image/svg+xml')return invalidPhoto('Escolha uma foto válida em JPEG ou PNG.');
  let source;
  try{source=URL.createObjectURL(file);}catch{return invalidPhoto('Não foi possível abrir a foto. Tente uma imagem em JPEG ou PNG.');}
  const img=document.createElement('img');
  url=source;updateHeading();img.alt='Foto da refeição para conferência';
  find('[data-origin]').hidden=true;
  photoMessage('Abrindo a foto…');
  decodeTimer=setTimeout(()=>{if(url===source&&!photoUsed)invalidPhoto('Demorou demais para abrir a foto. Tente uma imagem menor.');},15000);
  img.onload=()=>{
   if(url!==source)return;
   clearTimeout(decodeTimer);
   if(!img.naturalWidth||!img.naturalHeight)return invalidPhoto('A imagem não abriu. Tente uma foto em JPEG ou PNG.');
   photoUsed=true;status.textContent='';
   // A local suggestion failure must not prevent the independent IA check.
   void checkAI(instant);
   if(!instant)try{showSuggestions(img);}catch{suggestions.replaceChildren();}
   panel.scrollIntoView({block:'nearest'});
  };
  img.onerror=()=>{if(url===source)invalidPhoto('Não foi possível abrir a foto neste aparelho. Tente uma imagem em JPEG ou PNG.');};
  preview.append(img);find('[data-remove-photo]').hidden=false;img.src=source;
 }
 find('[data-remove-photo]').onclick=()=>{
  releasePhoto();
  if(fastIndex)returnToSearch();
 };
 add.onclick=()=>addRow().scrollIntoView({block:'start'});
 const detach=fitToScreen(dialog);
 // The application may dismiss on sign-out even during an outstanding write.
 function close(){
  if(!dialog.isConnected)return;
  dialog.quickCreator?.remove();disposeCamera?.();disposeCode?.();detach();releasePhoto();dialog.close();dialog.remove();
 }
 find('[data-close]').onclick=close;
 dialog.addEventListener('cancel',e=>{
  e.preventDefault();
  if(busy)return;
  const back=find('[data-snap-close],[data-barcode-close]')||find('[data-back-search]');
  if(back?.getClientRects().length)back.click();
  else close();
 });
 form.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&event.target.matches('input:not([type=file])')){
   event.preventDefault();event.target.blur();
  }
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy||analysis||checking||form.hidden||event.submitter!==save)return;
  const pending=[...container.children].find(row=>row.pendingReview?.());
  if(pending){
   const food=pending.pendingReview()==='food';
   const edit=pending.querySelector('[data-snap-edit]');
   if(edit&&!pending.hasAttribute('data-snap-open'))edit.click();
   status.textContent=food?'Escolha o alimento ou toque em Trocar.':'Toque em um tamanho ou digite o peso.';
   pending.scrollIntoView({block:'start'});
   pending.querySelector(food?'[data-kind]':'[data-size]')?.focus({preventScroll:true});
   return;
  }
  if(url&&!photoUsed){status.textContent='Aguarde a foto abrir ou remova a foto.';return;}
  try{
   submitted??={entry_id:crypto.randomUUID(),...mealWhen(date.value,time.value),slot,shortcut:pin.checked?(title.value.trim()||slots[slot]):null,...mealDraft(readRows(),{photoUsed:photoUsed||!!container.querySelector('[data-photo-item]')})};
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
  const toggle=find('[data-code-toggle]'),camera=find('[data-camera-toggle]'),gallery=find('[data-image-toggle]');
  openCamera=direct=>{
    if(busy||submitted||analysis||checking||disposeCode||disposeCamera)return;
    explicitSlot=true;
    if(!direct&&!navigator.mediaDevices?.getUserMedia){find('[data-photo=camera]').click();return;}
    // Hide the form, keeping the slot, query, edited portions and rows intact.
    const restore=()=>{
      disposeCamera?.();disposeCamera=null;
      dialog.setAttribute('aria-label','Registrar refeição');
      camera.focus({preventScroll:true});
    };
    dialog.setAttribute('aria-label','Foto da refeição');
    disposeCamera=startMealCamera(dialog,{
      close:direct?close:restore,
      manual:()=>{restore();q.focus({preventScroll:true});},
      receive:file=>{restore();receivePhoto(file,true);}
    });
  };
  camera.onclick=()=>openCamera(false);
  gallery.onclick=()=>{
    explicitSlot=true;
    find('[data-photo=gallery]').click();
  };
  const cancel=document.createElement('button');
  cancel.type='button';cancel.textContent='Cancelar troca';cancel.hidden=true;cancel.dataset.cancelSwap='';
  cancel.onclick=cancelSwap;
  search.after(cancel);
  // The destination lives in the fixed header. Reorder only the scrollable
  // content when switching between camera review, barcode and food search.
  cart.append(container,favorite);
  chooseSlot(slot);
  for(const b of dialog.querySelectorAll('[data-slot-pick]'))b.onclick=()=>{if(busy||submitted)return;explicitSlot=true;chooseSlot(b.dataset.slotPick);};
  function endScan(){
    disposeCode?.();disposeCode=null;
    dialog.setAttribute('aria-label','Registrar refeição');
  }
  openScanner=direct=>{
    if(disposeCode||disposeCamera||busy||analysis||checking||submitted)return;
    explicitSlot=true;
    dialog.setAttribute('aria-label','Código de barras');
    const top=scroller.scrollTop;
    const accept=item=>{
      endScan();
      pick({item});
      if(direct){
        dialog.dataset.barReview='';
        const more=document.createElement('button');
        more.type='button';more.dataset.barMore='';more.textContent='+ Adicionar outro alimento';
        more.onclick=()=>{delete dialog.dataset.barReview;more.remove();q.focus();};
        find('.mealWhen').after(cart,more,search,cancel);
      }
      scroller.scrollTop=0;
      if(!direct&&(q.value||container.children.length>1))container.lastElementChild?.scrollIntoView({block:'nearest'});
      save.focus({preventScroll:true});
    };
    disposeCode=mountBarcode(dialog,{
      personal:()=>library?.read()||[],
      history:(code,name)=>{
        const index=indexForDay?.(date.value||initialDate)||fastIndex;
        const recent=index.search(code).filter(i=>i.barcode);
        return name?[...recent,...index.search(name).filter(i=>['LTS','MFP'].includes(i.source))]:recent;
      },
      create:library?(name,barcode)=>{
        openQuickFood(dialog,name,library,record=>{
          accept({...record,barcodeOrigin:'Meus alimentos'});
          if(indexForDay)populateQuick(search,indexForDay(date.value||initialDate),pick);
          onCreate?.();
        },barcode);
      }:null,
      close:()=>{if(direct)close();else{endScan();scroller.scrollTop=top;toggle.focus({preventScroll:true});}},
      manual:name=>{
        endScan();
        scroller.prepend(find('.mealWhen'),search,cancel);
        if(!q.value&&name){q.value=name;q.dispatchEvent(new Event('input',{bubbles:true}));}
        scroller.scrollTop=0;q.focus({preventScroll:true});q.select();
      },
      pick:accept
    });
  };
  toggle.onclick=()=>openScanner(false);
  function pick({item,combo,manual,create}){
   if(busy||analysis||submitted)return;
   if(create){
     if(add.disabled&&!replacing){status.textContent='Limite de 40 alimentos por refeição.';return;}
     explicitSlot=true;
     q.value=create;q.dispatchEvent(new Event('input',{bubbles:true}));
     openQuickFood(dialog,create,library,record=>{
       q.value='';
       if(indexForDay)populateQuick(search,indexForDay(date.value||initialDate),pick);
       else q.dispatchEvent(new Event('input',{bubbles:true}));
       pick({item:record});onCreate?.();
     });
     return;
   }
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
  if(quickCode&&initialQuery)q.value=initialQuery;
  populateQuick(search,fastIndex,pick);
  if(indexForDay)date.addEventListener('change',()=>{
   if(!date.value||!date.validity.valid||busy||submitted)return;
   const index=indexForDay(date.value);
   if(!explicitSlot&&!container.children.length&&!url&&!q.value)chooseSlot(index.next);
   populateQuick(search,index,pick);
  });
  loadedIndex?.then(index=>{
   if(!index||!dialog.isConnected||submitted)return;
   if(indexForDay&&date.value&&date.validity.valid&&date.value!==initialDate)index=indexForDay(date.value);
   if(!explicitSlot&&!container.children.length&&!url&&!q.value)chooseSlot(index.next);
   populateQuick(search,index,pick);
  });
  if(initial&&!initial.create)pick(initial);
  renumber();
  if(!initial)q.placeholder='Buscar alimento, ex. arroz';
  if(capture&&!initialImage)photoFirst();
 }else addRow();
 document.body.append(dialog);dialog.showModal();
 if(initial?.create&&fastIndex){
  find('[data-food-query]').value=initial.create;
  find('[data-food-query]').dispatchEvent(new Event('input',{bubbles:true}));
  find('[data-food-manual]').click();
 }else if(quickCode&&fastIndex)openScanner(true);
 else if(quickPhoto&&fastIndex)openCamera(true);
 else if(initialImage)receivePhoto(initialImage,false);
 else if(fastIndex&&!initial&&!capture)find('[data-food-query]').focus({preventScroll:true});
 return {dialog,close};
}
