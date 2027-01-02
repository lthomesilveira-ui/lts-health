import {esc,fmtDate,fmtNum} from './core.js';
import {diaryReadings} from './week-model.js';
import {calendarReportCalendar,trainingReport} from './calendar-report-model.js';
import {nutritionVerdict} from './nutrition-verdict.js';
import {documentedNutritionPlanForDate} from './documented-nutrition-plan.js';

const topics={training:'Treinos',energy:'Calorias',protein:'Proteína',water:'Água',sleep:'Sono'};
const routes={training:'treinos',energy:'nutricao',protein:'nutricao',water:'nutricao',sleep:'dados'};
const routeLabels={treinos:'Abrir Treinos',nutricao:'Abrir Nutrição',dados:'Ver Dados e fontes'};
const integer=value=>fmtNum(value,0);
const duration=hours=>{
  const minutes=Math.round(hours*60),h=Math.floor(minutes/60),m=minutes%60;
  return [h&&h+' h',m&&m+' min'].filter(Boolean).join(' ');
};
function missing(key,why,route=routes[key]){
  return {key,before:topics[key]+' · '+why,route};
}
function workoutsLine(t){
  if(!t.available)return missing('training',t.status==='loading'?'carregando':'leitura indisponível','dados');
  if(!t.sessions)return missing('training',t.partial?'registros a conferir':'sem registro');
  const value=t.sessions===1?'1 treino':integer(t.sessions)+' treinos';
  const days=t.recordedDays===1?'1 dia':integer(t.recordedDays)+' dias';
  return {key:'training',before:'O diário mostra ',value,after:' em '+days,coverage:t.partial?'Parcial':''};
}
function proteinContext(row){
  if(!row?.target||row.delta==null||row.partial||row.count<5)return '';
  const goal=row.preview?'prévia':'meta';
  const sameDisplay=integer(row.target)===integer(row.value);
  const comparison=row.delta===0?'na':sameDisplay?'perto da':row.delta>0?'acima da':'abaixo da';
  return ', '+comparison+' '+goal+' de '+integer(row.target)+' g';
}
function metricLine(key,m,protein){
  if(m.status==='loading')return missing(key,'carregando','dados');
  if(m.incomplete||m.status!=='ready')return missing(key,'leitura incompleta','dados');
  if(!m.count||!Number.isFinite(m.value)){
    const review=m.points.some(p=>p.ambiguous||p.mealPending||p.needsReview);
    const reason=review?'registros a conferir':m.points.some(p=>p.partial)?'só registros parciais':'sem registro';
    return missing(key,reason);
  }
  const coverage=m.count+' de 7 dias';
  const value=integer(m.value);
  const [before,amount,after]={
    energy:['A média foi de ',value+' kcal por dia',''],
    protein:['A proteína ficou em ',value+' g por dia',proteinContext(protein)],
    water:['A média de água foi de ',value+' mL por dia',''],
    sleep:['O sono teve média de ',duration(m.value),'']
  }[key];
  return {key,before,value:amount,after,coverage};
}

// The story always ends yesterday in São Paulo. Moving the calendar, changing
// its origin or opening a monthly report must not silently change the story.
export function weeklyStory(data={},status={},today,selected){
  const calendar=calendarReportCalendar({},today);
  const week=diaryReadings(data,status,'7',calendar.today);
  const plan=documentedNutritionPlanForDate(data.nutritionPlans,calendar.today,status.nutritionPlans);
  const assessment=nutritionVerdict(week,data.goals||[],status,plan);
  const matches=selected?.bounds?.start===week.bounds.start&&selected?.bounds?.end===week.bounds.end;
  const sessions=matches?selected.training:trainingReport(data,status,calendar);
  const protein=assessment.rows.find(row=>row.key==='protein');
  const lines=[workoutsLine(sessions),...['energy','protein','water','sleep'].map(key=>metricLine(key,week.metrics[key],protein))];
  const {start,end}=week.bounds;
  return {lines,start,end,proteinOrigin:proteinContext(protein)?protein.origin:null,period:fmtDate(start)+' a '+fmtDate(end)};
}

function renderLine({key,before,value,after,coverage,route},print){
  const statement=esc(before)+(value?'<b>'+esc(value)+'</b>'+esc(after):'');
  const reading='<span data-story-line><span>'+statement+'</span>'+(coverage?' <small>· '+esc(coverage)+'</small>':'')+'</span>';
  const action=route&&!print;
  return '<li data-story-topic="'+key+'">'+(action?
    '<button type="button" data-route="'+route+'" aria-label="'+esc(before)+'. '+routeLabels[route]+'">'+reading+'<span aria-hidden="true">›</span></button>':reading)+'</li>';
}

export function renderWeeklyStory(story,{print=false}={}){
  const header='<header><h2>Minha semana</h2><p data-story-period>'+esc(story.period)+'</p></header>';
  const body='<ul>'+story.lines.map(line=>renderLine(line,print)).join('')+'</ul>';
  if(print)return '<article class="ltsWeeklyPaper"><p>LTS Health · Últimos 7 dias encerrados</p>'+header+body+'</article>';
  const native=typeof globalThis.navigator?.share==='function';
  const origin=story.proteinOrigin?'<details class="ltsStoryOrigin"><summary>Referência de proteína</summary><p data-reference-origin>'+esc(story.proteinOrigin)+'</p></details>':'';
  return '<article class="ltsWeeklyStory" data-weekly-story aria-label="Últimos 7 dias encerrados">'+header+
    '<p class="ltsStoryLabel">Últimos 7 dias encerrados</p>'+body+
    '<div class="ltsStoryActions"><button type="button" data-story-share="'+(native?'native':'copy')+'">'+
    (native?'Compartilhar':'Copiar texto')+'</button>'+
    '<button type="button" data-calendar-print="story" aria-label="Imprimir ou salvar PDF da semana">Salvar PDF</button></div>'+
    '<p data-story-status role="status" aria-live="polite"></p>'+
    '<textarea hidden readonly aria-label="Resumo para copiar" data-story-copy rows="6"></textarea>'+origin+'</article>';
}
