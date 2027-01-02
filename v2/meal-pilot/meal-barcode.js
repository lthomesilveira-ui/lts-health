import {validateItem} from './meal-model.js';
import {foodKey} from './meal-portions.js';

// Video frames stay on the device. Only validated digits are looked up.
export function validBarcode(code){
  if(typeof code!=='string'||!/^\d+$/.test(code)||![8,12,13,14].includes(code.length)||/^0+$/.test(code))return false;
  let sum=0;
  for(let i=code.length-1;i>=0;i--)sum+=Number(code[i])*((code.length-i)%2?1:3);
  return sum%10===0;
}

// EAN-8/13 and UPC-A (EAN-13 with leading zero) for browsers without
// BarcodeDetector. A digit has four alternating runs spanning seven modules.
// Right and L have equal widths, G reverses L. Parity encodes the first digit.
const widths=['3211','2221','2122','1411','1132','1231','1114','1312','1213','3112'];
const patterns=widths.concat(widths.map(p=>[...p].reverse().join(''))).map(p=>[...p].map(Number));
const parity=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
function digit(runs,index,allowG,scale){
  const size=(runs[index]+runs[index+1]+runs[index+2]+runs[index+3])/7;
  if(size<scale*.54||size>scale*1.65)return -1;
  let best=1.5,match=-1;
  for(let k=0;k<(allowG?20:10);k++){
    let error=0;
    for(let j=0;j<4;j++)error+=Math.abs(runs[index+j]/size-patterns[k][j]);
    if(error<best){match=k;best=error;}
  }
  return match;
}

function readSymbol(runs,first,half){
  const end=first+half*8+11,mid=first+half*4+3;
  if(end>=runs.length)return;
  let length=0;
  for(let i=first;i<end;i++)length+=runs[i];
  const scale=length/(half*14+11);
  if(scale<1||runs[first-1]<2*scale||runs[end]<2*scale)return;
  for(const [pos,count] of [[first,3],[mid,5],[end-3,3]]){
    for(let i=pos;i<pos+count;i++)if(Math.abs(runs[i]/scale-1)>.86)return;
  }
  let bits='',code='';
  for(let i=0;i<half*2;i++){
    const left=i<half;
    const d=digit(runs,first+3+4*i+(left?0:5),half===6&&left,scale);
    if(d<0)return;
    if(left)bits+=d>=10?'G':'L';
    code+=String(d%10);
  }
  if(half===6){
    const prefix=parity.indexOf(bits);
    if(prefix<0)return;
    code=String(prefix)+code;
  }
  if(validBarcode(code))return code;
}

// Try parallel scanlines in both orientations. Avoid choosing a product
// from one noisy line or a photo with two different readable codes.
export function scanBarcodePixels({data,width,height}){
  const votes=new Map();
  for(const swap of [false,true]){
    const w=swap?height:width,h=swap?width:height;
    if(w<71)continue;
    for(const slope of [0,-.18,.18,-.4,.4,-.7,.7,1,-1]){
      for(let j=0;j<13;j++){
        const y0=Math.floor(h*(.5+(j%2?1:-1)*Math.ceil(j/2)*.065));
        const line=[];
        let lowest=255,highest=0;
        for(let x=0;x<w;x++){
          const y=y0+Math.round((x-w/2)*slope);
          if(y<0||y>=h)continue;
          const offset=4*(swap?x*width+y:y*width+x);
          const tone=(data[offset]+2*data[offset+1]+data[offset+2])/4;
          lowest=Math.min(lowest,tone);highest=Math.max(highest,tone);
          line.push(tone);
        }
        if(highest-lowest<46)continue;
        const threshold=(lowest+highest)/2,runs=[0];
        let black=false;
        for(const tone of line){
          if((tone<threshold)!==black){black=!black;runs.push(0);}
          runs[runs.length-1]++;
        }
        if(black)runs.pop();
        if(runs.length<45)continue;
        const found=new Set();
        for(let dir=0;dir<2;dir++){
          for(let i=1;i+43<runs.length;i+=2){
            if(runs[i-1]<runs[i]*1.4)continue;
            for(const half of [6,4]){
              const code=readSymbol(runs,i,half);
              if(code)found.add(code);
            }
          }
          runs.reverse();
        }
        for(const code of found)votes.set(code,(votes.get(code)||0)+1);
      }
    }
  }
  const matches=[...votes].filter(([,count])=>count>=2);
  return matches.length===1?matches[0][0]:null;
}

