import assert from 'node:assert/strict';
import test from 'node:test';
import {validBarcode,scanBarcodePixels,productPortion,queryBarcode} from './meal-barcode.js';

const ean='4006381333931',short='96385074',upc='036000291452';
const p={code:ean,product_name_pt:'Produto de teste',brands:'Teste',serving_size:'1 porção (50 g)',
  nutriments:{'energy-kcal_100g':350,proteins_100g:20,carbohydrates_100g:45,fat_100g:10}};

test('checksum for EAN-8, UPC-A, EAN-13, GTIN-14 and invalid input',()=>{
  for(const code of [ean,short,upc,'0'+ean])assert.ok(validBarcode(code));
  for(const code of [null,{},'',0,'00000000',ean+'1',ean.slice(0,-1)+'9','-40063813339','4006381333931/'])assert.equal(validBarcode(code),false);
});

// Independent synthetic rendering with the seven-module bit representation.
function image(code,rotated=false,mirrored=false){
  const l=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const invert=s=>s.replace(/[01]/g,c=>c==='0'?'1':'0');
  const g=l.map(x=>invert([...x].reverse().join(''))),r=l.map(invert);
  const halves=code.length===8?4:6;
  const styles=halves===4?[l,l,l,l]:[l,g,l,l,g,g]; // leading digit 4
  let line='0'.repeat(14)+'101';
  for(let i=0;i<halves;i++)line+=styles[i][code.at(-halves*2+i)];
  line+='01010';
  for(let i=0;i<halves;i++)line+=r[code.at(-halves+i)];
  line+='101'+'0'.repeat(14);
  const w=Math.round(line.length*3.5),h=146;
  const data=new Uint8ClampedArray(w*h*4).fill(255);
  for(let y=12;y<h-12;y++)for(let x=0;x<w;x++){
    const i=Math.floor((mirrored?w-x-1:x)/3.5);
    const offset=4*(rotated?y+x*h:x+y*w);
    data.fill((line[i]==='1'?18:205)+(x+y)%24,offset,offset+3);
  }
  return {width:rotated?h:w,height:rotated?w:h,data};
}
test('local fallback handles rotation, mirrors, imperfect scale and unreadable labels',()=>{
  for(const code of [ean,short])for(const rot of [false,true])for(const mirror of [true,false])
    assert.equal(scanBarcodePixels(image(code,rot,mirror)),code);
  assert.equal(scanBarcodePixels(image('4006381333932')),null);
  assert.equal(scanBarcodePixels({data:new Uint8Array(320*120*4),width:320,height:120}),null);
});
test('a known portion rescales amounts. Fiber can be unknown or zero',()=>{
  const result=productPortion({product:p},ean);
  assert.deepEqual(result,{food:'Produto de teste',barcode:ean,grams:50,kcal:175,protein:10,carbs:22.5,fat:5});
  const fallback={...p,serving_size:null,nutriments:{...p.nutriments,fiber_100g:0}};
  assert.equal(productPortion({product:fallback},ean).fiber,0);
  assert.equal(productPortion({product:fallback},ean).grams,100);
  for(const v of [{code:short},{serving_size:'0,2 L',product_quantity_unit:'g'},{quantity:'500ml'},{nutrition_data_per:'100 ml'},{nutriments:{...p.nutriments,proteins_100g:null}}])
    assert.equal(productPortion({product:{...p,...v}},ean),null);
});
test('invalid input stays local and the lookup sends only public parameters plus code',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url.origin,'https://world.openfoodfacts.org');
    assert.equal(url.pathname,'/api/v2/product/'+ean+'.json');
    assert.deepEqual([...url.searchParams.keys()],['fields','User-Agent']);
    assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');
    return Response.json({product:p,status:1});
  });
  await assert.rejects(queryBarcode('1234'),/invalid/);
  assert.equal(fetch.mock.callCount(),0);
  assert.equal((await queryBarcode(ean)).grams,50);
  assert.equal(fetch.mock.callCount(),1);
  fetch.mock.mockImplementation(async()=>new Response(null,{status:404}));
  await assert.rejects(queryBarcode(ean),/missing/);
  fetch.mock.mockImplementation(async()=>new Response(null,{status:429}));
  await assert.rejects(queryBarcode(ean),/unavailable/);
});

test('liquids retain mL, including zeros, absent serving and decimal liters',()=>{
  const drink={...p,quantity:'2l',nutrition_data_per:'100ml',serving_size:'1 copo (0,2 L)',
    nutriments:{'energy-kcal_100g':44,proteins_100g:0,carbohydrates_100g:11,fat_100g:0}};
  const result=productPortion({product:drink},ean);
  assert.deepEqual(result,{food:'Produto de teste',barcode:ean,unitOnly:true,unitLabel:'mL',unitCount:200,kcal:88,protein:0,carbs:22,fat:0});
  assert.equal(productPortion({product:{...drink,serving_size:''}},ean).unitCount,100);
  assert.equal(productPortion({product:{...drink,serving_size:'50 g'}},ean),null);
  const serving={...drink,nutriments:{'energy-kcal_serving':88,proteins_serving:0,carbohydrates_serving:22,fat_serving:0}};
  assert.deepEqual(productPortion({product:serving},ean),result);
  assert.equal(productPortion({product:{...serving,serving_size:''}},ean),null);
});
test('incomplete products retain a matching safe name for search and never fill missing macros',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({product:{...p,nutriments:{}},status:1}));
  await assert.rejects(queryBarcode(ean),{message:'incomplete',food:'Produto de teste'});
  await assert.rejects(queryBarcode(short),{message:'incomplete',food:''});
});
