import {checkOpeningText} from './native-diary-auth.mjs';
// Run only in the existing read-only browser context. Compare in the page
// so no health values, targets, text or identifiers appear in job output.
export async function checkWeeklyAgreement(page){
  const week=page.locator('[data-disclosure="day-week"]');
  if(!await week.evaluate(el=>el.open))await week.locator(':scope > summary').click();
  await page.waitForFunction(()=>{
    const root=document.querySelector('.wkHome');
    if(!root||root.querySelector('.wkSync')||root.querySelectorAll('.wkGap').length!==3)return false;
    const read=(key)=>root.querySelector('.wkClosed [data-week-id="'+key+'"] strong')?.textContent;
    const series=['energy','protein','water'].map(read);
    if(series.some(s=>!s||s.includes('Buscando')))return false;
    const range=root.querySelector('[data-week-range]')?.textContent;
    if(!range||/\b[01]\/1\b|Fonte indisponível/i.test(root.innerText))return false;
    const dates=root.querySelector('[data-training-dates]');
    if(dates&&dates.innerText!==range)return false;
    if(root.querySelector('.wkWaterWeekly,.wkWater [data-weekly],.wkHome > .wkLink:not([data-week-pane="session"])'))return false;
    const recovery=root.querySelector('[data-recovery-insight]');
    if(recovery&&!recovery.querySelector('.wkChange'))return false;
    const preview=!!root.querySelector('.wkReferences');
    if(root.querySelectorAll('.wkPreview').length!==(preview?3:0))return false;
    window.__closedWeek={series,range};
    return true;
  },null,{timeout:30000});
  await page.evaluate(()=>location.hash='nutricao');
  await page.waitForSelector('[data-nutrition-verdict]',{timeout:60000});
  const nutrition=await page.evaluate(()=>{
    const host=document.querySelector('#screenHost');
    return host.querySelector('[data-nutrition-verdict]')?.innerText.trim()&&!!host.querySelector('[data-nutrition-water]')&&
      !host.querySelector('[data-nutrition-week],[data-nutrition-window],[data-disclosure="nutrition-trends"],[data-trend-card]')&&
      !/\b[01]\/1\b|Sem meta neste dia/i.test(host.innerText);
  });
  if(!nutrition)throw new Error('Nutrition must keep the diary and omit trend summaries.');
  const nav=page.viewportSize().width<=840?'#mobileNav':'#primaryNav';
  await page.locator(nav+' [data-route="tendencias"]').click();
  const weekPeriod=page.locator('[data-trend-period="7"]');
  await weekPeriod.waitFor({timeout:60000});
  if(await weekPeriod.getAttribute('aria-pressed')!=='true')await weekPeriod.click();
  await page.waitForSelector('[data-trend-period="7"][aria-pressed="true"]',{timeout:60000});
  const cards=await page.locator('.ltsTrends [data-trend-card]').evaluateAll(nodes=>nodes.map(n=>n.dataset.trendCard).sort());
  if(cards.join(',')!=='energy,protein,sleep,training,weight')throw Error('Missing or duplicated metric on Trends.');
  await page.evaluate(()=>location.hash='analise');
  await page.waitForSelector('#calendarReport [data-report-scope]',{timeout:60000});
  const agreement=await page.evaluate(()=>{
    const {series,range}=window.__closedWeek;
    delete window.__closedWeek;
    const report=document.querySelector('#calendarReport');
    const dates=report.querySelector('.ltsReportHeading h2').getAttribute('aria-label');
    const actual=['energy','protein'].map(k=>report.querySelector('[data-calendar-metric="'+k+'"] .ltsCalendarMetricValue').textContent);
    actual.push(report.querySelector('[data-calendar-metric="water"] .ltsCalendarMetricValue').textContent);
    return dates.replace(/^(\d{2}\/\d{2})\/\d{4}/,'$1')===range&&
      actual.every((s,i)=>series[i]==='Sem registro'?s==='Sem dado':series[i].split(' ')[0]===s.split(' ')[0]);
  });
  if(!agreement)throw new Error('Closed dates or averages disagree. Private values withheld.');
  console.log('Nutrition retains the diary, Trends has five unique metrics and closed averages agree on Hoje and Reports.');
}

