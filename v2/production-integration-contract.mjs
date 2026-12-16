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
 ['body-interval-model.js','4836eb5f334a55e775314930d9d7d8c40a687e313a9159ec6d6e0560684bb771'],
 ['body-interval-view.js','f4d38fbc723c117f95794376edf87211d2e5babfe86c16151550c3da6b56d0d8'],
 ['calendar-report-model.js','b5bf87ac70f0add5edbb151cec672826ce002376da1ef068f956be9d7560b9d1'],
 ['calendar-report-view.js','b9696f6cbd3641a5251b9141f05aea6455ba315c746e7ca3f31c8cdd220186e1'],
 ['composition-layout-v2.js','32c2824dffcfedff44f15bd9e3715d6209fe39fa50627a483f85cc8afb2084ae'],
 ['data-layer.js','a0ca32362d1c9809d66c359d7128bd693870705dd626afe44d9dccca858471b8'],
 ['data-screen.js','1d0684d06e2830e7b6284495dcca5837aa1950088bf29fa23a7d3aa9fbac12f5'],
 ['health-context.js','8c879fbb0832f6c3a97a74fcd01ee08957febe243efe2f877cf4285758793bf9'],
 ['health-dashboard-model.js','3594cd27a5bc388ae35c1e0f5a5512fb9cc1badc627914b5810519a2dea4eb6b'],
 ['history-tools.js','f23b776506132abd2a4a112b7dd4f0cf3040d8ed5bd767950bedfeaef40d18f0'],
 ['home-cockpit.js','a224b70597eaf444921e553b0f60df95d499c8501e68ebf89721faa3b0f8041c'],
 ['home-period-model.js','75fe2cf7f1d7615eea79e432463d4c3d7f36102b9b4b910248063aa2b9d7be24'],
 ['integrated-review.js','4c5d3f3c4692fb998f44e9dc65a07081aa71ef4112f00b631a2b1a40fea11a91'],
 ['main.js','6c62c01377829bddf0e29fc0a669bf54525418a3220e5b0fadddccec5df28257'],
 ['nutrition-product.js','cf364b780331894283f8df147cf468b0af6521447aaca1cd56bafee9b4b91774'],
 ['product-layout-runtime.js','1230188c69418a8683e0f4fa55a8598f83b32d6fac8e53bf0f301b0a225b4f35'],
 ['reports-model.js','633864276599853b347e8b4da125d8f6a834af756bd41e33883419596d807847'],
 ['reports-screen.js','9f525dfd04727f0a35d85eedb53f1c0cb77d9d3ba43e7add491c9947cf0af76d'],
 ['training-history.js','e42ad6cffd14609de41db23b0322603ed0f67a36e9e7e236a0917236e73a6e30'],
 ['training-reference-v2.js','f5a2facd4585b961acda18c8bb4c5614c80e2baa6bd96612a11c1f79e262b823'],
 ['training-screen.js','6d294ba05656083a055818e450c29851e341f924389fd7a28d562730bc51e383'],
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

