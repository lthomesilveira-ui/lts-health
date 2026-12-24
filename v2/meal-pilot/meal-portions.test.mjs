import assert from 'node:assert/strict';
import test from 'node:test';
import {foodKey,portionHistory,resizePortion} from './meal-portions.js';

const serving=(food='Feijão',grams=100,more={})=>({food,grams,kcal:80,protein:4.8,carbs:14,fat:0.5,...more});
const meal=(day,item=serving(),more={})=>{
  const entry_date='2026-12-'+String(day).padStart(2,'0');
  return {entry_id:'entry-'+day,entry_date,created_at:entry_date+'T12:30:00Z',kind:'meal',items:[item],...more};
};

test('match accents, separators and case but keep different preparations separate',()=>{
  assert.equal(foodKey('  FEIJÃO  -  Carioca '),'feijao carioca');
  assert.equal(foodKey('Feija\u0303o, Carioca'),'feijao carioca');
  assert.notEqual(foodKey('Frango empanado'),foodKey('Frango grelhado'));
  assert.equal(foodKey(null),'');
});

test('scale the original nutrients, including zero fiber and optional units, without copying metadata',()=>{
  const original=Object.freeze(serving('Ovo',120,{fiber:0,unitCount:2,confidence:'alta',count:9}));
  assert.deepEqual(resizePortion(original,80),{food:'Ovo',grams:80,kcal:53.3,protein:3.2,carbs:9.3,fat:0.3,fiber:0,unitCount:1.33});
  const next=resizePortion(serving('Arroz',100,{fiber:1.6}),'125');
  assert.equal(next.fiber,2);
  assert.equal('unitCount' in next,false);
  assert.equal('fiber' in resizePortion(serving(),150),false);
  for(const grams of [0,NaN,Infinity,-1,10001,{},[],false,null,'']){
    assert.equal(resizePortion(original,grams),null);
    assert.equal(resizePortion({...original,grams},100),null);
  }
  assert.equal(resizePortion(serving('Feijão',100,{fat:null}),100),null);
  assert.equal(resizePortion(serving('Feijão',1),10000),null);
});

test('confirmed entries are counted once, ranked by frequency then recency and left unchanged',()=>{
  const first=meal(1,serving('Feijão',95,{fiber:8.1}));
  const rows=[first,meal(5,serving('Milho')),meal(4,serving('Arroz')),meal(2,serving('FEIJAO',110,{fiber:9})),
    meal(3,serving('feijão',2000)),structuredClone(first)];
  const original=structuredClone(rows);
  const history=portionHistory(rows);
  assert.deepEqual(history.map(h=>[foodKey(h.food),h.count]),[['feijao',3],['milho',1],['arroz',1]]);
  assert.deepEqual(history[0],{...serving('FEIJAO',110,{fiber:9}),count:3});
  assert.deepEqual(rows,original);
  assert.deepEqual(portionHistory(rows.reverse()),history);
});

test('an even split uses the latest confirmation when scaling a median',()=>{
  const a=meal(1,serving('Cookie',50,{kcal:100,fiber:0,unitCount:1}));
  const b=meal(1,serving('Cookie',100,{kcal:240,fiber:1.6,unitCount:2}),{entry_id:'another',created_at:'2026-12-01T17:40:00Z'});
  const [item]=portionHistory([a,b]);
  assert.equal(item.grams,75);
  assert.equal(item.kcal,180);
  assert.equal(item.fiber,1.2);
  assert.equal(item.unitCount,1.5);
});

test('the latest nine portions reflect new habits, while frequency includes all known occasions',()=>{
  const rows=Array.from({length:17},(_,i)=>meal(i+1,serving('Bolo',i<12?100:60)));
  const [item]=portionHistory(rows);
  assert.equal(item.grams,60);
  assert.equal(item.count,17);
});

test('separate rows for one food in one meal represent a single portion',()=>{
  const row=meal(7);
  row.items=[serving('Pão',50,{fiber:1,unitCount:1}),serving('pao',50,{unitCount:1})];
  const history=portionHistory([row]);
  assert.equal(history.length,1);
  assert.deepEqual(history[0],{food:'Pão',count:1,grams:100,kcal:160,protein:9.6,carbs:28,fat:1,unitCount:2});
});

test('ignore invalid, conflicting, unconfirmed or non-meal records',()=>{
  const row=meal(5);
  assert.deepEqual(portionHistory(null),[]);
  assert.deepEqual(portionHistory([null,{},row,meal(5,serving('Sopa')),meal(1,null),meal(2,serving('',30)),
    meal(3,serving('Item',0)),meal(4,serving('Pão',50,{protein:null})),meal(6,serving(),{kind:'use_imported'}),
    meal(7,serving(),{confirmed:false}),meal(8,serving(),{pending:true}),meal(9,serving(),{voided:true}),
    meal(10,serving(),{entry_id:null}),meal(11,serving(),{entry_date:'2026-02-30'})]),[]);
});
