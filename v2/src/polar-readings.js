import {esc,fmtNum} from './core.js';
import {dailyPoints,localDay,shift} from './week-model.js';

const n=(v,p=0)=>fmtNum(Number(v),p,p);
const day=d=>/^\d{4}-\d\d-\d\d$/.test(d)?d.slice(8)+'/'+d.slice(5,7):'—';
const clock=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',second:'2-digit'});
function stamp(s){
  if(!s||!Number.isFinite(Date.parse(s)))return '';
  const t=new Date(s);
  return day(localDay(t))+' às '+clock.format(t);
}
const received=r=>stamp(r?.updated_at)?'Recebido em '+stamp(r.updated_at):'Horário de recebimento indisponível';
const byDate=(a,b)=>b.metric_date.localeCompare(a.metric_date)||Date.parse(b.updated_at)-Date.parse(a.updated_at);
const polar=r=>['polar','polar_flow'].includes(r.source_family)||(!r.source_family&&/^Polar(?: Flow)?(?:$| · )/i.test(r.source_name));
export function polarTotalRows(rows){
  return rows.filter(r=>polar(r)&&r.metric_type==='total_energy_kcal'&&Number(r.value)>0&&
    r.components_summed!==true&&(!r.flow_date||r.flow_date===r.metric_date))
    .map(r=>r.report_closed===false?{...r,known_partial:true}:r);
}
const diaryMessages={
  authorization_error:'Erro na autorização do Polar · reconecte em Dados e fontes',
  login_required:'A última consulta pediu login no Polar',
  source_unavailable:'Polar indisponível · nova tentativa automática',
  date_mismatch:'Data ou leitura divergente no diário',
  no_reading:'Polar sem total confirmado',
  save_error:'Falha ao salvar o gasto no Health',
  partial:'Polar consultado · falta um total diário',
  ok:'Conferência diária concluída',
  unavailable:'Falha ao consultar a rotina diária'
};
export function diaryStatus(s){
  const d=s?.diary;
  if(!d||!Object.hasOwn(diaryMessages,d.status))return '';
  return diaryMessages[d.status]+(stamp(d.checked_at)?' · '+stamp(d.checked_at):'');
}
function connectionIssue(s){
  if(!s||s.status==='loading')return 'Verificando conexão';
  if(s.status==='error')return 'Conexão não verificada';
  if(!s.connected)return 'Conexão inativa';
  if(s.sync_error==='authorization_expired')return 'Autorização expirada';
  if(s.sync_error)return 'Falha na consulta horária';
  return '';
}
function workoutLength(value){
  const seconds=Math.round(Number(value)*60);
  if(!Number.isSafeInteger(seconds)||seconds<1)return 'Duração indisponível';
  const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60;
  return [h&&h+' h',m&&m+' min',s&&s+' s'].filter(Boolean).join(' ');
}
function duration(h){
  const minutes=Math.round(h*60);
  return Math.floor(minutes/60)+' h '+String(minutes%60).padStart(2,'0')+' min';
}

