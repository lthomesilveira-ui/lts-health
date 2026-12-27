// Camera images never leave the browser. A separate action can look up
// the reviewed digits. Neither a scan nor a lookup writes a diary entry.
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
const liquid=/\b(?:ml|cl|dl|l|litros?|mililitros?)\b/i;
const label=s=>typeof s==='string'?s.replace(/\s+/g,' ').trim():'';

// Use a portion in grams only when the source actually supplies grams.
// Missing macros and amounts per 100 mL must never turn into grams or zeros.
export function productPortion(response,barcode){
  const p=response?.product,n=p?.nutriments;
  const found=p?.code||response?.code;
  if(!validBarcode(barcode)||!validBarcode(found)||found.padStart(14,'0')!==barcode.padStart(14,'0')||!n)return null;
  if(p.no_nutrition_data==='on'||[p.product_quantity_unit,p.serving_quantity_unit,p.nutrition_data_per,
      p.quantity,p.serving_size].some(s=>liquid.test(label(s).replace(/\d/g,' '))))return null;
  const food=label(p.product_name_pt)||label(p.product_name);
  if(!food||/[<>\p{C}]/u.test(food))return null;
  const portion=label(p.serving_size).match(/(?:^|[ (])(\d+(?:[.,]\d+)?)\s*g\b/i);
  const g=label(p.serving_quantity_unit).toLowerCase()==='g'?asNumber(p.serving_quantity):asNumber(portion?.[1]);
  const grams=g>=1&&g<=2000?round(g):100;
  const item={barcode,food:[food,label(p.brands).split(',')[0]].filter(Boolean).join(' · ').slice(0,140),grams};
  for(const [key,field] of Object.entries({kcal:'energy-kcal',protein:'proteins',carbs:'carbohydrates',fat:'fat',fiber:'fiber'})){
    const raw=n[field+'_100g'];
    if((raw==null||raw==='')&&key==='fiber')continue;
    const value=asNumber(raw);
    if(!Number.isFinite(value)||value<0||value>(key==='kcal'?950:100))return null;
    item[key]=round(value*grams/100);
  }
  if(item.protein+item.fat+item.carbs>grams*1.05+1)return null;
  return item;
}

const fields='code,product_name,product_name_pt,brands,quantity,product_quantity_unit,serving_size,serving_quantity,serving_quantity_unit,no_nutrition_data,nutrition_data_per,nutriments';
export async function queryBarcode(code,signal){
  if(!validBarcode(code))throw Error('invalid');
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
  if(!item)throw Error('incomplete');
  return item;
}

export function mountBarcode(container,onPick){
  const root=document.createElement('div');
  root.className='mealBarcode';
  root.innerHTML=`<style>
   .mealBarcode{display:grid;gap:8px;padding:6px 0;max-width:100%;color:#163630}
   .mealBarcode .barPair{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:7px}
   .mealBarcode .barPair input{display:block;height:44px;margin-top:4px;border:1px solid #b9cfcb;border-radius:10px;padding:8px;width:100%;font:16px system-ui}
   .mealBarcode :is(small,label){font:13px/1.4 system-ui;color:#385a55}
   .mealBarcode label.meal-file{display:grid;place-items:center;font-size:15px;font-weight:600;color:#00685e}
   .mealBarcode [data-barcode-status]:empty{display:none}
   .mealBarcode a{color:#00685e}.mealBarcode [data-barcode-pick]{overflow-wrap:anywhere;text-align:left}
  </style>
  <label class="meal-file">Fotografar código<input type="file" accept="image/*" capture="environment" data-barcode-photo></label>
  <div class="barPair"><label>Número do código<input type="text" data-barcode-input inputmode="numeric" autocomplete="off" maxlength="24" placeholder="Digite ou fotografe"></label>
  <button type="button" data-barcode-search>Consultar</button></div>
  <small>Ao consultar, só o código vai para o Open Food Facts. A foto fica no aparelho.</small>
  <small role="status" data-barcode-status></small>
  <button type="button" data-barcode-pick hidden></button>
  <small>Fonte · <a target="_blank" rel="noopener noreferrer" href="https://world.openfoodfacts.org/data">Open Food Facts · ODbL</a></small>`;
  container.replaceChildren(root);
  const el=name=>root.querySelector('[data-barcode-'+name+']');
  const field=el('input'),photo=el('photo'),search=el('search'),status=el('status'),pick=el('pick');
  let generation=0,request=null,item=null;
  function reset(){
    generation++;request?.abort();request=null;item=null;
    pick.hidden=true;pick.textContent='';status.textContent='';search.disabled=false;
  }
  field.oninput=reset;
  field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();field.blur();}};
  photo.onchange=async()=>{
    const file=photo.files[0];photo.value='';
    if(!file)return;
    reset();field.value='';search.disabled=true;status.textContent='Lendo no aparelho…';
    const current=generation,code=await readPhoto(file).catch(()=>null);
    if(generation!==current)return;
    search.disabled=false;field.value=code||'';
    status.textContent=code?'Confira os números antes de consultar.':'Não consegui ler. Fotografe de frente ou digite os números.';
  };
  search.onclick=async()=>{
    if(search.disabled)return;
    reset();
    const code=field.value.replace(/[\s-]/g,'');
    if(!validBarcode(code)){status.textContent='Confira o código de 8, 12, 13 ou 14 dígitos.';field.focus();return;}
    const current=generation,controller=request=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    search.disabled=true;status.textContent='Consultando o produto…';
    try{
      const result=await queryBarcode(code,controller.signal);
      if(current!==generation)return;
      item=result;
      const fmt=n=>n.toLocaleString('pt-BR',{maximumFractionDigits:1});
      status.textContent='Confira o rótulo e ajuste a porção depois de adicionar.';
      pick.textContent='+ '+result.food+' · '+fmt(result.grams)+' g · '+fmt(result.kcal)+' kcal · '+fmt(result.protein)+' g de proteína';
      pick.hidden=false;
    }catch(error){
      if(current!==generation)return;
      status.textContent=error.message==='missing'?'Produto não encontrado. Busque pelo nome ou preencha à mão.':
        error.message==='incomplete'?'Sem dados completos em gramas. Use a tabela da embalagem.':
        'Consulta indisponível. Tente novamente ou use o rótulo.';
    }finally{
      clearTimeout(timeout);
      if(current===generation){request=null;search.disabled=false;}
    }
  };
  pick.onclick=()=>{
    if(!item||pick.hidden)return;
    const value=item;reset();field.value='';onPick(value);
  };
  return ()=>{reset();root.remove();};
}
