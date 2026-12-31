// Use the same documented source and device rule in Medições and Tendências.
const norm = value => String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const unknown=new Set(['unknown','unknown model','unknown source','not informed','not provided','not available','not recorded','unspecified','não especificado','nao especificado','não informado','não informada','não disponível','origem não informada','modelo não informado','desconhecido','desconhecida','n/a','na','null','none','—','-'].map(norm));
const known=v=>typeof v==='string'&&Boolean(norm(v)&&!unknown.has(norm(v))&&!/^(unknown(?: |$)|nao (?:informad|identificad|registrad)|sem informacao|unreported$|not documented$)/.test(norm(v)));
export const documentedSeries=rows=>rows.length>1&&rows.every(r=>known(r.device_name)&&known(r.source)&&norm(r.device_name)===norm(rows[0].device_name)&&norm(r.source)===norm(rows[0].source));
