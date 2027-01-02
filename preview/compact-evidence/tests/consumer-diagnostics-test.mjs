import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {htmlText,technicalMatches} from './consumer-language-html.mjs';

globalThis.location={search:'?fixture=1'};
const {state}=await import('../src/core.js');
const {renderDataHub}=await import('../src/data-screen.js');
const {renderConnections}=await import('../src/polar-connection.js');
const {renderAutoExportConnection}=await import('../src/health-auto-export-connection.js');
const {sourceStatusFor,sourceCoverageFor}=await import('../src/source-status.js');

// Entirely invented fixtures. Render presentation without a network or login.
const diagnostic='SQLSTATE 42703: column source_record_id does not exist; RPC payload canonical_status <synthetic-only>';
const resolution='candidate held canonical_status: synthetic resolution 1,2345';
const legacyNotes=[
  {category:'workout_normalization',status:'accepted',description:'The exercise label was reported with a spelling variation.'},
  {category:'metadata_only',status:'known',description:'HealthDocument records contain references but original file bytes are unavailable.'},
  {category:'workout_parsing',status:'ignored',description:'Completed workout sessions lack individual sets and reps.'},
  {category:'source_date_conflict_risk',status:'known',description:'Some document filenames and structured measurement dates differ.'},
  {category:'missing_data',status:'resolved',description:'Missing detail was restored.',resolution_notes:'The source was checked.'},
  {category:'synthetic_unknown',status:'accepted',description:'Legacy source records are preserved.'},
  {category:'synthetic_unknown',status:'resolved',description:'The issue was resolved.'},
  {category:'architecture',status:'accepted',description:'Keep legacy schemas outside production UI until dependency review.'},
  {category:'migration',status:'resolved',description:'Future date: 2099-02-03'},
  {category:'parsing',status:'accepted',description:'O endpoint de importação permanece em quarentena; os metadados e bytes foram preservados.'},
  {category:'workouts',status:'resolved',description:'Campo sintético preservado como null.'},
  {category:'parsing',status:'accepted',description:'Texto de cobertura com checkpoint do PR #123, conferido offline.'}
];
const treatmentNotes=[
  {entity_name:'MedicationApplication',description:'Amount 543.21 mg; historical note.',resolution_notes:'Original treatment detail 654.32 mg.'},
  {entity_type:'MedicationEvent',description:'Historical note 765.43 mg.'},
  {description:'Medication application dates are known; doses remain absent.'},
  {description:'As aplicações e as doses constam no histórico original.'}
].map(row=>({category:'missing_data',status:'known',...row}));
state.data={
  uploads:[{id:'synthetic-upload',source_type:'myfitnesspal',status:'failed',original_filename:'synthetic-food.csv',created_at:'2025-04-10'}],
  previews:[{upload_id:'synthetic-upload',status:'failed',detected_format:'csv',row_count:12,date_min:'2025-04-01',date_max:'2025-04-09'}],
  quality:[
    {category:'parsing',status:'open',description:diagnostic,resolution_notes:resolution},
    {category:'limited_longitudinal_coverage',status:'known',description:'Há registros em somente 3 dias deste período.'},
    {category:'parsing',status:'resolved',description:'Leitura do arquivo concluída.',resolution_notes:'As datas foram preservadas.'},
    {category:'missing_data',status:'known',description:'O histórico de água do MyFitnessPal permanece disponível nas datas registradas.'},
    ...legacyNotes,...treatmentNotes
  ],
  sourceMetrics:[
    {source_record_id:'synthetic-candidate',source_family:'apple_watch',canonical_status:'candidate',metric_type:'sleep_duration_h',metric_date:'2025-04-12',unit:'h',value:7.25},
    {source_record_id:'synthetic-held',source_family:'polar_flow',canonical_status:'held',metric_type:'steps',metric_date:'2025-04-13',unit:'count',value:6789},
    {source_record_id:'health_auto_export:synthetic-confirmed',source_family:'health_auto_export',canonical_status:'canonical',confidence:'authenticated_auto_export',metric_type:'dietary_water_ml',metric_date:'2025-04-10',unit:'mL',value:1234.5}
  ],
  workoutEvidence:[{source_family:'polar_flow',evidence_status:'confirmed',workout_date:'2025-04-11'}],
  labs:[{collection_date:'2025-04-09',laboratory:'Fleury',biomarker:'Marcador sintético',result_raw:'<4',result_numeric:4,reference_range:'1,2345 a 5',unit:'u'}],
  docs:[{title:'Documento sintético',notes:'Original clínico: payload e canonical_status; <4 e 1,2345.'}],
  nutrition:[],meals:[],metrics:[],body:[],workouts:[],activity:[],treatments:[]
};
state.domainStatus=Object.fromEntries(Object.keys(state.data).map(key=>[key,'ready']));
state.errors={};state.ui={};
state.polarConnection={status:'ready',configured:true,connected:true,update_mode:'scheduled_hourly',last_sync_at:'2025-04-11',last_scheduled_sync_at:'2025-04-11T12:00:00Z'};
state.autoExportConnection={status:'ready',configured:true,received:true,last_received_at:'2025-04-10T12:00:00Z',last_metric_date:'2025-04-10',last_water_date:'2025-04-10'};
const files=state.data.uploads;
state.data.uploads=[];
const noFileActions=htmlText(renderDataHub());
assert.match(noFileActions,/Nenhum arquivo precisa ser reenviado/);
assert.doesNotMatch(noFileActions,/Nenhuma ação sua é necessária|nenhuma decisão pendente/,'file status must not claim all integration work is complete');
state.data.uploads=files;
const original=structuredClone(state.data),coverage=sourceCoverageFor('apple_health');
assert.deepEqual(coverage,{confirmedDate:'2025-04-10',preservedDate:'2025-04-12',latestDate:'2025-04-12'});
assert.equal(sourceStatusFor('apple_health'),'ready');
assert.equal(sourceStatusFor('polar_flow'),'ready');
assert.equal(sourceStatusFor('myfitnesspal'),'attention');

