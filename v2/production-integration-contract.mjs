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
 ['training-session.js','6d79227f9f43520acf05be85517373c0dacd5124ec85c26133a1bd29f4bac062'],
 ['product-layout-v2.js','12beedea21797e919e5dc9b3e8309bac355e957efab96074dde8574b4f738035'],
 ['home-reference-experience.js','491283fdbf7d64d88b885886fa564f273812b3ae18746cf8149f3e55ed07c675'],
 ['health-dashboard-context.js','585cc8f104f19aab62c48d3fa6ab7fa5dd20cd16d31ab1915823902d2111e8cb'],
 ['timeline-screen.js','87c08efa5e76dbc2aadac279cd4532b0b76a64ed2b2ddeea470fdd53df58a9f2'],
 ['source-display.js','e750a8125e0157e6f61d65b0654231d62183c6e6edf75eee55c0d40422a64180'],
 ['evolution-body-chart.js','63e2ed9374393f555ca9ba20422fe77ab784741ce70762faa31575ef0ce232e4'],
 ['mobile-study.js','d66ecf74eaee710bb50e6552f8c0dc23dce8106b6b476071962ced7dc300cc2a'],
 ['integrated-review-view.js','98f640f54b2ae1ce710eb8aa7916fb517b1735d3b35fd997641c0fa7a2ddd2d6'],
 ['health-dashboard.js','36dcf65131b2dfc3c169edafb379c96230c14d858b48070181a493503e2e3fb4'],
 ['treatment-screen.js','127cff5607c7501c0a9f27cd4213fce37fe128388f32db32ba10af352af35997'],
 ['labs-layout-v2.js','eaf83f3b69aa35e9ef257cebeee2ea04c6474a2d87287e650950b6bf2b11d79d'],
 ['evolution-overview.js','91b5e0d54c592a39644f6f005988fc902f0b81a1d22edb93bace5bdc4a8dd7b1'],
 ['training-plan-view.js','a1e4293ea109d0dbca88270dcc614199d15944819ee50c6292a9de5c5468d286'],
 ['source-window-view.js','caa46c1cf756ba350778a39d4faf5b09cc6d24b22989624ef05e1b3a3076aa0b'],
 ['personal-goals.js','630acab80187706b42c9e9f113cc204ce2f4603b23bdd40384d55f1b48bd6e38'],
 ['nutrition-plan-view.js','59c010e7f531f7efddb7158c4b94407b265a52d4bf71208027595d3c89585da8'],
 ['nutrition-plan-comparison.js','6c873a1e38d468729d793644e714c44735ae418b0bcadab0cf7272625debd036'],
 ['health-data-quality-view.js','dedfbc146416bbc427e0b952a278ae6abf5439ce1d45f9922c34495dfc2c3662'],
 ['documented-training-plan.js','b154d2f6f58b8f03c4d7ca66673641dce47c6e8ca89cbeea1f4217bcda8e8f5c'],
 ['calendar-report-overview.js','90a5921b537c9e3a73a1145df57ddd5f8583392c9674d1ea355c36725410940a'],
 ['body-interval-model.js','4836eb5f334a55e775314930d9d7d8c40a687e313a9159ec6d6e0560684bb771'],
 ['body-interval-view.js','c01fd5bb24af0828cff5414b92f703dbee8ef677ad4e4b7716ee05c7e934aa67'],
 ['calendar-report-model.js','6107db4a24ac5988639057c2f630c467f258fd609b6001e20fd70e04b07ff35b'],
 ['calendar-report-view.js','0406e9e00f64085536cefe46acc66f9072bcb6b15adef32699ab9da5efa8e5f7'],
 ['composition-layout-v2.js','60a896f1c5957a43a4a827b9b92f7286d0396420586e71107100dd8b6b093aa5'],
 ['data-layer.js','479651357e014e817de6419b11f02987ae23a716e3bab04acf0384de86ecb8a7'],
 ['data-screen.js','c0fc0bda56be67acaad97c59aed8f668edd6b846e33285047bf2b5f921554c1c'],
 ['health-context.js','8c879fbb0832f6c3a97a74fcd01ee08957febe243efe2f877cf4285758793bf9'],
 ['health-dashboard-model.js','3594cd27a5bc388ae35c1e0f5a5512fb9cc1badc627914b5810519a2dea4eb6b'],
 ['history-tools.js','f23b776506132abd2a4a112b7dd4f0cf3040d8ed5bd767950bedfeaef40d18f0'],
 ['home-cockpit.js','1571c273342efe51c3e89954094dda84763ee78f7d99e986c8cdb07e5f02626f'],
 ['home-period-model.js','8f1277b3bd089329a37b37f4101b2e69bc0949494a9e95a16a944454b637e858'],
 ['integrated-review.js','0d58702d1bbe3ef1f327f76076ba13d5f71a7c8463075d8c61cedcea4369e101'],
 ['main.js','69ce013035c6b34b9e281192f4c93f06108cfa6211e0a214b92e070f13d3bf2d'],
 ['nutrition-product.js','a1a247ca4b7fe1904a87495289ac9951cf0790fc3faea9c5937c90cde1ca8626'],
 ['product-layout-runtime.js','13ce7ae375f61f16d3c8ecd75c824a11d733cc4ed2c108a1a20f17427772e332'],
 ['reports-model.js','633864276599853b347e8b4da125d8f6a834af756bd41e33883419596d807847'],
 ['reports-screen.js','d78a07d039d53dc10946251f9aa411272e5a184c444a77ec0d80f7e9053fcaf5'],
 ['training-history.js','f1f824fdc3ec9166a60d3ce89d180bab6305c0f499b59893507ab7d3123b386f'],
 ['training-reference-v2.js','bf0c575b8d9d601abbae8d6db0106366a75c66b67fb81b79f8f01a8e5070f26c'],
 ['training-screen.js','4ffe01fd0ff9ff20b7e213f3b206fa3615df483133fbed430e77fbcc75386a94'],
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

