import assert from 'node:assert/strict';
import {expectedLabCatalogue} from './real-auth-depth-checks.mjs';
globalThis.location={search:'?fixture=1'};
const {state}=await import('./src/core.js');
const {labGroups,labCollectionSummary,labsModel,renderProductLabs}=await import('./src/labs-layout-v2.js');

// All dates, names and values are synthetic. The summary must not write to rows.
const first='2024-08-04',last='2024-09-12';
let id=0;
function row(biomarker,collection_date,value,extra={}){
  return Object.freeze({source_record_id:'lab-summary-'+(++id),collection_date,biomarker,
    laboratory:'Origem inventada',method:'Método de exemplo',unit:'u/L',reference_range:'10 a 20 u/L',
    result_numeric:value,result_raw:String(value),...extra});
}
const pair=(name,before,now,extra={})=>[row(name,first,before),row(name,last,now,extra)];
const summarize=rows=>labCollectionSummary(labGroups(rows));
const labels=items=>items.map(item=>item.label);
const fixture=Object.freeze([
  ...pair('Marcador A',25,15),...pair('Marcador B',16,8),...pair('Marcador C',32,25),
  ...pair('Marcador D',24,42),...pair('Marcador E',10,19),...pair('Marcador F',5,28),
  ...pair('Marcador G',0,15),...pair('Marcador H',15,42,{method:'Outro método'}),
  ...pair('Marcador I',10,5,{result_raw:'<5'}),row('Marcador J',last,32),
]);
const summary=summarize(fixture);
assert.equal(summary.date,last);
assert.equal(summary.previousDate,first);
assert.equal(summary.total,10);
assert.equal(summary.classified,9);
assert.equal(summary.compared,7);
assert.deepEqual(labels(summary.outside),['Marcador B','Marcador C','Marcador D','Marcador F','Marcador H','Marcador J']);
assert.deepEqual(labels(summary.closer),['Marcador A','Marcador C','Marcador G']);
assert.deepEqual(labels(summary.farther),['Marcador B','Marcador D']);
assert.deepEqual(summary.largest.map(item=>[item.label,item.movement,Math.round(item.percent)]),
  [['Marcador F','crossed',460],['Marcador B','left',-50],['Marcador D','farther',75]]);
assert.deepEqual(summarize([...fixture].reverse()).largest,summary.largest);
for(const extra of [{reference_range:'10 a 22 u/L'},{method:null},{unit:'mg/L'},{laboratory:'Outro laboratório'},{result_raw:'>21'}]){
  const s=summarize(pair('Controle',17,21,extra));
  assert.equal(s.compared,0);
  assert.equal(s.largest.length,0);
}
assert.equal(summarize([...pair('Sem atalho',15,22),row('Intermediário','2024-09-01',11)]).compared,0);
assert.equal(summarize(pair('Sem mudança',16,16)).largest.length,0);
assert.equal(summarize([row('A',first,10,{source_record_id:'conflict'}),row('A',last,22,{source_record_id:'conflict'})]).classified,0);
const aliases=[row('Vitamina B-12',last,18),row('vitamina  B12',last,25),row('HDL – Colesterol',first,10),
  row('HDL-Colesterol',last,9),row('Outro total',last,15),row('Outro livre',last,8)];
const aliased=summarize(aliases);
const catalogue=expectedLabCatalogue(aliases.map(r=>[r.biomarker,1]));
assert.deepEqual(catalogue.markerCounts,new Map(labGroups(aliases).map(g=>[g.key,g.rows.length])));
assert.equal(catalogue.largestMarker,'vitamina b-12');
assert.equal(catalogue.largestMarkerCount,2);
assert.equal(catalogue.singleMarker,'outro total');
const names=['Gama GT','Gama-GT','Relação Apo B/Apo A1','Relação ApoB/ApoA1','Exemplo (%)','Exemplo absoluto'];
const variants=names.map((name,i)=>row(name,i%2?last:first,10));
const variantsMap=new Map(labGroups(variants).map(g=>[g.key,g.rows.length]));
assert.deepEqual(variantsMap,new Map([['gama-gt',2],['relacao apob/apoa1',2],['exemplo (%)',1],['exemplo absoluto',1]]));
assert.deepEqual(expectedLabCatalogue(names.map(name=>[name,1])).markerCounts,variantsMap);
assert.equal(summarize(variants).compared,0,'catalogue spellings alone do not establish a numeric pair');
assert.equal(aliased.total,4,'cosmetic variants share one display label, total/free remain separate');
assert.equal(aliased.classified,3,'ambiguous same-day results remain in history, not in the verdict');
assert.equal(aliased.compared,0,'a catalogue alias must not bypass raw comparison checks');