async function readPhoto(file){
  if(!/^image\/(jpeg|jpg|png|webp|heic|heif|avif)$/i.test(file.type)||file.size>20*1024*1024)throw Error('photo');
  const url=URL.createObjectURL(file),image=new Image();
  try{
    image.src=url;
    await image.decode();
    const ratio=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(image.naturalWidth*ratio);canvas.height=Math.round(image.naturalHeight*ratio);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    if(globalThis.BarcodeDetector){
      try{
        const formats=(await BarcodeDetector.getSupportedFormats()).filter(f=>['ean_8','ean_13','upc_a'].includes(f));
        if(formats.length){
          const results=await new BarcodeDetector({formats}).detect(canvas);
          const codes=[...new Set(results.map(r=>r.rawValue).filter(validBarcode))];
          if(codes.length)return codes.length===1?codes[0]:null;
        }
      }catch{/* iOS and partial implementations use scanlines below. */}
    }
    return scanBarcodePixels(ctx.getImageData(0,0,canvas.width,canvas.height));
  }finally{URL.revokeObjectURL(url);}
}

const asNumber=n=>typeof n==='number'?n:typeof n==='string'&&/^\d+([.,]\d+)?$/.test(n.trim())?Number(n.replace(',','.')):NaN;
const round=n=>Math.round(n*10)/10;
const label=s=>typeof s==='string'?s.replace(/\s+/g,' ').trim():'';
function productName(p){
  const name=label(p?.product_name_pt)||label(p?.product_name);
  if(!name||/[<>\p{C}]/u.test(name))return '';
  const brand=label(p.brands).split(',')[0].trim();
  return (brand&&!/[<>\p{C}]/u.test(brand)&&!name.toLowerCase().includes(brand.toLowerCase())?
    name+' · '+brand:name).slice(0,140);
}
function matches(p,code,barcode){
  const found=p?.code||code;
  return !!p&&validBarcode(barcode)&&validBarcode(found)&&found.padStart(14,'0')===barcode.padStart(14,'0');
}
function measure(raw){
  const text=label(raw).toLowerCase();
  const m=text.match(/(?:^|[^a-z\d.,])(\d+(?:[.,]\d+)?\s*)?(ml|cl|dl|l|litros?|mililitros?|g|kg|gramas?)\b/);
  if(!m)return null;
  const unit=m[2],volume=!/^(kg|g|gramas?)$/.test(unit);
  const factor=/^(l|litros?|kg)$/.test(unit)?1000:unit==='cl'?10:unit==='dl'?100:1;
  return {volume,amount:asNumber(m[1]?.trim())*factor};
}

// OFF uses *_100g for both 100 g and 100 mL. Keep the actual label unit
// through the diary and portion editor. Never assume a density of 1 g/mL.
export function productPortion(response,barcode){
  const p=response?.product,n=p?.nutriments,food=productName(p);
  if(!matches(p,response?.code,barcode)||!n||!food||p.no_nutrition_data==='on')return null;
  const packaged=measure(p.quantity),packUnit=measure(p.product_quantity_unit);
  const printed=measure(p.serving_size);
  const structured=measure(String(p.serving_quantity??'')+' '+label(p.serving_quantity_unit));
  const basis=measure(p.nutrition_data_per);
  const units=[printed,structured,packaged,packUnit,basis].filter(Boolean);
  const volume=units[0]?.volume??false;
  if(units.some(m=>m.volume!==volume))return null;
  const serving=printed?.amount>0?printed.amount:structured?.amount;
  const known=serving>=1&&serving<=2000;
  const amount=known?round(serving):100;
  const item={barcode,food,...(volume?{unitOnly:true,unitLabel:'mL',unitCount:amount}:{grams:amount})};
  for(const [key,field] of Object.entries({kcal:'energy-kcal',protein:'proteins',carbs:'carbohydrates',fat:'fat',fiber:'fiber'})){
    const per100=(volume?n[field+'_100ml']:null)??n[field+'_100g'];
    const available=per100!=null&&per100!=='';
    const value=available?asNumber(per100):known?asNumber(n[field+'_serving'])*100/amount:NaN;
    if(!Number.isFinite(value)||value<0||value>(key==='kcal'?950:100)){
      if(key==='fiber')continue;
      return null;
    }
    item[key]=round(value*amount/100);
  }
  if(item.protein+item.fat+item.carbs>amount*1.05+1)return null;
  return item;
}