// Compare only within the protected browser and return a boolean. The job log
// must not include health records, document dates, or personal targets.
export async function checkVerdicts(page,build){
  const ready=async(route,selector)=>{
    await page.evaluate(route=>{location.hash=route;},route);
    await page.locator(selector).first().waitFor({timeout:60000});
    if(selector.includes('ltsPageHeader')||selector==='[data-weight-verdict]')return checkOpeningText(page,selector);
    const ok=await page.evaluate(selector=>{
      const el=document.querySelector(selector);
      return !!el?.innerText.trim()&&el.getBoundingClientRect().width>0&&el.scrollWidth<=el.clientWidth+2;
    },selector);
    if(!ok)throw new Error('Missing or clipped opening verdict on '+route);
  };
  await ready('treinos','.ltsTrainingReference [data-coach-verdict]');
  if(await page.locator('[data-coach-pace],[data-coach-week],[data-disclosure="coach-consistency"],[data-disclosure="coach-volume"],.v2TrainWeek,[data-trend-card]').count())throw Error('Training duplicates a trend summary.');
  const latest=page.locator('[data-coach-latest]');
  if(!await latest.evaluate(el=>el.open))await latest.locator(':scope > summary').click();
  await page.locator('[data-training-verdict]').first().waitFor();
  await checkTrainingRecords(page);
  await ready('evolucao','[data-weight-verdict]');
  await page.locator('[data-evolution-week]').filter({hasText:'7 dias encerrados'}).waitFor({timeout:30000});
  const weight=await page.evaluate(()=>{
    const day=document.querySelector('[data-weight-verdict]').innerText.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if(!day)return false;
    const now=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric'}).format();
    const age=(Date.parse(now)-Date.parse([day[3],day[2],day[1]].join('-')))/86400000;
    return age<=7||document.querySelector('[data-weight-verdict]').innerText.includes('há '+age+' dias')&&!!document.querySelector('.weightEntry');
  });
  if(!weight)throw Error('Weight age and action did not match the measurement.');
  await ready('bio','[data-composition-view="overview"] .ltsPageHeader p');
  if(!await page.evaluate(()=>{
    const root=document.querySelector('[data-composition-view="overview"]');
    const text=root.querySelector('[data-bio-conditions]')?.textContent;
    const suggestion=root.querySelector('[data-next-measurement] time');
    const from=suggestion?.parentElement.parentElement.innerText.match(/bioimpedância de (\d{2})\/(\d{2})\/(\d{4})/);
    return from&&Date.parse(suggestion.dateTime)-Date.parse([from[3],from[2],from[1]].join('-'))===28*86400000&&
      !root.querySelector('.compositionMetricDelta,.ltsCompositionChange,[data-trend-card]')&&!!root.querySelector('[data-disclosure="measurement-records"]')&&/hidratação.*horário.*manhã.*jejum.*treinar/.test(text)&&
      !/necessárias duas medições|Sem par comparável/.test(root.innerText);
  }))throw Error('Measurement records, context or suggested date missing, or duplicated trend found.');
  await ready('saude','#labVerdictTitle');
  if(!await page.evaluate(()=>{
    const overview=document.querySelector('.ltsLabVerdict'),marker=document.querySelector('.ltsLabsHero');
    const count=overview.querySelectorAll('.ltsLabVerdictChanges button').length;
    return !!overview.querySelector('time')&&!marker&&document.querySelector('#productLabMarkerSelect')?.value===''&&!!document.querySelector('[data-lab-catalogue]')&&count>0&&count<=3;
  }))throw Error('Latest collection and comparable changes did not precede the marker.');
  await ready('tratamentos','[data-protocol-verdict]');
  const catalog=page.locator('[data-disclosure="protocol-catalog"]');
  if(await catalog.count()&&!await catalog.evaluate(el=>el.open))await catalog.locator(':scope > summary').click();
  const applications=page.locator('[data-disclosure="protocol-applications"]');
  if(!await applications.evaluate(el=>el.open))await applications.locator(':scope > summary').click();
  await page.locator('[data-latest-applications]').waitFor();
  if(!await page.evaluate(()=>{
    const cards=[...document.querySelectorAll('.protocolSummaryCard')];
    const timing=[...document.querySelectorAll('[data-latest-applications] [data-protocol-dates]')];
    const forecasts=[...document.querySelectorAll('[data-upcoming-kind]')].map(e=>e.dataset.upcomingKind);
    if(new Set(forecasts).size!==forecasts.length||document.querySelector('.careMessages'))return false;
    return cards.length&&cards.every(c=>c.querySelector('[data-protocol-dates]'))&&timing.length&&timing.every(el=>{
      if(el.dataset.protocolDates!=='estimate')return ['scheduled','unknown'].includes(el.dataset.protocolDates);
      const [next,last]=[...el.innerText.matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)].map(m=>Date.parse([m[3],m[2],m[1]].join('-')));
      const days=Number(el.innerText.match(/intervalo documentado de (\d+)/)?.[1]);
      return days>0&&(next-last)===days*86400000;
    });
  }))throw Error('Protocol rows or interval math missing.');
  const estimated=await page.locator('[data-latest-applications] [data-protocol-dates=estimate]').count();
  console.log(estimated?'Documented next dates verified in protected session.':'Protocol dates checked, no current interval estimate.');
  await ready('dados','[data-app-version]');
  if(!(await page.locator('[data-app-version]').innerText()).endsWith(build.slice(build.lastIndexOf('.'))))throw Error('Visible version differs from deployed build.');
  if(!await page.evaluate(()=>{
    const summary=document.querySelector('.dsCoverage');
    const water=summary?.querySelector('[data-water-priority]');
    const sources=[...document.querySelectorAll('.dsCoverage [data-source-key]')];
    return !water?.getClientRects().length&&sources.length>=5&&new Set(sources.map(el=>el.dataset.sourceKey)).size===sources.length&&
      sources.every(el=>
        el.querySelector('details > summary i[aria-label]')&&el.querySelector('details > summary small')?.innerText&&
        (!['late','waiting','unknown'].includes(el.dataset.freshness)||el.querySelectorAll(':scope > button').length===1));
  }))throw Error('Source recency or follow-up actions missing, or water headline still visible.');
  const navigation=await page.evaluate(()=>{
    const keys=id=>[...document.querySelectorAll(id+' [data-route]')].map(b=>b.dataset.route);
    return keys('#mobileNav').join(',')==='hoje,nutricao,treinos,tendencias,evolucao,mais'&&
      keys('#moreSheet').join(',')==='bio,saude,analise,tratamentos,dados'&&
      document.querySelectorAll('#moreSheet .sheetPanel button:not(#closeMore)').length===5&&
      !!document.querySelector('#screenHost [data-all-records]');
  });
  if(!navigation)throw Error('Mobile destinations or complete record access did not match.');
  console.log('P2 WebKit: unique navigation, closed week on Evolution, no preselected lab marker and data history entry verified.');
  console.log('P1 WebKit opening verdicts, weight age, bioimpedance context and date, latest laboratory overview, protocols and visible version verified.');
}

