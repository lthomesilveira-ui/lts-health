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
 ['evolution-body-chart.js','63e2ed9374393f555ca9ba20422fe77ab784741ce70762faa31575ef0ce232e4'],
 ['mobile-study.js','d66ecf74eaee710bb50e6552f8c0dc23dce8106b6b476071962ced7dc300cc2a'],
 ['integrated-review-view.js','98f640f54b2ae1ce710eb8aa7916fb517b1735d3b35fd997641c0fa7a2ddd2d6'],
 ['health-dashboard.js','210a60b7dcb3404d04dd514c7a58f033c65e529a6834dcd3740b3d8f8c38be94'],
 ['treatment-screen.js','127cff5607c7501c0a9f27cd4213fce37fe128388f32db32ba10af352af35997'],
 ['labs-layout-v2.js','6325c1d7ffd553566b7de30636915dad772a7ab6b56de613e20662fbac314f45'],
 ['evolution-overview.js','0f0165f00e3d32355322b50a6cf27677dfabe6b9dab54f52335c51855a61688a'],
 ['training-plan-view.js','ee61d832d201a1338a5d6f2f0b717b3dfb68416dc59f11d17410d5deeb1b563e'],
 ['source-window-view.js','caa46c1cf756ba350778a39d4faf5b09cc6d24b22989624ef05e1b3a3076aa0b'],
 ['personal-goals.js','e8a185ab69dd7ba637e7ffd6b40a5631d2169df4640cf1133852847fc66c6b7c'],
 ['nutrition-plan-view.js','59c010e7f531f7efddb7158c4b94407b265a52d4bf71208027595d3c89585da8'],
 ['nutrition-plan-comparison.js','6c873a1e38d468729d793644e714c44735ae418b0bcadab0cf7272625debd036'],
 ['health-data-quality-view.js','dedfbc146416bbc427e0b952a278ae6abf5439ce1d45f9922c34495dfc2c3662'],
 ['documented-training-plan.js','b154d2f6f58b8f03c4d7ca66673641dce47c6e8ca89cbeea1f4217bcda8e8f5c'],
 ['calendar-report-overview.js','90a5921b537c9e3a73a1145df57ddd5f8583392c9674d1ea355c36725410940a'],
 ['body-interval-model.js','4836eb5f334a55e775314930d9d7d8c40a687e313a9159ec6d6e0560684bb771'],
 ['body-interval-view.js','d9a7d43250205df95cc18fc189d983ef4d533dc53d67ca408980341578278af4'],
 ['calendar-report-model.js','6107db4a24ac5988639057c2f630c467f258fd609b6001e20fd70e04b07ff35b'],
 ['calendar-report-view.js','7e2cd892824a12480673c6f9deee273be0188c7591379c1037fda164d2ce8ce1'],
 ['composition-layout-v2.js','60a896f1c5957a43a4a827b9b92f7286d0396420586e71107100dd8b6b093aa5'],
 ['data-layer.js','479651357e014e817de6419b11f02987ae23a716e3bab04acf0384de86ecb8a7'],
 ['data-screen.js','3d3f0854e839d122268953a484ceefe2411963cd6d54b4df99ddc3ee6523347a'],
 ['health-context.js','8c879fbb0832f6c3a97a74fcd01ee08957febe243efe2f877cf4285758793bf9'],
 ['health-dashboard-model.js','3594cd27a5bc388ae35c1e0f5a5512fb9cc1badc627914b5810519a2dea4eb6b'],
 ['history-tools.js','f23b776506132abd2a4a112b7dd4f0cf3040d8ed5bd767950bedfeaef40d18f0'],
 ['home-cockpit.js','1571c273342efe51c3e89954094dda84763ee78f7d99e986c8cdb07e5f02626f'],
 ['home-period-model.js','75fe2cf7f1d7615eea79e432463d4c3d7f36102b9b4b910248063aa2b9d7be24'],
 ['integrated-review.js','0d58702d1bbe3ef1f327f76076ba13d5f71a7c8463075d8c61cedcea4369e101'],
 ['main.js','c2fa4a15fd496c449ae4a395525f338cd9114d8d4e76963abc1a063fdc3b0deb'],
 ['nutrition-product.js','19727edbfd6d1181d766bd96eacb3cf2c7c8b3cd552fee785525375d645abb16'],
 ['product-layout-runtime.js','484fee6a10f0d456e7fac52aa77c17a8b7589bab37cbf0eb2840f375b3d47817'],
 ['reports-model.js','633864276599853b347e8b4da125d8f6a834af756bd41e33883419596d807847'],
 ['reports-screen.js','6495a5b7df263a9bc689d870b4ac2800d531292304ae83513c1b0eba4678f3d4'],
 ['training-history.js','e42ad6cffd14609de41db23b0322603ed0f67a36e9e7e236a0917236e73a6e30'],
 ['training-reference-v2.js','180a3bd5404baf265890b73985eddc79988f978d2f71f37afe4aa5335e476248'],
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

