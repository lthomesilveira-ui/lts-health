// Fully offline, synthetic regression screenshots of the shipped mobile routes.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {reviewService} from './synthetic-review-service.mjs';
import {makeDashboardFixture} from '../preview/compact-evidence/tests/health-dashboard-render-test.mjs';
const today='2026-12-28',root=fileURLToPath(new URL('./',import.meta.url)),base='http://localhost:17971/v2/';
const out='artifacts/reading';fs.mkdirSync(out,{recursive:true});
const {db,date}=makeDashboardFixture(today);
db.health_daily_nutrition=db.health_daily_nutrition.filter(r=>r.source==='Synthetic A food'&&r.nutrition_date<today&&r.nutrition_date>=date(80)).map((r,i)=>({...r,source:'MyFitnessPal',calories_kcal:2011+i%6*84,protein_g:107+i%4*12,water_ml:null}));
db.health_source_daily_metrics=db.health_source_daily_metrics.filter(r=>r.source_name==='Synthetic A watch'&&r.metric_date<today&&r.metric_date>=date(80)).map(r=>({...r,source_name:'Relógio'}));
db.health_body_composition.forEach(r=>Object.assign(r,{source:'Bioimpedância',device_name:'Balança'}));
db.health_workouts.forEach(r=>Object.assign(r,{workout_type:'Musculação',location:'Academia Central',source:'Diário'}));
db.health_workout_exercises.forEach(r=>Object.assign(r,{exercise:['Supino reto','Supino inclinado','Elevação lateral'][r.order_index-1],machine:'Halteres'}));
db.health_lab_results.forEach((r,i)=>Object.assign(r,{biomarker:['Ferro','Vitamina D','Zinco'][Math.floor(i/2)],laboratory:'Laboratório',source:'Laudo',method:'Método A'}));
db.health_lab_results.at(-1).result_numeric=22;db.health_lab_results.at(-1).result_raw='22';
db.health_documents=[];db.health_polar_sessions=[];
db.health_medication_regimens=[{source_record_id:'sample',medication:'Protocolo A',frequency_raw:'semanal'}];
db.health_medication_events=[{medication:'Protocolo A',event_type:'application',event_date:date(3),source_record_id:'sample-event'}];
db.health_personal_goals[0].calories_kcal=2400;
db.health_meal_diary=['breakfast','lunch'].map((slot,i)=>({
  entry_id:'a53c4ae2-9796-4f42-8578-08f1a70b40b'+i,user_id:'synthetic-review-user',kind:'meal',entry_date:today,created_at:today+(i?'T15:20:00Z':'T11:18:00Z'),meal_slot:slot,photo_used:false,shortcut_name:null,reverses:null,
  items:[i?{food:'Frango com arroz e feijão',grams:410,kcal:615,protein:49,carbs:80,fat:11,fiber:6}:{food:'Omelete com pão',grams:165,kcal:358,protein:21,carbs:28,fat:18,fiber:2}]
}));
db.health_water_diary=[{entry_id:'day-water',entry_date:today,kind:'drink',volume_ml:950,scope:'live',user_id:'synthetic-review-user'}];
for(let i=1;i<=14;i++)db.health_water_diary.push({entry_id:'water-'+i,entry_date:date(i),kind:'drink',volume_ml:1750+250*(i%3),scope:'live',user_id:'synthetic-review-user'});
const sdk=reviewService(db),browser=await chromium.launch({args:['--disable-gpu']});
const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,timezoneId:'America/Sao_Paulo',serviceWorkers:'block'});
await context.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(route.request().method()!=='GET')return route.abort();
  if(u.pathname.endsWith('/supabase.js'))return route.fulfill({body:sdk,contentType:'application/javascript'});
  if(!u.href.startsWith(base))return route.abort();
  const file=path.resolve(root,u.pathname.slice(4)||'index.html');
  return file.startsWith(root)&&fs.existsSync(file)?route.fulfill({path:file}):route.abort();
});
const evidence={},issues=[];
try{
for(const name of ['hoje','nutricao','treinos','evolucao','bio','saude','analise','tratamentos','dados','timeline']){
 const page=await context.newPage();page.on('pageerror',e=>issues.push(name+' '+e.message.slice(0,120)));
 await page.clock.setFixedTime(new Date(today+'T17:00:00Z'));
 await page.goto(base+'#'+name);
 await page.waitForSelector('#screenHost [data-reading-about]',{state:'attached',timeout:4500}).catch(()=>issues.push(name+' missing About'));
 await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(550);
 const r=evidence[name]=await page.evaluate(()=>{
   const host=document.querySelector('#screenHost')||document.body;
   return {build:document.querySelector('[name=lts-build]')?.content,route:location.hash,text:host.innerText,overflow:document.documentElement.scrollWidth-innerWidth,
    about:host.querySelectorAll('details[data-reading-about]:not([open])').length,meals:host.querySelectorAll('[data-meal-block]').length,
    totals:host.querySelectorAll('[data-report-kpi]').length,labs:Number(host.querySelector('[data-lab-total]')?.dataset.labTotal),
    groups:[...host.querySelectorAll('[data-tier] summary b')].map(e=>Number(e.textContent)),writes:window.__reviewWrites?.length,denied:window.__reviewDenied?.length};
 });
 if(r.writes!==0||r.denied!==0||r.overflow>1||r.about!==1||r.route!=='#'+name||(r.text.match(/Sobre estes dados/g)||[]).length!==1)issues.push(name+' integrity or layout');
 if(['hoje','nutricao'].includes(name)&&(r.meals!==4||(r.text.match(/\b973\b/g)||[]).length!==1))issues.push(name+' diary');
 if(name==='nutricao'){
   const placed=await page.locator('[data-nutrition-verdict]').evaluate(el=>{
     const s=getComputedStyle(el),b=el.getBoundingClientRect();
     return b.height>12&&b.top>0&&b.bottom<document.querySelector('[data-fast-search]').getBoundingClientRect().top&&s.opacity==='1'&&s.visibility==='visible'&&el.contains(document.elementFromPoint(b.left+8,b.top+b.height/2));
   });
   if(!placed||[358,615].some(x=>r.text.split(String(x)+' kcal').length!==2))issues.push('daily action or duplicate subtotals');
 }
 if(name==='hoje'&&/últimos 7 dias|últimas 4 semanas|confiança baixa/i.test(r.text))issues.push(name+' time');
 if(name==='analise'&&(r.totals!==4||!r.text.includes('Ver detalhes do período')||!r.text.includes('2.000')))issues.push('period summary');
 if(name==='saude'&&(!r.labs||r.groups.reduce((x,y)=>x+y,0)!==r.labs))issues.push('labs');
 if(name==='dados'&&/https?:|source_record_id/.test(r.text))issues.push('technical inventory');
 await page.screenshot({path:out+'/'+name+'.png',animations:'disabled'});
 if(name==='hoje'||name==='nutricao'){
   await page.locator('[data-meal-diary]').first().evaluate(el=>el.scrollIntoView({block:'center'})).catch(()=>{});
   await page.waitForTimeout(450);await page.screenshot({path:out+'/'+name+'-diario.png',animations:'disabled'});
 }
 await page.close();
}
}finally{await browser.close();fs.writeFileSync(out+'/checks.json',JSON.stringify({issues,evidence},null,2));}
if(issues.length)throw Error(issues.join(', '));
console.log('10 synthetic screens at 390 px, daily totals, archive, labs, read-only and About passed.');