const html=renderDataHub(),visible=htmlText(html),expanded=htmlText(html,{expanded:true});
assert.deepEqual(technicalMatches(visible),[],'consumer summary has no backend labels or raw errors');
assert.doesNotMatch(visible,/backlog|regra segura|servidor|\bAPI\b/i);
assert.match(visible,/1 arquivo precisa de atenção/);
assert.match(visible,/Histórico adicional/);
assert.doesNotMatch(visible,/pendente no notebook|Importar o histórico de água|Ver opção de importação/);
assert.match(expanded,/Não é necessário repetir a importação/);
assert.match(visible,/synthetic-food\.csv/);
assert.match(visible,/Registros disponíveis até: 10\/04\/2025/);
assert.match(visible,/Registros adicionais guardados até: 12\/04\/2025/);
assert.match(html,/<details class="sourceMore technicalDiagnostic"><summary>Diagnóstico técnico<\/summary>/);
assert.ok(!visible.includes(diagnostic),'raw error is absent from the default view');
assert.ok(expanded.includes(diagnostic),'exact safe diagnostic remains available on expansion');
assert.ok(expanded.includes(resolution),'exact safe resolution remains available on expansion');
assert.ok(!html.includes('<synthetic-only>'),'technical text is escaped, never treated as markup');
assert.match(expanded,/Há registros em somente 3 dias deste período/,'human limitations remain readable');
assert.match(expanded,/12 registros/,'upload counts are unchanged');
assert.match(expanded,/Apple Watch/);assert.match(expanded,/Polar Flow/);
const noDiagnostics=html.replace(/<details class="sourceMore technicalDiagnostic">[\s\S]*?<\/details>/g,'');
assert.deepEqual(technicalMatches(htmlText(noDiagnostics,{expanded:true})),[],'opening ordinary source details does not expose technical errors');
const ordinaryQuality=htmlText(noDiagnostics,{expanded:true});
assert.match(ordinaryQuality,/O histórico de água do MyFitnessPal permanece disponível nas datas registradas/,'a familiar source name is not mistaken for a model identifier');
for(const row of legacyNotes){
  assert.ok(!ordinaryQuality.includes(row.description),'legacy English is not shown by opening ordinary source details');
  assert.ok(expanded.includes(row.description),'safe original note is retained only in the opt-in diagnostic');
}
for(const row of treatmentNotes){
  assert.ok(!expanded.includes(row.description),'treatment metadata is not displayed even in technical disclosures');
  if(row.resolution_notes)assert.ok(!expanded.includes(row.resolution_notes));
}
assert.match(ordinaryQuality,/A comparação depende de uma identificação compatível/);
assert.match(ordinaryQuality,/O arquivo original ainda não está disponível por essa referência/);
assert.match(ordinaryQuality,/Esta observação foi mantida como limitação conhecida do histórico/);
assert.match(ordinaryQuality,/Esta observação foi resolvida\. O registro histórico permanece preservado/);
assert.match(html,/<b>Informações do registro<\/b>/,'resolved rows use a neutral heading, not a claim that information is still absent');
assert.equal((html.match(/<div class="qualityRow">/g)||[]).length,original.quality.length,'all quality rows and statuses are preserved');
assert.equal((html.match(/>limitação conhecida<\/span>/g)||[]).length,original.quality.filter(row=>['accepted','known','ignored'].includes(row.status)).length);
assert.equal((html.match(/>resolvido<\/span>/g)||[]).length,original.quality.filter(row=>row.status==='resolved').length);
assert.deepEqual(state.data,original,'all clinical values, notes, source identities and record statuses remain untouched');

