// Synthetic diary only. Playwright serves the real modules and CSS in memory,
// without a server, network API, real clipboard, native dialog or user account.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const base='http://127.0.0.1:17590/v2/',index=read('index.html');
const styles=[...index.matchAll(/<link rel="stylesheet" href="\.\/([^"?]+)(?:\?[^"]*)?">/g)].map(match=>match[1]);
assert.ok(styles.includes('story.css'));
const css=styles.map(read).join('\n');
const errors=[],out=process.env.LTS_STORY_EVIDENCE_DIR;
if(out)mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.LTS_STORY_BROWSER_PATH||process.env.LTS_MEAL_BROWSER_PATH||undefined,args:['--disable-gpu']});
try{
  const context=await browser.newContext({viewport:{width:390,height:844},locale:'pt-BR',timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==new URL(base).origin)return route.abort();
    if(url.pathname==='/v2/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>LTS QA</title><style>'+css+'</style><body><div id="app"><main id="screenHost" style="margin:18px"></main></div></body></html>'});
    if(!/^\/v2\/(?:src|meal-pilot)\/[a-z0-9-]+\.js$/.test(url.pathname))return route.abort();
    return route.fulfill({contentType:'text/javascript',body:read(url.pathname.slice(4))});
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2031-03-14T14:00:00Z'));
  await page.goto(base+'?fixture=1');
  await page.evaluate(async()=>{
    const {state}=await import('./src/core.js');
    const {renderUsefulReports}=await import('./src/reports-screen.js');
    const {printCalendarReport,shareWeeklyStory}=await import('./src/calendar-report-view.js');
    for(const key of 'nutrition waterEntries mealEntries sourceMetrics metrics workouts sets exercises labs treatments regimens body segmental polarSessions nutritionPlans goals meals waterReferences docs uploads'.split(' ')){
      state.data[key]=[];state.domainStatus[key]='ready';
    }
    const day=i=>'2031-03-'+String(i).padStart(2,'0');
    state.data.nutrition=Array.from({length:8},(_,i)=>({nutrition_date:day(i+7),source:'Teste',source_record_id:'n'+i,calories_kcal:i===7?8000:1980,protein_g:126}));
    state.data.goals=[{effective_from:day(1),protein_g:140.2}];
    state.data.workouts=[{source_record_id:'session',is_canonical:true,workout_date:day(10),workout_type:'Teste',source:'Teste'}];
    state.data.waterEntries=[{entry_id:'drink',kind:'drink',entry_date:day(8),volume_ml:600}];
    state.data.sourceMetrics=[{metric_date:day(11),unit:'h',metric_type:'sleep_duration_h',canonical_status:'canonical',source_name:'Teste',value:6.9,source_record_id:'sleep'}];
    Object.defineProperty(navigator,'share',{value:async payload=>{window.intercepted=payload;}});
    window.print=()=>{window.printed=!!document.querySelector('body.ltsCalendarPrinting #calendarPrintRoot .ltsWeeklyPaper');};
    const host=document.getElementById('screenHost');
    const render=()=>{host.innerHTML=renderUsefulReports();};
    host.addEventListener('click',e=>{
      const share=e.target.closest('[data-story-share]');
      if(share)void shareWeeklyStory(share);
      if(e.target.closest('[data-calendar-print="story"]'))printCalendarReport(state.data,state.domainStatus,state.ui,undefined,{story:true});
    });
    window.openMonth=()=>{state.ui.calendarReportMode='month';render();};
    render();
  });
  const card=page.locator('[data-weekly-story]'),body=card.locator('[data-story-line]');
  assert.equal(await body.count(),5);
  const openStory=async()=>{
    await page.locator('[data-disclosure="report-reading-depth"] > summary').click();
    await page.locator('[data-disclosure="weekly-share"] > summary').click();
  };
  assert.equal(await card.isVisible(),false);
  assert.equal(await page.locator('[data-period-summary] [data-report-kpi]').count(),0);
  assert.equal(await page.locator('[data-report-coverage]').count(),3);
  await openStory();
  assert.equal(await page.locator('#screenHost table:visible').count(),0);
  assert.ok(await page.locator('#screenHost table').count()>0);
  const lines=await body.allTextContents();
  assert.match(lines[1],/1\.980 kcal por dia.*7 de 7/);
  assert.match(lines[2],/126 g por dia.*abaixo da meta de 140 g/);
  for(const [width,height] of [[320,740],[390,844],[393,650],[1440,920]]){
    await page.setViewportSize({width,height});
    await card.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    const layout=await card.evaluate(el=>({
      overflow:el.scrollWidth-el.clientWidth,actions:el.querySelector('.ltsStoryActions').getBoundingClientRect().bottom,
      targets:[...el.querySelectorAll('button,summary')].every(b=>b.getBoundingClientRect().height>=44)
    }));
    assert.ok(layout.overflow<=1&&layout.actions<height-60&&layout.targets,JSON.stringify({width,height,layout}));
    if(out&&width===390)await page.screenshot({path:out+'/relatorios-teste-390.png',scale:'css'});
  }
  await page.setViewportSize({width:390,height:844});
  // Existing history navigation and calendar controls remain public. Only
  // the full evidence and table workspaces should require expansion.
  for(const selector of ['#reviewTab-interval','#analysisPeriod','#calendar-selection',
    '[data-report-coverage="energy"]','#calendarReport [data-trends-window]','[data-report-section="reportEvidenceInsights"]']){
    assert.ok(await page.locator(selector).isVisible(),selector);
  }
  const full=page.locator('#calendarReport .ltsCalendarFullDetails');
  assert.equal(await full.evaluate(el=>el.open),false);
  await full.locator(':scope > summary').click();
  assert.equal(await page.locator('#calendarReport [data-calendar-metric="fiber"]').isVisible(),true);
  assert.equal(await page.locator('#calendar-source-protein').isVisible(),true);
  await full.locator(':scope > summary').click();
  const workspace=page.locator('[data-disclosure="report-workspace-routine"]');
  assert.equal(await workspace.evaluate(el=>el.open),false);
  await workspace.locator(':scope > summary').click();
  assert.ok(await page.locator('#screenHost table:visible').count()>0);
  await workspace.locator(':scope > summary').click();
  assert.equal(await page.locator('#screenHost table:visible').count(),0);
  await page.evaluate(()=>window.openMonth());
  await openStory();
  assert.deepEqual(await body.allTextContents(),lines,'Calendar selection must not alter the weekly story.');
  await card.locator('[data-story-share]').click();
  const shared=await page.evaluate(()=>window.intercepted);
  assert.deepEqual(Object.keys(shared),['text']);
  assert.match(shared.text,/07\/03\/2031 a 13\/03\/2031/);
  assert.deepEqual(shared.text.split('\n').slice(1),lines);
  await card.locator('[data-calendar-print="story"]').click();
  assert.equal(await page.evaluate(()=>window.printed),true);
  assert.deepEqual(await page.locator('#calendarPrintRoot [data-story-line]').allTextContents(),lines);
  await page.emulateMedia({media:'print'});
  const pdf=await page.pdf({format:'A4',preferCSSPageSize:true,printBackground:true});
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1);
  const words=spawnSync('pdftotext',['-','-'],{input:pdf,encoding:'utf8'});
  if(words.error?.code!=='ENOENT'){
    assert.equal(words.status,0);
    const flat=words.stdout.replace(/\s+/g,' ');
    for(const line of lines)assert.ok(flat.includes(line.replace(/\s+/g,' ')),line);
    assert.doesNotMatch(flat,/Compartilhar|Salvar PDF|Explorar período|8000|8\.000/);
  }
  if(out)writeFileSync(out+'/relatorios-teste.pdf',pdf);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  assert.equal(await page.locator('#calendarPrintRoot').count(),0);
  assert.equal(await page.title(),'LTS QA');
  assert.deepEqual(errors,[]);
  console.log('Weekly story passed at 320/390/393/1440 px, hidden tables, intercepted sharing, monthly selection, one-page A4 PDF and cleanup.');
}finally{await browser.close();}