export function polarReadings(data,status,s,today=localDay()){
  const rows=status.sourceMetrics==='ready'?(data.sourceMetrics||[]).filter(r=>day(r.metric_date)!=='—'&&r.metric_date<=today):[];
  const steps=rows.filter(r=>polar(r)&&r.metric_type==='polar_step_samples_count'&&r.unit==='count'&&
    r.value!=null&&Number.isSafeInteger(Number(r.value))&&Number(r.value)>=0&&r.sample_count>0).sort(byDate)[0];
  const sessions=status.polarSessions==='ready'?(data.polarSessions||[]).filter(r=>day(r.workout_date)!=='—'&&r.workout_date<=today)
    .sort((a,b)=>b.workout_date.localeCompare(a.workout_date)||String(b.recorded_start).localeCompare(String(a.recorded_start))):[];
  const workout=sessions[0],count=sessions.filter(r=>r.workout_date===workout.workout_date).length;
  const time=workout?.recorded_start?.match(/T(\d\d:\d\d)/)?.[1];
  const nights=rows.filter(r=>r.metric_type==='sleep_duration_h'&&(polar(r)||/\bPolar\b/i.test(r.source_name))&&
    r.unit==='h'&&r.value>0&&r.value<=24&&['canonical','candidate'].includes(r.canonical_status)).sort(byDate);
  const sleep=nights[0],apple=sleep?.source_name?.includes('Apple');
  const coverage=new Set(nights.filter(r=>r.metric_date>=shift(today,-7)&&r.metric_date<today&&!r.known_partial).map(r=>r.metric_date)).size;
  const totals=polarTotalRows(rows),points=[...dailyPoints('total',{data:{total:totals}},today).values()].sort((a,b)=>b.date.localeCompare(a.date));
  const last=points[0],closed=points.find(r=>r.value!=null&&!r.partial);
  const source=last?.value!=null&&totals.find(r=>r.metric_date===last.date&&r.source_record_id===last.id);
  const synced=source?.flow_sync&&stamp(source.flow_sync)&&localDay(new Date(source.flow_sync))===last.date?stamp(source.flow_sync):'';
  const issue=connectionIssue(s);
  const stepsIssue=issue||(s?.activity_authorized===false?'Permissão pendente':s?.activity_status_unavailable?'Consulta indisponível':'');
  const unavailable=k=>status[k]==='ready'?'':status[k]==='error'?'Falha ao ler os dados':'Carregando…';
  const error=unavailable('sourceMetrics'),daily=diaryStatus(s);
  const technical=[
    steps&&'Passos · '+n(steps.sample_count)+' amostras'+(steps.source_name?' · '+steps.source_name:'')+' · '+received(steps),
    workout&&'Treino · '+received(workout),
    sleep&&'Sono · '+received(sleep),
    source&&'Gasto total · '+received(source)
  ].filter(Boolean);
  const slot=(key,label,value,lines,problem)=>`<div data-polar-reading="${key}"><div><b>${esc(label)}</b><strong>${esc(value||'Sem leitura')}</strong></div>${lines.filter(Boolean).map(line=>'<small>'+esc(line)+'</small>').join('')}${problem?'<small class="prAlert">'+esc(problem)+'</small>':''}</div>`;
  return `<section class="polarReadings" aria-label="Leituras do Polar">
    <h2>Polar · últimas leituras</h2>
    ${slot('steps','Passos',steps&&n(steps.value)+' passos',steps&&[day(steps.metric_date)+' · contagem parcial do Polar']||[],error||stepsIssue)}
    ${slot('training','Treino',workout&&workoutLength(workout.duration_minutes),
      workout&&[day(workout.workout_date)+(time?' às '+time:'')+' · '+count+(count===1?' sessão':' sessões')+' no dia']||[],unavailable('polarSessions')||issue)}
    ${slot('sleep','Sono',sleep&&duration(sleep.value),sleep&&[day(sleep.metric_date)+' · '+(apple?'Polar via Apple Saúde':'Polar Flow')+' · '+coverage+' de 7 noites']||[],error||(!apple&&issue))}
    ${slot('total','Gasto total',source&&n(last.value)+' kcal',[
      source&&(synced?synced:day(last.date))+(last.partial?' · parcial':' · fechado'),
      closed&&closed!==last&&'Último fechado · '+day(closed.date)+' · '+n(closed.value)+' kcal',
      last?.ambiguous&&'Totais divergentes · confira a origem',
      !error&&!points.some(r=>r.date===today&&r.value>0)&&'Hoje · saldo pendente',
      s?.diary?.status==='ok'?daily:null
    ],error||(s?.diary?.status!=='ok'&&daily)||(!daily&&'Sem confirmação da rotina diária'))}
    <details class="sourceMore" data-disclosure="polar-reading-details"><summary>Detalhes das leituras do Polar</summary>
      ${technical.map(line=>'<small>'+esc(line)+'</small>').join('')}
      <footer>Horários de São Paulo. Consultamos o gasto total no resumo de atividade do Polar a cada 30 minutos e os passos, treinos e sono a cada hora.</footer>
    </details>
  </section>`;
}
