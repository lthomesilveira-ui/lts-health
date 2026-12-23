import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location={search:'?fixture=1'};
const {contextFor,protocolInsight,linkEditor}=await import('./src/insight-protocol.js');
const today='2026-06-20',date='2026-04-04',first='2026-03-08',last='2026-05-30';
const ready={treatments:'ready',regimens:'ready',labs:'ready'};
let id=0;
const row=(biomarker,collection_date,v,extra={})=>Object.freeze({source_record_id:'synthetic-'+(++id),collection_date,biomarker,
  laboratory:'Origem inventada',method:'Método de exemplo',unit:'u/L',reference_range:'10 a 20 u/L',
  result_numeric:v,result_raw:String(v),...extra});
const fixture={
  regimens:[{medication:'Exemplo A'}],treatments:[{medication:'Exemplo A',event_date:date,event_type:'application'}],
  labs:[row('Marcador A',first,11),row('Marcador A',date,50),row('Marcador A',last,22),
    row('Marcador B',first,15),row('Marcador B',last,12),row('Marcador C',first,15),row('Marcador C',last,24),
    row('Marcador D',first,15),row('Marcador D',last,24,{method:'Outro método'})]
};
function setup(data=fixture){
  const ctx=contextFor(data,ready,today,'a');
  const drug=ctx.drugs[0];
  const link={key:drug.key,marker:ctx.groups.find(g=>g.label==='Marcador A').key,basis:'first',date};
  return {ctx,drug,link,result:(l=link)=>protocolInsight(ctx.groups,drug,l,today)};
}
test('explicit choice only, same-day draws excluded, compare eligible peer markers on identical dates',()=>{
  const {ctx,drug,result}=setup();
  assert.equal(ctx.items.length,0);
  assert.doesNotMatch(linkEditor(ctx),/ selected/);
  assert.equal(drug.start,null);
  assert.match(result().headline,/11 para 22 u\/L.*1 de 2/);
  assert.match(result().details.join(' '),/não demonstra efeito/);
});
test('do not jump over a duplicate, a unit change or an incompatible draw',()=>{
  for(const extra of [[row('Marcador A',last,19)],[row('Marcador A','2026-04-05',13,{unit:'mg'})],[row('Marcador A','2026-04-05',13,{reference_range:'30 a 40 u/L'})]]){
    assert.equal(setup({...fixture,labs:fixture.labs.concat(extra)}).result().empty,true);
  }
});
test('require verified anchor and observations on both sides of it',()=>{
  const {result,link}=setup();
  assert.equal(result({...link,date:first}),null);
  assert.equal(result({...link,basis:'start'}),null);
  assert.equal(result({...link,basis:'custom',date:'2026-06-21'}),null);
  for(const d of [first,last])assert.equal(result({...link,basis:'custom',date:d}).empty,true);
  assert.equal(contextFor(fixture,{...ready,labs:'error'},today,'a').failed,true);
});
test('local links cannot cross accounts or silently change to a new marker',()=>{
  const {link}=setup();
  globalThis.localStorage={getItem:key=>key.endsWith(':a')?JSON.stringify([link]):null};
  try{
    assert.equal(contextFor(fixture,ready,today,'a').items[0].insight.empty,false);
    assert.equal(contextFor(fixture,ready,today,'b').items.length,0);
    assert.equal(contextFor({...fixture,labs:[]},ready,today,'a').items[0].insight,null);
  }finally{delete globalThis.localStorage;}
});
test('a date on an unconfirmed prescription is not proof of a start',()=>{
  const drug=flag=>setup({...fixture,regimens:[{medication:'Exemplo A',started_by_user_confirmation:flag,start_date:first}]}).drug;
  assert.equal(drug(false).start,null);
  assert.equal(drug(undefined).start,null);
  assert.equal(drug(true).start,first);
});
