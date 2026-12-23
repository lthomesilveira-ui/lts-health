import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('./',import.meta.url)),preview=path.resolve(root,'../preview/compact-evidence');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.match(html,/<title>LTS Health<\/title>/);
const release=html.match(/name="lts-build" content="(health-integrated-\d{8}\.\d+)"/)?.[1];
assert.ok(release&&[...html.matchAll(/\?v=(health-integrated-[\d.]+)/g)].every(m=>m[1]===release),'all modules reference the active build');
assert.doesNotMatch(html,/preview-readonly|lts-preview|Prévia/);
assert.match(fs.readFileSync(path.resolve(root,'../index.html'),'utf8'),/\.\/v2\//);
for(const [,link] of html.matchAll(/(?:href|src)="(\.[^"]+)"/g)){
 const target=path.resolve(root,link.split('?')[0]);assert.ok(target.startsWith(root)&&fs.existsSync(target),'entry dependency is local and exists '+link);
}
for(const file of fs.readdirSync(preview).filter(n=>/\.(css|svg)$/.test(n)&&n!=='preview-readonly.css'))assert.equal(fs.readFileSync(path.join(root,file),'utf8'),fs.readFileSync(path.join(preview,file),'utf8'),'stylesheet/asset parity '+file);
const map=JSON.parse(html.match(/<script type="importmap">\s*([\s\S]*?)\s*<\/script>/)[1]).imports;
assert.match(map['./src/home-reference.js'],/^\.\/src\/health-dashboard\.js/);
for(const [key,value] of Object.entries(map)){
 assert.ok(key.startsWith('./src/')&&value.startsWith('./src/'),'production graph remains local');
 assert.ok(fs.existsSync(path.join(root,value.split('?')[0])),'mapped dependency exists '+value);
}
// Keep the read-only preview frozen while reviewed production modules evolve.
const reviewedProduction=new Map([
 ['training-plan-view.js','32c81efbc4b405ea590ac50a0e01b12aec9a8aa4a20175d4f7474c6317d46a47'],
 ['source-window-view.js','caa46c1cf756ba350778a39d4faf5b09cc6d24b22989624ef05e1b3a3076aa0b'],
 ['personal-goals.js','e8a185ab69dd7ba637e7ffd6b40a5631d2169df4640cf1133852847fc66c6b7c'],
 ['nutrition-plan-view.js','59c010e7f531f7efddb7158c4b94407b265a52d4bf71208027595d3c89585da8'],
 ['nutrition-plan-comparison.js','6c873a1e38d468729d793644e714c44735ae418b0bcadab0cf7272625debd036'],
 ['health-data-quality-view.js','dedfbc146416bbc427e0b952a278ae6abf5439ce1d45f9922c34495dfc2c3662'],
 ['documented-training-plan.js','b154d2f6f58b8f03c4d7ca66673641dce47c6e8ca89cbeea1f4217bcda8e8f5c'],
 ['calendar-report-overview.js','90a5921b537c9e3a73a1145df57ddd5f8583392c9674d1ea355c36725410940a'],
 ['body-interval-model.js','4836eb5f334a55e775314930d9d7d8c40a687e313a9159ec6d6e0560684bb771'],
 ['body-interval-view.js','f4d38fbc723c117f95794376edf87211d2e5babfe86c16151550c3da6b56d0d8'],
 ['calendar-report-model.js','6107db4a24ac5988639057c2f630c467f258fd609b6001e20fd70e04b07ff35b'],
 ['calendar-report-view.js','7e2cd892824a12480673c6f9deee273be0188c7591379c1037fda164d2ce8ce1'],
 ['composition-layout-v2.js','32c2824dffcfedff44f15bd9e3715d6209fe39fa50627a483f85cc8afb2084ae'],
 ['data-layer.js','06bc29ef268d69547358432513035f2f1175a76f385750e9d920bb968bb7e64e'],
 ['data-screen.js','1d0684d06e2830e7b6284495dcca5837aa1950088bf29fa23a7d3aa9fbac12f5'],
 ['health-context.js','8c879fbb0832f6c3a97a74fcd01ee08957febe243efe2f877cf4285758793bf9'],
 ['health-dashboard-model.js','3594cd27a5bc388ae35c1e0f5a5512fb9cc1badc627914b5810519a2dea4eb6b'],
 ['history-tools.js','f23b776506132abd2a4a112b7dd4f0cf3040d8ed5bd767950bedfeaef40d18f0'],
 ['home-cockpit.js','1eb6ee0020b5c8ad9783dd699fb03c78dcfd4216cb9aef91c9a100b94196b93f'],
 ['home-period-model.js','75fe2cf7f1d7615eea79e432463d4c3d7f36102b9b4b910248063aa2b9d7be24'],
 ['integrated-review.js','4c5d3f3c4692fb998f44e9dc65a07081aa71ef4112f00b631a2b1a40fea11a91'],
 ['main.js','59ced521083ff110824401116310c6eb0dc820bf620529228c62235ebfeba008'],
 ['nutrition-product.js','31b4cfc3a5d22887ced4ced94fb9dbe9e1c4ea109d3620d3cc878959a0d20c1f'],
 ['product-layout-runtime.js','1230188c69418a8683e0f4fa55a8598f83b32d6fac8e53bf0f301b0a225b4f35'],
 ['reports-model.js','633864276599853b347e8b4da125d8f6a834af756bd41e33883419596d807847'],
 ['reports-screen.js','9f525dfd04727f0a35d85eedb53f1c0cb77d9d3ba43e7add491c9947cf0af76d'],
 ['training-history.js','e42ad6cffd14609de41db23b0322603ed0f67a36e9e7e236a0917236e73a6e30'],
 ['training-reference-v2.js','6f2a45722504f2affe6ee44e6f44bff261efbdc24d97b6c160f563e6d5b5551a'],
 ['training-screen.js','fd3c85ffe2e9a424bd1ee18925b1b43a2aa0140fe60f06316e4e3bce10263a42'],
 ['water-source-review.js','15c7318f969b7be2397d1efcb0a621d0435861b9eeda440dca1dcbc76e778ebc']
]);
for(const file of fs.readdirSync(path.join(preview,'src')).filter(n=>n.endsWith('.js')&&n!=='preview-readonly.js')){
 const body=fs.readFileSync(path.join(root,'src',file),'utf8');
 if(reviewedProduction.has(file))assert.equal(createHash('sha256').update(body).digest('hex'),reviewedProduction.get(file),'reviewed production module '+file);
 else assert.equal(body,fs.readFileSync(path.join(preview,'src',file),'utf8'),'promoted source remains identical '+file);
 for(const [,relative]of body.matchAll(/\b(?:from|import)\s*(?:\(\s*)?['"](\.[^'"]+)['"]/g)){
  const target=path.resolve(root,'src',relative.split('?')[0]);
  assert.ok(target.startsWith(root)&&fs.existsSync(target),'closed dependency '+file+' '+relative);
 }
}
const core=fs.readFileSync(path.join(root,'src/core.js'),'utf8');
assert.doesNotMatch(core,/service_role|sb_secret_/);
const main=fs.readFileSync(path.join(root,'src/main.js'),'utf8');
assert.match(main,/if\(!session\)\{showLogin\(\);\}/);
assert.match(main,/subscribeAuth\(session=>\{state.session=session;syncProgressPhotosSession\(\);if\(!session\)/);
for(const form of ['personalGoalsForm','uploadForm'])assert.ok(main.includes(form));
const entry=fs.readFileSync(path.join(root,'src/entry.js'),'utf8');
for(const form of ['bodyEntryForm','workoutEntryForm','workoutPlanEntryForm','waterEntryForm','mfpWaterImportForm'])assert.ok(entry.includes(form));
assert.ok(fs.readFileSync(path.join(preview,'index.html'),'utf8').includes('preview-readonly.js'),'preview remains isolated');
console.log('Integrated production graph, preserved auth, operational forms, source parity, isolated preview: passed.');

