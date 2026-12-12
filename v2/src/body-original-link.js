// Only validated originals linked by the stable measurement identity are offered.
// Library URLs do not make files public and carry no credential or signed token.
export const bodyOriginalDocumentColumns='source_record_id,document_date,document_type,title,source_file,extraction_status,confidence,measurement_id:source_payload->>measurement_source_record_id,original_file_id:source_payload->>library_file_id';
const fileId=value=>typeof value==='string'&&/^libfile_[a-f0-9]{32}$/.test(value);
export function bodyOriginalsFor(record,measurements=[],documents=[]){
 const id=record?.source_record_id, date=record?.measured_at;
 if(!id||!date||measurements.filter(r=>r?.source_record_id===id).length!==1)return [];
 return documents.filter(d=>d?.measurement_id===id&&d.document_date===date
  &&d.document_type==='body_composition_report'&&d.extraction_status==='validated'&&d.confidence==='high'
  &&typeof d.source_record_id==='string'&&Boolean(d.source_record_id.trim())
  &&typeof d.source_file==='string'&&/\.pdf$/i.test(d.source_file)&&!/[\x00\r\n]/.test(d.source_file)
  &&fileId(d.original_file_id)
  &&documents.filter(x=>x?.source_record_id===d.source_record_id||x?.original_file_id===d.original_file_id).length===1)
  .map(d=>({id:d.original_file_id,comparison:/compara|evolu/i.test(String(d.title??''))}))
  .sort((a,b)=>Number(a.comparison)-Number(b.comparison)||a.id.localeCompare(b.id));
}
export function renderBodyOriginals(record,measurements,documents,ready){
 if(ready!=='ready')return '';
 const links=bodyOriginalsFor(record,measurements,documents);
 if(!links.length)return '';
 return '<section class="ltsRecordDetails" aria-label="Arquivos originais"><h2>Arquivos originais</h2>'+
  links.map((item,i)=>'<div class="ltsLabOriginal"><a href="https://chatgpt.com/library?file_id='+item.id+
   '&amp;account_id=personal" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" data-body-original>'+
   (links.length===2&&links.filter(x=>x.comparison).length===1?(item.comparison?'Abrir comparativo (PDF)':'Abrir laudo da medição (PDF)'):'Abrir PDF original '+(i+1))+
   ' <span aria-hidden="true">↗</span></a></div>').join('')+
  '<p class="ltsDepthNote">Os arquivos abrem na área privada do ChatGPT e podem pedir login.</p></section>';
}
