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
 ['workout-entry-ui.js','81f27b156e1c3fe7ee92f3bdff56fab91023292fc04332a8bb9d8431d00adbf9'],
 ['workout-composer.js','72f757b7a128ed0ddb7a86c40f8800b720a4e8e0142c0c9633685ffb2f1a6701'],
 ['care-followup.js','1989ca854111bf2423ac22a34c062cc1f158d8f60c57a5551b6291f53ddaf76c'],
 ['writes.js','fbebd10bfd09db8bbe1aab99ef72f9de4f2cb89148694377cefd6df03280bde6'],
 ['entry.js','ac4c7755d10b194391c7c7bcf8becc2ed580b8307747746908bcdd9ea50e566a'],
 ['training-session.js','6d79227f9f43520acf05be85517373c0dacd5124ec85c26133a1bd29f4bac062'],
 ['product-layout-v2.js','12beedea21797e919e5dc9b3e8309bac355e957efab96074dde8574b4f738035'],
 ['home-reference-experience.js','491283fdbf7d64d88b885886fa564f273812b3ae18746cf8149f3e55ed07c675'],
 ['health-dashboard-context.js','585cc8f104f19aab62c48d3fa6ab7fa5dd20cd16d31ab1915823902d2111e8cb'],
 ['timeline-screen.js','87c08efa5e76dbc2aadac279cd4532b0b76a64ed2b2ddeea470fdd53df58a9f2'],
 ['source-display.js','e750a8125e0157e6f61d65b0654231d62183c6e6edf75eee55c0d40422a64180'],
 ['evolution-body-chart.js','76c96ec3002dfbd1da4b86ffe9d2942404b682b4db09b1b9053b7c104e3a5b7a'],
 ['mobile-study.js','d66ecf74eaee710bb50e6552f8c0dc23dce8106b6b476071962ced7dc300cc2a'],
 ['integrated-review-view.js','39e25aae06a47afd8c4357d560493a844eeb8404e790aa6a7d5feeae5beebfa1'],
 ['health-dashboard.js','36dcf65131b2dfc3c169edafb379c96230c14d858b48070181a493503e2e3fb4'],
 ['treatment-screen.js','bff5f3abec0e893b21288a585a2e41aeb67007e800864f10047da691591d9d45'],
 ['labs-layout-v2.js','c76e9ac21b594fa67e5e00f030ae22bf7598e28b488f397d0c29f130d2720193'],
 ['evolution-overview.js','6a2fa3e8e84e1e74225a2fb6aee059d00dcc8d43a7aba56743fd52abfbddcfeb'],
 ['training-plan-view.js','a1e4293ea109d0dbca88270dcc614199d15944819ee50c6292a9de5c5468d286'],
 ['source-window-view.js','caa46c1cf756ba350778a39d4faf5b09cc6d24b22989624ef05e1b3a3076aa0b'],
 ['personal-goals.js','9b32ee1680bf73fb5b8aa62df0861568717214c5ea0b875ae9fda7a693833c14'],
 ['nutrition-plan-view.js','59c010e7f531f7efddb7158c4b94407b265a52d4bf71208027595d3c89585da8'],
 ['nutrition-plan-comparison.js','6c873a1e38d468729d793644e714c44735ae418b0bcadab0cf7272625debd036'],
 ['health-data-quality-view.js','dedfbc146416bbc427e0b952a278ae6abf5439ce1d45f9922c34495dfc2c3662'],
 ['documented-training-plan.js','b154d2f6f58b8f03c4d7ca66673641dce47c6e8ca89cbeea1f4217bcda8e8f5c'],
 ['calendar-report-overview.js','dd24b8dbd674a29c2e0c83b938b9bf1b7e148fc33732245c00a98eca0f118aa2'],
 ['body-interval-model.js','4836eb5f334a55e775314930d9d7d8c40a687e313a9159ec6d6e0560684bb771'],
 ['body-interval-view.js','c01fd5bb24af0828cff5414b92f703dbee8ef677ad4e4b7716ee05c7e934aa67'],
 ['calendar-report-model.js','56c2b126defbea10bdb2a273a2e5a3a6afb51dc47c0a4f9698d48f3f417ebcb4'],
 ['calendar-report-view.js','2dea97e843c7b14e958ae6331524cb6460ff445711607783928c8df453d17f60'],
 ['composition-layout-v2.js','c1fc6d9cd831fcaf5fdbdde17deecb60ad88204187dbff4a84dd0b832d92f169'],
 ['data-layer.js','ac98d3381930ff9efbbf5c78e656ddc91dad2311af066889d4673a6d56d4fba7'],
 ['data-screen.js','714d9ff2e8d205597108ad4cf597a405ab3ed966265703a42925fa4f1c9e13d7'],
 ['health-context.js','c706e269157fb47dcdbb757509113fc6fa9d7731e29f4fa59ab56b4eb7870118'],
 ['health-dashboard-model.js','3594cd27a5bc388ae35c1e0f5a5512fb9cc1badc627914b5810519a2dea4eb6b'],
 ['history-tools.js','f23b776506132abd2a4a112b7dd4f0cf3040d8ed5bd767950bedfeaef40d18f0'],
 ['home-cockpit.js','1571c273342efe51c3e89954094dda84763ee78f7d99e986c8cdb07e5f02626f'],
 ['home-period-model.js','8f1277b3bd089329a37b37f4101b2e69bc0949494a9e95a16a944454b637e858'],
 ['integrated-review.js','0d58702d1bbe3ef1f327f76076ba13d5f71a7c8463075d8c61cedcea4369e101'],
 ['main.js','eacef523b8178ea5b10add215dace63b0087f66c24ae339f5e352d39c2fdd513'],
 ['nutrition-product.js','6d825b238539d828fae934cb78652799f451c83aca3e54bb63542579780e7fb5'],
 ['product-layout-runtime.js','e5f581a7c8ab5dd13bdc419a551aff8cec55d2eac7bdbbd18a5ca875e62bb2b5'],
 ['reports-model.js','633864276599853b347e8b4da125d8f6a834af756bd41e33883419596d807847'],
 ['reports-screen.js','d78a07d039d53dc10946251f9aa411272e5a184c444a77ec0d80f7e9053fcaf5'],
 ['training-history.js','f1f824fdc3ec9166a60d3ce89d180bab6305c0f499b59893507ab7d3123b386f'],
 ['training-reference-v2.js','a314410fd0b085215591c9a48974e412fbd4d0c79d6d7047335b8872b8c15746'],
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

