import {checkOpeningText} from './native-diary-auth.mjs';
// Run only in the existing read-only browser context. Compare in the page
// so no health values, targets, text or identifiers appear in job output.
export async function checkWeeklyAgreement(page){
  await page.waitForFunction(()=>{
    const root=document.querySelector('.wkHome');
    if(!root||root.querySelector('.wkSync')||root.querySelectorAll('.wkGap').length!==3)return false;
    const read=(key)=>root.querySelector('.wkClosed [data-week-id="'+key+'"] strong')?.textContent;
    const series=['energy','protein','water'].map(read);
    if(series.some(s=>!s||s.includes('Buscando')))return false;
    const range=root.querySelector('.wkClosed')?.previousElementSibling?.textContent;
    if(!range||/\b[01]\/1\b|Fonte indisponível/i.test(root.innerText))return false;
    if(root.querySelector('[data-training-dates]')?.innerText!==range)return false;
    const preview=!!root.querySelector('.wkReferences');
    if(root.querySelectorAll('.wkPreview').length!==(preview?3:0))return false;
    window.__closedWeek={series,range};
    return true;
  },null,{timeout:30000});
  await page.evaluate(()=>location.hash='nutricao');
  await page.waitForSelector('[data-nutrition-week]',{timeout:60000});
  const nutrition=await page.evaluate(()=>{
    const {series}=window.__closedWeek;
    const text=document.querySelector('[data-nutrition-week]').textContent;
    if(!document.querySelector('[data-nutrition-window][data-period="7"][aria-pressed="true"]')||!document.querySelector('[data-nutrition-verdict]')?.innerText)return false;
    return series.every(s=>s==='Sem registro'||text.includes(s))&&!/\b[01]\/1\b|Sem meta neste dia/i.test(document.querySelector('#screenHost').innerText);
  });
  if(!nutrition)throw new Error('Nutrition disagrees with the daily diary. Private values withheld.');
  await page.evaluate(()=>location.hash='analise');
  await page.waitForSelector('#calendarReport .ltsReportKpis',{timeout:60000});
  const agreement=await page.evaluate(()=>{
    const {series,range}=window.__closedWeek;
    delete window.__closedWeek;
    const report=document.querySelector('#calendarReport');
    const dates=report.querySelector('.ltsReportHeading h2').getAttribute('aria-label');
    const actual=['energy','protein'].map(k=>report.querySelector('[data-report-kpi="'+k+'"] b').textContent);
    actual.push(report.querySelector('[data-report-signal="water"] b').textContent);
    return dates.replace(/^(\d{2}\/\d{2})\/\d{4}/,'$1')===range&&
      actual.every((s,i)=>series[i]==='Sem registro'?['—','Sem média'].includes(s):series[i].split(' ')[0]===s.split(' ')[0]);
  });
  if(!agreement)throw new Error('Closed dates or averages disagree. Private values withheld.');
  console.log('Daily balances visible, closed dates and food, protein and water averages agree on Hoje, Nutrition and Reports.');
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
  await ready('treinos','.ltsTrainingReference [data-training-verdict]');
  await ready('evolucao','[data-weight-verdict]');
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
    const text=root.querySelector('[data-bio-conditions]')?.innerText;
    const suggestion=root.querySelector('[data-next-measurement] time');
    const from=suggestion?.parentElement.parentElement.innerText.match(/bioimpedância de (\d{2})\/(\d{2})\/(\d{4})/);
    return from&&Date.parse(suggestion.dateTime)-Date.parse([from[3],from[2],from[1]].join('-'))===28*86400000&&
      !!root.querySelector('.compositionMetricDelta')&&/hidratação.*horário.*manhã.*jejum.*treinar/.test(text)&&
      !/necessárias duas medições|Sem par comparável/.test(root.innerText);
  }))throw Error('Composition pair, measurement context or suggested date missing.');
  await ready('saude','#labVerdictTitle');
  if(!await page.evaluate(()=>{
    const overview=document.querySelector('.ltsLabVerdict'),marker=document.querySelector('.ltsLabsHero');
    const count=overview.querySelectorAll('.ltsLabVerdictChanges button').length;
    return !!overview.querySelector('time')&&overview.getBoundingClientRect().top<marker.getBoundingClientRect().top&&count>0&&count<=3;
  }))throw Error('Latest collection and comparable changes did not precede the marker.');
  await ready('tratamentos','[data-protocol-verdict]');
  if(!await page.evaluate(()=>{
    const cards=[...document.querySelectorAll('.protocolSummaryCard')];
    const timing=[...document.querySelectorAll('[data-latest-applications] [data-protocol-dates]')];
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
  console.log('P1 WebKit opening verdicts, weight age, bioimpedance context and date, latest laboratory overview, protocols and visible version verified.');
}