// Navigate the actual session list. All IDs, dates and values stay in the
// read-only page. Find a usable pair instead of hardcoding one person's log.
export async function checkTrainingRecords(page){
  const progress=page.locator('details[data-training-verdict]');
  if(!await progress.evaluate(element=>element.open))await progress.locator(':scope > summary').click();
  const accounted=await page.evaluate(async()=>{
    const {workoutRows,exercisesFor}=await import('./src/core.js');
    const selected=document.querySelector('.ltsTrainingReference')?.dataset.workoutId;
    const workout=workoutRows().find(w=>w.source_record_id===selected);
    const verdict=document.querySelector('[data-training-verdict]');
    const unpaired=verdict?.hasAttribute('data-training-incomplete');
    if(unpaired&&verdict.querySelector('summary')?.innerText.trim()!=='Sem comparação segura')return false;
    const compared=unpaired?0:Number(verdict?.querySelector('small')?.innerText.match(/^(\d+) de /)?.[1]);
    const reasons=verdict?.querySelector('[data-training-reasons]')?.innerText||'';
    const groups=reasons?reasons.split(' • '):[];
    if(groups.some(s=>!/^\d+ exercícios? · \S/.test(s)))return false;
    const omitted=groups.reduce((n,s)=>n+Number(s.split(' ')[0]),0);
    return !!workout&&compared+omitted===exercisesFor(workout).length;
  });
  if(!accounted)throw Error('Session verdict did not account for all exercises.');
  // Inspect a reference-only pair and a compatible pair whenever the current
  // history has either. Keep the actual identities and observations in-page.
  const cases=await page.evaluate(async()=>{
    const {state,workoutRows,exercisesFor}=await import('./src/core.js');
    const {workingSetReader,genericMachine}=await import('./src/training-working-sets.js');
    const available=new Set();
    for(const workout of workoutRows()){
      const read=workingSetReader(workout,state.data,state.domainStatus);
      for(const ex of exercisesFor(workout)){
        const pair=read(ex);
        if(pair.kind==='matched')available.add('matched');
        if(pair.kind==='descriptive'&&pair.previous)available.add(genericMachine(ex.machine)?'generic':'descriptive');
      }
      if(available.has('matched')&&available.has('generic'))break;
    }
    return [...available].filter(k=>k!=='descriptive'||!available.has('generic'));
  });
  if(!cases.length)throw Error('No historical pair was available for verification.');
  for(const target of cases){
    await checkHistoricalPair(page,target);
    console.log(target==='matched'?'Historical pair, dates, values and directional verdict verified.':
      'Historical reference verified with both observations and no delta or verdict.');
  }
  await page.locator('.trainingRecords').click();
  await page.locator('.ltsExerciseDirectory [data-depth-exercise]').first().waitFor();
  const directoryOK=await page.evaluate(async()=>{
    const {workoutRows,exercisesFor}=await import('./src/core.js');
    const {exerciseKey}=await import('./src/training-working-sets.js');
    const totals=new Map();
    for(const workout of workoutRows())for(const ex of exercisesFor(workout)){
      const k=exerciseKey(ex.exercise);
      if(k)totals.set(k,(totals.get(k)||0)+1);
    }
    const list=[...document.querySelectorAll('.ltsExerciseDirectory [data-depth-exercise]')];
    for(const row of list){
      const k=exerciseKey(row.querySelector('b').textContent);
      if(totals.get(k)!==parseInt(row.querySelector('small').textContent,10))return false;
      totals.delete(k);
    }
    return !totals.size;
  });
  if(!directoryOK)throw Error('Exercise history does not reconcile after grouping labels.');
  console.log('All session exercises accounted for; directory labels and occurrence counts verified in protected session.');
}