state.domainStatus={labs:'ready'};
state.errors={};
state.ui={};
const namesByMarker=[
  ['Ferro Sérico','Ferro'],['Saturação de Ferro','Saturação Transferrina','Saturação da Transferrina'],
  ['VPM','Volume Médio Plaquetário'],['Hemácias','Eritrócitos'],['Urina - Hemácias'],
  ['Saturação de oxigênio'],['Hemoglobina Glicada (A1C)'],['Ferritina']
];
const catalogueRows=namesByMarker.flatMap(aliases=>aliases.map((name,i)=>row(name,[last,first,'2024-01-02'][i],10+i)));
const catalogueSnapshot=structuredClone(catalogueRows);
const known=labGroups(catalogueRows);
assert.equal(known.length,namesByMarker.length);
const expectedCatalogue=expectedLabCatalogue(catalogueRows.map(r=>[r.biomarker,1]));
assert.deepEqual(expectedCatalogue.markerCounts,new Map(known.map(g=>[g.key,g.rows.length])));
assert.equal(labCollectionSummary(known).total,namesByMarker.length);
assert.equal(labCollectionSummary(known).compared,0,'aliases alone cannot authorize numeric comparisons');
state.data={labs:catalogueRows};
assert.equal(labsModel().item,null,'no preselected marker even when A1C appears in the latest collection');
const unselected=renderProductLabs();
assert.match(unselected,/8 marcadores na coleta/);
assert.match(unselected,/Histórico completo · 8 marcadores únicos · 13 resultados/);
assert.match(unselected,/data-lab-catalogue/);
assert.doesNotMatch(unselected,/class="ltsLabsHero"|id="productLabPoint"|id="productLabsHistory"/);
for(const aliases of namesByMarker){
  for(const name of aliases){
    state.ui={productLabQuery:name,productLabMarker:name};
    const m=labsModel();
    assert.ok(m.matches.includes(m.item.group));
    assert.equal(m.history.total,aliases.length);
    assert.ok(m.history.rows.some(row=>row.biomarker===name));
    assert.match(renderProductLabs(),/data-lab-dismiss/);
  }
}
state.ui={productLabQuery:'VPM'};
state.data={labs:catalogueRows.filter(r=>r.biomarker!=='VPM')};
assert.equal(labsModel().matches.length,1,'an alias finds the canonical marker even outside a narrow historical window');
assert.deepEqual(catalogueRows,catalogueSnapshot);

