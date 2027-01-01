// Run on a local Pages build or pass --published. Only the HTML, JS and
// styles are live. The account and persistent browser storage are disposable.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium,webkit,devices} from 'playwright';
import {reviewService} from '../synthetic-review-service.mjs';

const live=process.argv.includes('--published');
const base=live?'https://lthomesilveira-ui.github.io/lts-health/v2/':'http://127.0.0.1:17549/v2/';
const root=path.resolve(process.env.LTS_MEAL_BUILD||fileURLToPath(new URL('../',import.meta.url)));
const engine=process.env.LTS_MEAL_BROWSER==='webkit'?webkit:chromium;
const dir=process.env.LTS_TEST_CAPTURE;
const build=(await readFile(new URL('../index.html',import.meta.url),'utf8')).match(/name="lts-build" content="([^"]+)"/)[1];
const width=390,height=844,timezoneId='America/Sao_Paulo',now='2027-01-01T12:00:00-03:00';
const log={build,base,engine:engine.name(),width,height,timezoneId,now,synthetic:true,assets:{},queries:{},aliases:{},checks:[],blocked:[],errors:[]};
if(dir)await mkdir(dir,{recursive:true});

const ml=(food,unitCount,kcal)=>({food,grams:null,unitOnly:true,unitCount,unitLabel:'ml',kcal,protein:1,carbs:12,fat:0});
const entry=(day,item)=>({user_id:'synthetic-review-user',entry_date:day,entry_id:'test-'+day,
 kind:'meal',meal_slot:'snack',created_at:day+'T16:00:00-03:00',items:[item]});
const history=[
 entry('2026-12-30',ml('Cerveja Aurora',350,140)),
 entry('2026-12-29',ml('Cerveja Aurora',600,240)),
 entry('2026-12-28',ml('Suco Aurora',200,85))
];
const suggestions={foods:[
 {food:'Cerveja Aurora',grams:470,kcal:210,protein:2,carbs:15,fat:0,last:'2026-12-25',count:11},
 {food:'Cereal com vitamina C',grams:30,kcal:105,protein:2,carbs:23,fat:0.5,last:'2026-12-24',count:80}
]};
const sdk=reviewService({health_meal_diary:history,health_meal_suggestions:[{user_id:'synthetic-review-user',payload:suggestions}]});
const browser=await engine.launch({executablePath:process.env.LTS_MEAL_BROWSER_PATH||undefined,
 ...(live&&process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},screen:{width,height},
 locale:'pt-BR',timezoneId,serviceWorkers:'block'});