async function checkHistoricalPair(page,target){
  await page.locator('#training-tab-history').click();
  await page.locator('#productTrainingQuery').waitFor();
  const found=await page.evaluate(async target=>{
    const {state,workoutRows,exercisesFor,fmtDate}=await import('./src/core.js');
    const {workingSetReader,genericMachine}=await import('./src/training-working-sets.js');
    for(const workout of workoutRows()){
      const read=workingSetReader(workout,state.data,state.domainStatus);
      if(!exercisesFor(workout).some(e=>{
        const pair=read(e);
        return target==='matched'?pair.kind==='matched':pair.kind==='descriptive'&&pair.previous&&(target!=='generic'||genericMachine(e.machine));
      }))continue;
      const search=document.getElementById('productTrainingQuery');
      search.value=fmtDate(workout.workout_date);
      search.dispatchEvent(new Event('input',{bubbles:true}));
      const row=[...document.querySelectorAll('.ltsTrainingHistory [data-depth-workout]')].find(b=>b.dataset.depthWorkout===workout.source_record_id);
      row?.click();
      return !!row;
    }
    return false;
  },target);
  if(!found)throw Error('No historical session with the requested pair could be opened.');
  await page.locator('#training-tab-exercises').click();
  await page.locator('.ltsRefExerciseCard [data-work-set-previous]').first().waitFor();
  const valid=await page.evaluate(async target=>{
    const {state,workoutRows,exercisesFor,fmtDate,fmtNum}=await import('./src/core.js');
    const {workingSetReader,genericMachine}=await import('./src/training-working-sets.js');
    const root=document.querySelector('.ltsTrainingReference');
    const selected=workoutRows().find(w=>w.source_record_id===root?.dataset.workoutId);
    if(!selected)return false;
    const read=workingSetReader(selected,state.data,state.domainStatus);
    const cards=[...root.querySelectorAll('.ltsRefExerciseCard')];
    return exercisesFor(selected).some((exercise,i)=>{
      const {current,previous,kind}=read(exercise);
      if(!previous||kind!==(target==='matched'?'matched':'descriptive')||(target==='generic'&&!genericMachine(exercise.machine)))return false;
      const box=cards[i]?.querySelector('[data-work-set-comparison]');
      if(!box)return false;
      const change=box.querySelector('[data-work-set-change]');
      const check=(sel,point)=>{
        const node=box.querySelector(sel),value=node?.querySelector('strong')?.textContent||'';
        const unit=({kg:'kg',lb:'lb',lb_per_side:'lb por lado',plate_index:'placas'})[point.unit];
        const reps=Number.isFinite(Number(point.reps))?fmtNum(Number(point.reps),0,10):point.reps;
        const quantity=Number(point.reps)===1?' repetição':' repetições';
        return !!unit&&node?.querySelector('time')?.innerText===fmtDate(point.date)&&
          value===(point.approximate?'≈ ':'')+fmtNum(point.weight,0,20)+' '+unit+' × '+reps+quantity;
      };
      const row=cards[i].querySelector('.ltsRefSetTable [data-work-set-current]');
      const currentUnit=({kg:'kg',lb:'lb',lb_per_side:'lb por lado',plate_index:'placas'})[current.unit];
      const expectedLoad=(current.approximate?'≈ ':'')+fmtNum(current.weight,0,20)+' '+currentUnit;
      const count=row?.querySelector('i')?.firstChild?.textContent;
      if(!row||box.querySelector('[data-work-set-current]')||row.querySelector('b')?.textContent!==expectedLoad||
        Number(count?.replace(',','.'))!==current.reps||row.querySelector('span')?.textContent!==box.querySelector('[data-current-step]')?.dataset.currentStep||
        root.querySelector('.sessionInfo time')?.textContent!==fmtDate(current.date)||!check('[data-work-set-previous]',previous))return false;
      if(target!=='matched')return !change&&box.innerText.includes('Só referência')&&
        !/Mudança desde|Mesma carga e repetições|[+−]\d|caiu|subiu|manteve|misto/i.test(box.innerText);
      const dw=current.weight-previous.weight,dr=current.reps-previous.reps;
      const verdict=dw*dr<0?'misto':dw>0||dr>0?'subiu':dw<0||dr<0?'caiu':'manteve';
      const signed=value=>(value>0?'+':'−')+fmtNum(Math.abs(value),0,6);
      const unit=({kg:'kg',lb:'lb',lb_per_side:'lb por lado',plate_index:'placas'})[current.unit];
      const delta=[dw?signed(dw)+' '+unit:'',dr?signed(dr)+(Math.abs(dr)===1?' repetição':' repetições'):''].filter(Boolean);
      const expected=delta.length?'Mudança desde a série anterior · '+delta.join(' · ')+' · '+verdict:'Mesma carga e repetições da sessão anterior';
      const direction={manteve:'same',subiu:'up',caiu:'down',misto:'mixed'}[verdict];
      return change?.textContent===expected&&change.dataset.workSetChange===direction&&change.getBoundingClientRect().height>0;
    });
  },target);
  if(!valid)throw Error('Historical comparison or its reference did not reconcile.');
}