// Reviewed reference portions. The label is independent of amounts eaten,
// and must not be rebuilt from rounded diary values or from product names.
const labels=[
  {barcode:'7891025122067',food:'YoPro iogurte proteico morango 15g',
    unitOnly:true,unitCount:250,unitLabel:'ml',kcal:150,protein:15,carbs:17,fat:3}
];
const sameCode=(a,b)=>validBarcode(a)&&validBarcode(b)&&a.padStart(14,'0')===b.padStart(14,'0');
function complete(raw){
  try{
    const item=validateItem(raw);
    if(!item.mealMacrosOnly&&(!item.unitOnly||/^ml$/i.test(item.unitLabel)))return item;
  }catch{/* An incomplete definition cannot supply a missing nutrient. */}
}
function localItem(item,barcode,barcodeOrigin){
  return {...item,barcode,barcodeOrigin};
}
export function barcodeReference(barcode,personal=[]){
  if(!validBarcode(barcode))return null;
  const saved=personal.filter(i=>sameCode(i?.barcode,barcode)).map(complete).filter(Boolean);
  if(saved.length===1)return localItem(saved[0],barcode,'Meus alimentos');
  const label=labels.find(i=>sameCode(i.barcode,barcode));
  if(!label)return null;
  // An older, unlinked personal definition is usable only if both its
  // identity and the complete reference serving agree with the known label.
  const equal=personal.filter(i=>!i?.barcode&&foodKey(i?.food)===foodKey(label.food))
    .map(complete).find(i=>i?.unitOnly&&i.unitLabel.toLowerCase()===label.unitLabel&&
      ['unitCount','kcal','protein','carbs','fat'].every(k=>i[k]===label[k]));
  return equal?localItem(equal,barcode,'Meus alimentos'):localItem(validateItem(label),barcode,'Catálogo LTS');
}

// Words can suggest a record, never establish its identity. A different
// linked code is a hard exclusion. The user must choose a proposed portion.
export function barcodeSuggestions(code,name,records=[]){
  if(!validBarcode(code))return [];
  const terms=s=>new Set(foodKey(s).split(' ').filter(w=>w.length>1&&!['de','em','com','sabor','da','do'].includes(w)));
  const wanted=terms(name),found=new Map();
  for(const raw of records){
    if(raw?.barcode&&!sameCode(raw.barcode,code))continue;
    const item=complete(raw);
    if(!item)continue;
    const have=terms(item.food),common=[...wanted].filter(t=>have.has(t)).length;
    const exact=sameCode(raw.barcode,code);
    if(!exact&&(!wanted.size||!have.size||common<Math.min(2,wanted.size,have.size)||
        (common<Math.min(wanted.size,have.size)&&common/Math.max(wanted.size,have.size)<.7)))continue;
    const id=JSON.stringify([foodKey(item.food),item.grams,item.unitCount,item.kcal,item.protein,item.carbs,item.fat]);
    if(!found.has(id))found.set(id,{score:exact?2:common/Math.max(wanted.size,have.size),
      item:localItem(item,code,raw.source==='LTS'||raw.source==='MFP'?'Histórico':'Meus alimentos')});
  }
  return [...found.values()].sort((a,b)=>b.score-a.score).slice(0,3).map(r=>r.item);
}

const fields='code,product_name,product_name_pt,brands,quantity,product_quantity_unit,serving_size,serving_quantity,serving_quantity_unit,no_nutrition_data,nutrition_data_per,nutriments';
export async function queryBarcode(code,signal,personal=[]){
  if(!validBarcode(code))throw Error('invalid');
  const local=barcodeReference(code,personal);
  if(local)return local;
  const url=new URL('https://world.openfoodfacts.org/api/v2/product/'+code+'.json');
  url.searchParams.set('fields',fields);
  // Browser fetch controls the HTTP User-Agent. Identify this web app
  // through the equivalent query parameter, without account identifiers.
  url.searchParams.set('User-Agent','LTSHealth/2 (https://lthomesilveira-ui.github.io/lts-health/)');
  const res=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error'});
  if(res.status===404)throw Error('missing');
  if(!res.ok)throw Error('unavailable');
  const result=await res.json();
  if(result?.status===0||!result?.product)throw Error('missing');
  const item=productPortion(result,code);
  if(!item)throw Object.assign(Error('incomplete'),{food:matches(result.product,result.code,code)?productName(result.product):''});
  return item;
}