state.errors={};
state.ui={productLabPeriod:'all',productLabMarker:'marcador c',productLabCollection:first};
state.data={labs:fixture};
const snapshot=structuredClone(state.data);
const html=renderProductLabs();
state.ui.productLabMarker='';
const top=renderProductLabs().split('<nav class="ltsLabsJump"')[0];
assert.ok(top.includes('Última coleta')&&!top.includes('ltsLabsHero'));
assert.match(top,/12\/09\/2024/);assert.match(top,/04\/08\/2024/);assert.match(top,/6 de 9 fora da faixa/);
assert.match(top,/10 marcadores na coleta · 1 sem classificação/);
assert.equal((top.split('class="ltsLabVerdictChanges"')[1].split('</div>')[0].match(/<button /g)||[]).length,3);
const tiers=html=>Array.from(html.matchAll(/data-tier="(\w+)"[^>]*><summary>.*?<b>(\d+)<\/b><\/summary>/g),m=>[m[1],+m[2]]);
assert.deepEqual(tiers(top),[['outside',6],['within',3],['unknown',1]]);
assert.match(top,/Conferir no laudo.*falta de informação para classificar/);
assert.equal((top.match(/data-lab-summary-marker=/g)||[]).length,10);
assert.match(top,/data-collection-reminder/);
state.ui.productLabMarker='marcador c';
assert.equal(labsModel().item.group.label,'Marcador C');
const summaryMarkers=[...top.matchAll(/data-lab-summary-marker="([^"]+)"/g)].map(m=>m[1]);
assert.equal(summaryMarkers.length,new Set(summaryMarkers).size,'one detail link per marker in the summary');
assert.match(html,/Coleta de 04\/08\/2024/);
assert.deepEqual(state.data,snapshot);
state.ui.productLabMarker='';state.ui.productLabAsOf=first;
const asOf=renderProductLabs();
assert.doesNotMatch(asOf,/12\/09\/2024/);assert.match(asOf,/Sem coleta anterior no período/);
state.ui={productLabMarker:'vitamina b12',productLabQuery:'B12'};
state.data={labs:aliases};
assert.equal(labsModel().matches.length,1);
assert.equal(labsModel().history.total,2);
assert.equal((renderProductLabs().match(/class="ltsLabValueCard"/g)||[]).length,4);
state.ui={};
state.data={labs:pair('<script>injetado</script>',15,22)};
assert.doesNotMatch(renderProductLabs(),/<script>injetado/);
state.data={labs:[row('Resultado textual',last,null,{result_raw:'Não detectado'})]};
assert.match(renderProductLabs(),/sem classificação/i);
const clinical=summarize([...pair('Ácido ascórbico',1,117),...pair('Hematócrito',20,21),...pair('Hemoglobina',21,22)]);
assert.deepEqual(labels(clinical.largest),['Hematócrito','Hemoglobina','Ácido ascórbico']);
// Many incomplete reports must not inflate the number outside the range.
// The two comparable highlights appear exactly once, only in the highlights.
state.ui={};
state.data={labs:[
  ...pair('Valor alto',14,26),...pair('Valor baixo',13,8),row('Estável',last,17),
  row('Sem unidade',last,25,{unit:null}),row('Quantitativo limitado',last,13,{result_raw:'<13'}),
  row('Mesmo dia',last,18),row('Mesmo dia',last,32),
  ...Array.from({length:55},(_,i)=>row('Marcador de teste '+i,last,72,{reference_range:null}))
]};
const manyBefore=structuredClone(state.data);
const many=renderProductLabs(),card=many.split('<nav class="ltsLabsJump"')[0];
assert.deepEqual(tiers(card),[['outside',2],['within',1],['unknown',58]]);
assert.match(card,/data-lab-total="61" data-lab-classified="3" data-lab-outside="2" data-lab-unknown="58"/);
assert.match(card,/Faixa ausente no registro/);
assert.match(card,/Mais de um resultado na mesma coleta/);
assert.match(card,/Sem valor numérico exato/);
assert.match(card,/Unidade não identificada/);
assert.doesNotMatch(card,/Leve .* ao médico|Tranquilo|Atenção|Converse com seu médico/);
assert.equal((card.match(/data-lab-summary-marker=/g)||[]).length,61);
assert.equal(new Set([...card.matchAll(/data-lab-summary-marker="([^"]+)"/g)].map(match=>match[1])).size,61);
assert.doesNotMatch(card,/<details [^>]*open/);
assert.match(many,/<details class="lrCollection" data-disclosure="lab-collections"><summary>Coletas completas<\/summary>/);
assert.deepEqual(state.data,manyBefore);
state.domainStatus.labs='error';
assert.doesNotMatch(renderProductLabs(),/Última coleta/);
console.log('Latest collection, partial coverage, consecutive dates, conservative movement, ranking, duplicate labels, navigation and read-only state passed.');
