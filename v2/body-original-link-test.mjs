import assert from 'node:assert/strict';
import {bodyOriginalsFor,renderBodyOriginals} from './src/body-original-link.js';
const record={source_record_id:'exam-main',measured_at:'2026-03-08'};
const old={source_record_id:'exam-old',measured_at:'2026-03-01'};
const a={measurement_id:'exam-main',document_date:record.measured_at,document_type:'body_composition_report',title:'Exame',source_file:'original.pdf',extraction_status:'validated',confidence:'high',source_record_id:'document-a',original_file_id:'libfile_'+'a'.repeat(32)};
const b={...a,title:'Comparativo',source_record_id:'document-b',original_file_id:'libfile_'+'b'.repeat(32)};
const rows=[record,old];
const docs=[b,a];
assert.deepEqual(bodyOriginalsFor(record,rows,docs).map(r=>r.id),[a.original_file_id,b.original_file_id]);
assert.equal(bodyOriginalsFor(old,rows,docs).length,0);
assert.equal(bodyOriginalsFor(record,[record,{...record}],docs).length,0);
assert.equal(bodyOriginalsFor(record,rows,[a,{...a,source_record_id:'document-dupe'}]).length,0);
for(const invalid of [{...a,measurement_id:old.source_record_id},{...a,document_date:old.measured_at},{...a,document_type:'laboratory_report'},{...a,extraction_status:'pending'},{...a,source_file:'original.jpeg'},{...a,original_file_id:'https://example.com/'}]){
 assert.equal(bodyOriginalsFor(record,rows,[invalid]).length,0);
}
const html=renderBodyOriginals(record,rows,docs,'ready');
assert.equal((html.match(/data-body-original/g)||[]).length,2);
assert.match(html,/Abrir comparativo/);
assert.match(html,/noopener noreferrer/);
assert.match(html,/referrerpolicy="no-referrer"/);
assert.equal(renderBodyOriginals(record,rows,docs,'error'),'');
assert.equal(renderBodyOriginals(old,rows,docs,'ready'),'');
console.log('Validated body original links, exact binding and empty states passed.');
