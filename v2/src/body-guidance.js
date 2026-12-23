import {fmtDate,num} from './core.js';
import {validDay} from './history-tools.js';
import {shift} from './week-model.js';

export const conditionsText='Pequenas variações podem refletir hidratação ou horário. Considere tendência só se a mudança se repetir nas mesmas condições, pela manhã, em jejum e antes de treinar.';
export const bioNote='<p class="bodyConditions" data-bio-conditions>'+conditionsText+'</p>';

export function weightAge(measured,today){
  const day=validDay(measured);
  const days=day&&validDay(today)&&day<=today?(Date.parse(today)-Date.parse(day))/86400000:null;
  return {days,stale:days>7,label:days>7?'Último peso há '+days+' dias':'Último peso'};
}

export function nextMeasurement(rows,today){
  // A weight entry by itself must not restart the bioimpedance interval.
  const last=rows.filter(row=>['body_fat_pct','fat_mass_kg','skeletal_muscle_mass_kg','body_water_l']
    .some(key=>num(row[key])>0)).map(row=>validDay(row.measured_at)).filter(d=>d&&d<=today).sort().at(-1);
  if(!last)return '';
  const date=shift(last,28);
  return '<p class="nextMeasurement" data-next-measurement><b>'+(date<today?'Nova medição sugerida desde ':'Próxima medição sugerida em ')+
    '<time datetime="'+date+'">'+fmtDate(date)+'</time></b> · 4 semanas após a bioimpedância de '+fmtDate(last)+'.</p>';
}
