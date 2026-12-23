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
    window.__closedWeek={series,range};
    return true;
  },null,{timeout:30000});
  await page.evaluate(()=>location.hash='nutricao');
  await page.waitForSelector('[data-nutrition-week]',{timeout:60000});
  const nutrition=await page.evaluate(()=>{
    const {series}=window.__closedWeek;
    const text=document.querySelector('[data-nutrition-week]').textContent;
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