for(const connection of [null,{status:'loading'},{status:'error'},{status:'ready',configured:false,connected:false},{status:'ready',configured:true,connected:false},{status:'ready',configured:true,connected:true,sync_error:'authorization_expired'},{status:'ready',configured:true,connected:true,update_mode:'unverified',sync_error:diagnostic}]){
  state.polarConnection=connection;
  const view=renderConnections(),text=htmlText(view);
  assert.deepEqual(technicalMatches(text),[]);
  assert.ok(!text.includes(diagnostic));
  if(connection?.status==='error'){
    assert.match(text,/Não foi possível verificar a conexão agora/);
    assert.doesNotMatch(text,/A conexão ainda precisa ser configurada/,'failed status does not pretend configuration is absent');
    assert.doesNotMatch(view,/data-polar-action="start"|data-polar-action="sync"/);
  }
  if(connection?.status==='ready'&&connection.configured&&(!connection.connected||connection.sync_error==='authorization_expired'))assert.match(view,/data-polar-action="start"/);
  if(connection?.connected&&connection.sync_error!=='authorization_expired')assert.doesNotMatch(view,/data-polar-action="start"/);
  if(connection?.connected)assert.match(view,/data-polar-action="sync"/);
}
for(const connection of [null,{status:'error'},{status:'ready',configured:false},{status:'ready',configured:true,received:false}]){
  state.autoExportConnection=connection;
  const view=renderAutoExportConnection(),text=htmlText(view);
  assert.deepEqual(technicalMatches(text),[]);
  if(connection?.status==='error'){
    assert.match(text,/Não foi possível verificar os envios agora/);
    assert.doesNotMatch(view,/data-hae-action="create"|data-hae-action="rotate"/);
  }
  if(connection?.configured)assert.match(text,/Aguardando primeiro envio/);
}
state.domainStatus={...state.domainStatus,uploads:'error',sourceMetrics:'error',quality:'error'};
state.errors={uploads:diagnostic,sourceMetrics:diagnostic,quality:diagnostic};
const failed=htmlText(renderDataHub());
assert.match(failed,/Não foi possível verificar seus arquivos agora/);
assert.deepEqual(technicalMatches(failed),[]);
assert.doesNotMatch(failed,/Nenhuma ação sua é necessária/,'failed file reads do not become a successful empty state');
assert.deepEqual(state.data,original);

// The isolated preview has no Polar diary transport. Preserve both reviewed
// pre-render blocks exactly, as well as the common auth and invocation paths.
// Other modules still share the same pre-render code byte for byte.
for(const file of ['polar-connection.js','health-auto-export-connection.js']){
  const marker=file==='polar-connection.js'?'export function renderConnections()':'export function renderAutoExportConnection()';
  const preview=fs.readFileSync(new URL('../src/'+file,import.meta.url),'utf8').split(marker)[0];
  const production=fs.readFileSync(new URL('../../../v2/src/'+file,import.meta.url),'utf8').split(marker)[0];
  if(file==='polar-connection.js'){
    const digest=value=>createHash('sha256').update(value).digest('hex');
    assert.equal(digest(preview),'39d50d4145dd4a0a37e3185896b554464ebe4d3522454f56a936b69a4d369525','frozen preview Polar connection changed');
    assert.equal(digest(production),'7f6efbff27a985b5e56d65db5c49299738d028c8d4006224c6e86d1bf057c2cb','reviewed production Polar connection changed');
    assert.doesNotMatch(preview,/checkDiary|health_polar_total_sync_status/);
    assert.ok(production.includes("sb.from('health_polar_total_sync_status').select('status,checked_at')"));
    assert.ok(production.includes(".eq('user_id',owner).abortSignal(controller.signal).maybeSingle()"));
    for(const [from,to] of [
      ['const callback=', '\n}'],
      ["let result=await invoke('status')", '\n      }'],
      ['export async function actOnPolar(action)', 'state.polarConnection.activity_read=activity;']
    ]){
      const block=source=>{
        const start=source.indexOf(from),stop=source.indexOf(to,start);
        assert.ok(start>=0&&stop>start,'missing connection boundary '+from);
        return source.slice(start,stop+to.length);
      };
      assert.equal(block(preview),block(production),'unchanged Polar connection boundary '+from);
    }
  }else assert.equal(preview,production,file+' keeps connection, authorization, key and IO behavior untouched');
}
assert.equal(fs.readFileSync(new URL('../src/source-status.js',import.meta.url),'utf8'),fs.readFileSync(new URL('../../../v2/src/source-status.js',import.meta.url),'utf8'),'source classification and coverage are unchanged');
console.log('Consumer diagnostics: human summaries, closed exact diagnostics, source dates/counts, failed reads, connection states, escaped content and unchanged clinical/auth/IO contracts passed.');
