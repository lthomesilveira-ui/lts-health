import { chromium } from 'playwright';

async function run(viewport,label,fixtureError=''){
  const browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
  const query=fixtureError?`?fixture=1&fixtureError=${encodeURIComponent(fixtureError)}#dados`:'?fixture=1#dados';
  await page.goto(`http://127.0.0.1:4173/${query}`,{waitUntil:'domcontentloaded'});
  await page.waitForSelector('#app:not(.hidden)');
  await page.waitForFunction(()=>document.querySelector('#screenHost h1')?.textContent==='Dados & fontes');

  const body=(await page.locator('#screenHost').textContent())||'';
  if(fixtureError==='sourceMetrics'){
    if(!body.includes('As origens das medidas não carregaram agora; os registros adicionais de treino continuam disponíveis.'))throw new Error(`${label}: partial sourceMetrics failure state missing`);
    if(body.includes('Dispositivo de teste'))throw new Error(`${label}: failed sourceMetrics displayed stale fixture provenance`);
    if(!body.includes('Polar Flow')||!body.includes('registros do treino'))throw new Error(`${label}: available workout evidence disappeared during sourceMetrics failure`);
  }else{
    const panel=(await page.locator('.provenancePanel').textContent())||'';
    if(!panel.includes('dados até 02/02/2026'))throw new Error(`${label}: real metric_date freshness missing`);
    if(!panel.includes('Os registros adicionais ficam separados dos resumos. Uma origem não é somada a outra automaticamente.'))throw new Error(`${label}: source separation note missing`);
    if(!body.includes('Passos, frequência cardíaca em repouso, variabilidade da frequência cardíaca, frequência respiratória, peso, volume de água e sono ficam separados até conferência'))throw new Error(`${label}: Apple plain-language validation scope drifted`);
    if(!body.includes('Fontes diferentes de sono e hidratação continuam separadas'))throw new Error(`${label}: sleep and hydration source separation guardrail missing`);
    if(!body.includes('O arquivo direto do MyFitnessPal é a fonte preferida'))throw new Error(`${label}: direct MyFitnessPal preference drifted`);
    if(!body.includes('Importações antigas recebidas pelo Apple Saúde ficam separadas até conferência'))throw new Error(`${label}: MyFitnessPal-via-Apple review boundary drifted`);
  }

  for(const forbidden of ['ActivitySummary','candidate','canonical','canônico','candidato','source_family','count/min']){
    if(body.includes(forbidden))throw new Error(`${label}: technical source language visible: ${forbidden}`);
  }
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
  if(overflow>3)throw new Error(`${label}: horizontal overflow ${overflow}px`);
  if(errors.length)throw new Error(`${label}: browser errors ${errors.join(' | ')}`);
  await browser.close();
}

await run({width:1280,height:900},'desktop');
await run({width:390,height:844},'mobile');
await run({width:390,height:844},'mobile-failed-sourceMetrics','sourceMetrics');
console.log('LTS Health data freshness smoke passed');