// Keep a single frame in flight. A second matching frame protects against
// accidental reads while focusing. No frames or diary data go to the catalog.
export function mountBarcode(dialog,{pick,manual,close,personal=()=>[],history=()=>[],create}){
  const root=document.createElement('div'),form=dialog.querySelector('form');
  root.className='mealBarcode';
  root.innerHTML=`
    <header><h2>Código de barras</h2><button type="button" data-barcode-close aria-label="Fechar leitor">×</button></header>
    <div class="barBody">
      <div class="barView"><video muted autoplay playsinline aria-label="Câmera do leitor"></video><div class="barFrame"></div></div>
      <p role="status" aria-live="polite" data-barcode-status></p>
      <div data-barcode-choices hidden></div>
      <button type="button" data-barcode-manual>Buscar por nome</button>
      <button type="button" data-barcode-create hidden>Criar pelo rótulo</button>
      <div class="barPair">
        <input type="text" data-barcode-input inputmode="numeric" enterkeyhint="search" aria-label="Número do código" maxlength="24" autocomplete="off" placeholder="Digite o código">
        <button type="button" data-barcode-search>Consultar</button>
      </div>
      <div class="barOptions">
        <button type="button" data-barcode-retry hidden>Abrir câmera</button>
        <label class="meal-file">Escolher foto<input type="file" accept="image/*" data-barcode-photo></label>
      </div>
      <small>A imagem fica no aparelho. Quando não há uma ficha local vinculada, só o código é consultado no
      <a target="_blank" rel="noopener noreferrer" href="https://world.openfoodfacts.org/data">Open Food Facts · ODbL</a>.</small>
    </div>`;
  const el=name=>root.querySelector('[data-barcode-'+name+']');
  const field=el('input'),photo=el('photo'),search=el('search'),status=el('status'),retry=el('retry');
  const choices=el('choices'),register=el('create');
  const video=root.querySelector('video'),view=root.querySelector('.barView');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false});
  let generation=0,stream,request,timer,frame,disposed=false,food='',reading=false;
  form.hidden=true;dialog.append(root);
  const active=id=>!disposed&&id===generation&&dialog.isConnected;
  function reset(){
    generation++;clearTimeout(timer);clearTimeout(frame);
    request?.abort();request=null;reading=false;
    stream?.getTracks().forEach(track=>track.stop());
    stream=null;video.srcObject=null;view.hidden=true;retry.hidden=false;
    search.disabled=false;status.textContent='';food='';
    choices.replaceChildren();choices.hidden=register.hidden=true;register.onclick=null;
  }
  function stopWith(message){
    reset();status.textContent=message;
  }
  function pause(){
    if(reading)stopWith('Leitura pausada. Abra a câmera para continuar.');
  }
  function visibility(){if(document.hidden)pause();}
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('pagehide',pause);
  function dispose(){
    if(disposed)return;
    disposed=true;reset();canvas.width=canvas.height=0;
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('pagehide',pause);
    root.remove();form.hidden=false;
  }
  async function lookup(code){
    reset();field.value=code;
    if(!validBarcode(code)){status.textContent='Confira os 8, 12, 13 ou 14 dígitos do código.';field.focus();return;}
    const id=generation,controller=request=new AbortController();
    timer=setTimeout(()=>controller.abort(),10000);
    field.blur();search.disabled=true;status.textContent='Consultando '+code+'…';
    let item;
    try{
      item=await queryBarcode(code,controller.signal,personal());
    }catch(error){
      if(!active(id))return;
      food=error.food||'';
      status.textContent=error.message==='missing'?'Código não encontrado nesta base.':
        error.message==='incomplete'?(food?food+' · ':'')+'Tabela nutricional incompleta.':
        'Consulta indisponível. Tente novamente ou busque pelo nome.';
      const suggestions=barcodeSuggestions(code,food,[...personal(),...history(code,food)]);
      if(suggestions.length){
        choices.hidden=false;
        const title=document.createElement('strong');
        title.textContent='É o mesmo produto? Confira antes de usar.';
        choices.append(title);
        for(const candidate of suggestions){
          const button=document.createElement('button');
          button.type='button';button.dataset.barcodeMatch='';
          const portion=candidate.unitOnly?candidate.unitCount+' ml':candidate.grams+' g';
          button.textContent='Usar '+candidate.food+' · '+portion+' · '+candidate.kcal+' kcal · '+candidate.barcodeOrigin;
          button.onclick=()=>{if(active(id))pick(candidate);};
          choices.append(button);
        }
      }
      if(create){
        register.hidden=false;
        register.onclick=()=>{if(active(id))create(food,code);};
      }
      root.querySelector('.barBody').scrollTop=0;
      return;
    }finally{
      if(active(id)){clearTimeout(timer);request=null;search.disabled=false;}
    }
    if(active(id))pick(item);
  }
  async function start(){
    reset();field.value='';
    if(!navigator.mediaDevices?.getUserMedia||!ctx){
      status.textContent='Câmera indisponível. Digite o código ou busque pelo nome.';return;
    }
    reading=true;retry.hidden=true;view.hidden=false;
    status.textContent='Abrindo a câmera…';
    const id=generation;
    timer=setTimeout(()=>{if(active(id))stopWith('Não consegui ler. Tente de novo com mais luz ou digite o código.');},30000);
    try{
      const feed=await navigator.mediaDevices.getUserMedia({audio:false,video:{
        facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}
      }});
      if(!active(id)||document.hidden){feed.getTracks().forEach(t=>t.stop());return;}
      stream=feed;
      stream.getVideoTracks()[0]?.addEventListener('ended',()=>{
        if(active(id))stopWith('Câmera interrompida. Abra novamente ou digite o código.');
      },{once:true});
      video.muted=true;video.srcObject=feed;await video.play();
      if(!active(id))return;
      status.textContent='Centralize as barras e mantenha o celular firme.';
    }catch(error){
      if(active(id))stopWith(error.name==='NotAllowedError'?'Câmera sem permissão. Digite o código ou busque pelo nome.':
        'Não foi possível abrir a câmera. Digite o código ou busque pelo nome.');
      return;
    }
    let detector=null,last=null;
    if(globalThis.BarcodeDetector){
      try{
        const formats=(await BarcodeDetector.getSupportedFormats()).filter(f=>['ean_8','ean_13','upc_a'].includes(f));
        if(formats.length)detector=new BarcodeDetector({formats});
      }catch{/* Local decoder handles partial implementations. */}
    }
    async function scan(){
      if(!active(id))return;
      if(document.hidden){pause();return;}
      if(video.readyState>=2&&video.videoWidth&&video.videoHeight){
        const w=video.videoWidth,h=video.videoHeight;
        // Match the object-fit:cover preview, with margin around the guides.
        const ratio=view.clientWidth/(view.clientHeight||1)||1.5;
        const sw=Math.min(w,h*ratio),sh=Math.min(h,w/ratio),scale=Math.min(1,960/Math.max(sw,sh));
        const width=Math.round(sw*scale),height=Math.round(sh*scale);
        if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
        try{
          ctx.drawImage(video,(w-sw)/2,(h-sh)/2,sw,sh,0,0,width,height);
          let codes=[];
          if(detector){
            try{codes=[...new Set((await detector.detect(canvas)).map(r=>r.rawValue).filter(validBarcode))];}
            catch{detector=null;}
          }
          if(!active(id))return;
          const code=codes.length?codes.length===1?codes[0]:null:scanBarcodePixels(ctx.getImageData(0,0,width,height));
          if(code&&code===last){void lookup(code);return;}
          last=code;
        }catch{last=null;}
      }
      if(active(id))frame=setTimeout(scan,180);
    }
    void scan();
  }
  el('close').onclick=close;
  el('manual').onclick=()=>manual(food);
  field.onfocus=()=>{if(reading)reset();};
  field.oninput=reset;
  field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search.click();}};
  search.onclick=()=>lookup(field.value.replace(/[\s-]/g,''));
  retry.onclick=start;
  photo.onclick=reset;
  photo.onchange=async()=>{
    const file=photo.files[0];photo.value='';
    if(!file)return;
    reset();field.value='';search.disabled=true;status.textContent='Lendo no aparelho…';
    const id=generation,code=await readPhoto(file).catch(()=>null);
    if(!active(id))return;
    if(code)void lookup(code);
    else stopWith('Não consegui ler a foto. Digite o código ou busque pelo nome.');
  };
  el('close').focus({preventScroll:true});
  void start();
  return dispose;
}