log.browserVersion=browser.version();
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(req.method()==='GET'){
  if(url.pathname.endsWith('/supabase.js')&&(url.href.startsWith(base)||url.origin==='https://cdn.jsdelivr.net'))
   return route.fulfill({body:sdk,contentType:'application/javascript',headers:{'cache-control':'no-store'}});
  if(url.href.startsWith(base)){
   if(live)return route.continue();
   const file=path.resolve(root,url.pathname.slice(4)||'index.html');
   if(file.startsWith(root+path.sep))return route.fulfill({path:file});
  }
 }
 log.blocked.push(req.method()+' '+url.pathname);return route.abort();
});
const page=await context.newPage(),assets=[];
page.setDefaultTimeout(14000);
page.on('pageerror',error=>log.errors.push(error.message));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
page.on('response',response=>{
 const url=new URL(response.url());
 if(!url.href.startsWith(base)||!/\/(release\/(health\.js|health\.css|week\.js)|src\/core\.js)$/.test(url.pathname))return;
 assets.push(response.body().then(bytes=>{
  log.assets[path.basename(url.pathname)]={status:response.status(),url:url.href,sha256:digest(bytes)};
 }));
});
await page.clock.setFixedTime(new Date(now));
const settle=()=>page.evaluate(async()=>{
 await document.fonts.ready;
 await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))));
});
async function shot(name){
 await settle();
 if(dir)await page.screenshot({path:path.join(dir,name+'.png'),scale:'css',animations:'disabled'});
}
const dialog=page.locator('dialog.ltsMealPilot');
const inline=page.locator('.ltsNutritionProduct .mealFast');
const creator=page.locator('dialog[data-fast-create]');
const query=dialog.locator('[data-food-query]');
const row=dialog.locator('[data-items] [data-quick-row]').last();
const date=dialog.locator('[data-meal-date]'),clock=dialog.locator('[data-meal-time]');
const slot=s=>dialog.locator('[data-slot-pick="'+s+'"]');
const picks=host=>host.locator('[data-food-list] [data-food-pick]');
const createButton=host=>host.locator('[data-food-manual]');
const normalize=s=>s.replace(/\s+/g,' ').trim();
const decimal=s=>Number(s.replace(',','.'));
const values=['kcal','protein','carbs','fat'];
const amountField=unit=>row.locator('[name='+(unit==='ml'?'unitCount':'grams')+']');
const letters='Zunolume';
async function inspectHistory(){
 const db=await page.evaluate(()=>({meals:window.__reviewDb.health_meal_diary,payload:window.__reviewDb.health_meal_suggestions[0].payload,
  denied:window.__reviewDenied,writes:window.__reviewWrites}));
 assert.deepEqual(db.meals,history);
 assert.deepEqual(db.payload,suggestions);
 assert.deepEqual(db.writes,[]);assert.deepEqual(db.denied,[]);
}
async function openSearch(){
 const response=await page.goto(base+'#buscar-alimento',{timeout:60000});
 assert.equal(response.status(),200);
 assert.equal(await page.locator('meta[name=lts-build]').getAttribute('content'),build);
 await query.waitFor();
 assert.equal(await dialog.locator('header h2').innerText(),'Buscar alimento');
 assert.equal(await date.inputValue(),'2027-01-01');
 await settle();
}
async function fits(host){
 assert.ok(await host.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'horizontal overflow');
}
async function search(term,host=dialog){
 const input=host===dialog?query:host.locator('[data-fast-search]');
 await input.fill(term);await input.blur();await settle();
 assert.equal(await input.inputValue(),term);
 await createButton(host).waitFor();
 assert.match(await createButton(host).innerText(),/Criar alimento rápido/i);
 const results=await picks(host).evaluateAll(nodes=>nodes.map(el=>({
  food:el.querySelector('b').textContent.trim(),portion:el.querySelector('small').textContent.trim(),
  details:el.innerText.replace(/\s+/g,' ').trim()
 })));
 const groups=(await host.locator('[data-food-group]').allInnerTexts()).map(normalize);
 assert.equal(new Set(results.map(r=>r.food.toLowerCase())).size,results.length,'duplicate result for '+term);
 await fits(host);
 return {term,count:results.length,first:results.slice(0,3),groups,results};
}
async function nutrients(unit){
 const read=async field=>decimal(await field.inputValue());
 const amount=await read(amountField(unit));
 const result={amount,unit};
 assert.ok(amount>0);
 for(const k of values){
  const input=row.locator('[name='+k+']');
  assert.notEqual(await input.inputValue(),'');
  result[k]=await read(input);
  assert.ok(Number.isFinite(result[k]));
 }
 result.projected=normalize(await dialog.locator('[data-totals]').innerText());
 const label=await dialog.locator('[data-totals] b').innerText();
 assert.equal(Number(label.replace(/\D/g,'')),Math.round(result.kcal));
 return result;
}
function scaled(before,after){
 assert.equal(after.unit,before.unit);
 for(const key of values){
  const target=before[key]*after.amount/before.amount;
  assert.ok(Math.abs(after[key]-target)<=0.051,`${key}: ${after[key]} instead of ${target} for ${after.amount} ${after.unit}`);
 }
}
async function portions(unit){
 await row.waitFor();await amountField(unit).waitFor();
 const buttons=row.locator('[data-portion-value]');
 const options=await buttons.evaluateAll(nodes=>nodes.map(b=>({
  amount:Number(b.dataset.portionValue),label:b.innerText.replace(/\s+/g,' ').trim(),
  rendered:b.getBoundingClientRect().width>0&&b.getBoundingClientRect().height>0
 })));
 assert.ok(options.every(o=>o.rendered&&o.label));
 const expected=unit==='g'?[50,100,150,200,250,300]:[100,150,200,250,300,350,500];
 for(const amount of expected)assert.ok(options.some(o=>o.amount===amount),JSON.stringify({amount,unit,options}));
 await fits(row);
 return options;
}
async function choose(amount){
 const b=row.locator('[data-portion-value="'+amount+'"]').first();
 await b.tap();await settle();
}
async function verifyTerm(term,pattern){
 const slug=term.replaceAll(' ','-');
 const hit=await search(term);
 log.queries[term]=hit;
 assert.ok(hit.count>0,term);
 assert.match(hit.first[0].food,pattern);
 assert.ok(hit.groups.some(s=>/Catálogo/i.test(s)));
 assert.match(hit.first[0].portion,/\bml\b/i);
 if(['suco','cerveja','vinho'].includes(term)){
  for(const result of hit.results)assert.match(result.portion,/\bml\b/i);
 }
 if(term==='vitamina')assert.ok(hit.count>=2&&!/cereal/i.test(hit.first[0].food));
 await shot('search-'+slug);
 if(term==='cerveja'){
  assert.equal(hit.results.filter(r=>/Aurora/i.test(r.food)).length,1);
  assert.ok(hit.groups.some(s=>/Histórico/i.test(s)));
  assert.match(hit.results.find(r=>/Aurora/i.test(r.food)).portion,/LTS/i);
  const aurora=picks(dialog).filter({hasText:'Aurora'});
  await aurora.evaluate(el=>el.scrollIntoView({block:'nearest',behavior:'instant'}));
  await shot('history-cerveja');
 }
 await picks(dialog).first().tap();await row.waitFor();
 assert.equal(await row.locator('[name=food]').inputValue(),hit.first[0].food);
 hit.unit='ml';hit.options=await portions('ml');
 if(term==='cerveja')for(const kind of [/lata/i,/garrafa/i,/copo/i]){
  assert.ok(hit.options.some(o=>kind.test(o.label)&&o.label.includes(String(o.amount))&&/ml/i.test(o.label)),String(kind));
 }
 if(term==='vinho')assert.ok(hit.options.some(o=>o.amount===150&&/taça.*150\s*ml/i.test(o.label)));
 hit.before=await nutrients('ml');
 const amount=term==='vinho'?150:term==='cerveja'?350:250;
 await choose(amount);hit.after=await nutrients('ml');
 assert.equal(hit.after.amount,amount);scaled(hit.before,hit.after);
 await shot('portion-'+slug);
 await amountField('ml').fill('187');
 hit.free=await nutrients('ml');
 assert.equal(hit.free.amount,187);scaled(hit.before,hit.free);
 await row.locator('[data-delete]').tap();
 await row.waitFor({state:'detached'});
}
async function checkAliases(){
 for(const [term,pattern] of [
  ['batida de frutas',/vitamina|batida|smoothie/i],['smoothie',/vitamina|batida|smoothie/i],
  ['vitamina de frutas',/vitamina|batida|smoothie/i],['vinho tinto',/tinto/i],['vinho branco',/branco/i],
  ['suco de laranja',/laranja/i],['sumo de uva',/uva/i],['mista batida',/mista/i],
  ['vitmaina mista',/mista/i],['vinho tinto seco',/tinto/i],['cereal vitamina',/cereal/i],
  ['pão de sal',/pão francês/i],['feijao carioca',/feijão carioca/i]
 ]){
  const {count,first}=await search(term);
  assert.ok(count>0,term);assert.match(first[0].food,pattern);
  log.aliases[term]={count,first:first[0]};
 }
}
async function solid(){
 const hit=await search('arroz branco');
 assert.match(hit.first[0].food,/arroz branco cozido/i);
 await picks(dialog).first().tap();
 hit.unit='g';hit.options=await portions('g');
 hit.before=await nutrients('g');
 await choose(150);hit.after=await nutrients('g');
 assert.equal(hit.after.amount,150);assert.equal(hit.after.kcal,192);scaled(hit.before,hit.after);
 await shot('solid');
 await amountField('g').fill('125');hit.free=await nutrients('g');
 assert.equal(hit.free.amount,125);scaled(hit.before,hit.free);log.solid=hit;
 await row.locator('[data-delete]').tap();await row.waitFor({state:'detached'});
}
async function checkContext(){
 assert.equal(await slot('lunch').getAttribute('aria-pressed'),'true');
 assert.equal(await date.inputValue(),'2026-12-31');
 assert.equal(await clock.inputValue(),'13:25');
}
async function quickCreate(){
 await slot('lunch').tap();
 await date.fill('2026-12-31');await date.blur();
 await clock.fill('13:25');await clock.blur();await checkContext();
 // Users may also create a food when the existing suggestions are unsuitable.
 assert.ok((await search('vinho branco')).count);
 await createButton(dialog).tap();await creator.waitFor();
 assert.equal(await creator.locator('[name=food]').inputValue(),'vinho branco');
 await creator.getByRole('button',{name:'Cancelar'}).tap();await creator.waitFor({state:'hidden'});
 await checkContext();assert.equal(await row.count(),0);
 log.checks.push('creation was available with existing results, cancellation left the date and lunch unchanged');
 const hit=await search(letters);
 assert.equal(hit.count,0);
 await shot('quick-empty');
 await createButton(dialog).tap();await creator.waitFor();await fits(creator);
 assert.equal(await creator.locator('[name=food]').inputValue(),letters);
 const unit=creator.locator('select[name=unit]');
 for(const u of ['g','ml'])await unit.selectOption(u);
 const entered={amount:100,kcal:80,protein:4,carbs:10,fat:2};
 for(const [name,n] of Object.entries(entered))await creator.locator('[name='+name+']').fill(String(n));
 await creator.locator('[name=fat]').blur();
 await shot('quick-create');
 await creator.locator('[type=submit]').tap();
 await creator.waitFor({state:'hidden'});await row.waitFor();await checkContext();
 assert.equal(await row.locator('[name=food]').inputValue(),letters);
 assert.equal(await dialog.locator('[data-items] [data-quick-row]').count(),1);
 const options=await portions('ml'),before=await nutrients('ml');
 for(const [key,value] of Object.entries(entered))assert.equal(before[key],value);
 await shot('quick-selected');
 await choose(250);
 const after=await nutrients('ml');
 assert.equal(after.amount,250);scaled(before,after);
 assert.deepEqual(values.map(k=>after[k]),[200,10,25,5]);
 await checkContext();await shot('quick-recalc');
 await amountField('ml').fill('175');
 const free=await nutrients('ml');
 assert.equal(free.amount,175);scaled(before,free);
 assert.deepEqual(values.map(k=>free[k]),[140,7,17.5,3.5]);
 await checkContext();await inspectHistory();
 log.create={term:letters,initialCount:0,unit:'ml',slot:'lunch',date:await date.inputValue(),time:await clock.inputValue(),options,before,after,free};
 await dialog.locator('[data-close]').tap();await dialog.waitFor({state:'detached'});
}
async function nutrition(){
 await page.goto(base+'#nutricao',{timeout:60000});await page.reload({timeout:60000});
 await inline.locator('[data-fast-search]:enabled').waitFor();await settle();
 await inline.locator('[data-fast-slot]').selectOption('dinner');
 const saved=await search(letters,inline);
 assert.equal(saved.count,1);assert.equal(saved.first[0].food,letters);
 await shot('quick-saved');
 await picks(inline).first().tap();await row.waitFor();
 assert.equal(await slot('dinner').getAttribute('aria-pressed'),'true');
 assert.equal(await row.locator('[name=food]').inputValue(),letters);
 assert.equal(await date.inputValue(),'2027-01-01');
 const restored=await nutrients('ml');
 for(const key of ['amount',...values])assert.equal(restored[key],log.create.before[key]);
 Object.assign(log.create,{saved,restored});
 await dialog.locator('[data-close]').tap();await dialog.waitFor({state:'detached'});
 const hit=await search('vinho branco',inline);
 assert.match(hit.first[0].food,/branco/i);
 await shot('nutrition');
 await picks(inline).first().tap();await row.waitFor();
 assert.equal(await slot('dinner').getAttribute('aria-pressed'),'true');
 assert.equal(await row.locator('[name=food]').inputValue(),hit.first[0].food);
 assert.ok((await portions('ml')).some(o=>o.amount===150&&/taça/i.test(o.label)));
 log.checks.push('nutrition preserved dinner, selected the created food after reload and offered a 150 ml wine glass');
}
try{
 await openSearch();
 await inspectHistory();
 log.checks.push('direct search opened with the date in São Paulo and an isolated synthetic account');
 for(const [term,pattern] of [
  ['vitamina mista',/vitamina|batida|smoothie/i],['vitamina',/vitamina|batida|smoothie/i],
  ['suco',/suco/i],['cerveja',/cerveja/i],['vinho',/vinho/i]
 ])await verifyTerm(term,pattern);
 assert.match(log.queries['vitamina mista'].first[0].food,/mista|frutas/i);
 log.checks.push('five literal searches, grouped history, labeled servings, quick and custom portions and recalculation');
 await checkAliases();
 await solid();
 await quickCreate();
 log.checks.push('prefilled custom food selected once in the same past lunch, kcal and three macros scaled');
 await nutrition();await inspectHistory();
 await Promise.all(assets);
 if(live)for(const key of ['health.js','health.css','week.js','core.js']){
  const asset=log.assets[key];
  assert.equal(asset?.status,200,key);assert.equal(new URL(asset.url).searchParams.get('v'),build,key);
  if(process.env.LTS_MEAL_BUILD)assert.equal(asset.sha256,digest(await readFile(path.join(root,key==='core.js'?'src':'release',key))),key);
 }
 assert.deepEqual(log.errors,[]);assert.deepEqual(log.blocked,[]);
 log.realWrites=0;log.diaryWrites=0;
 if(dir)await writeFile(path.join(dir,'test.json'),JSON.stringify(log,null,2));
 console.log(JSON.stringify(log));
}catch(error){
 await shot('Failure').catch(()=>{});
 console.error(log,await page.locator('body').innerText().then(s=>s.slice(-900)).catch(()=>''));
 throw error;
}finally{await browser.close()}
