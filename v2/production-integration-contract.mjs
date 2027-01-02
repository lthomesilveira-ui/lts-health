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
 ['health-auto-export-connection.js','cb23233d6b79d6d55fde9d658b3283c6a5336a97a1e289618a32027f81badca7'],
 ['google-health-connection.js','b12849ff0603f24f9f627c7acd1c6486287a33d3ab5cd41664ba68066ba46652'],
 ['polar-connection.js','a99f86f6d02d0e167fd25a5e6881a1b20db8a55d0bc77f5733970332b772e59c'],
 ['health-cockpit.js','5cc88ad045d90a12afaf9c16b5aa7ca95e9838cedfc309173be904f1758d4b3f'],
 ['recovery-layout-v2.js','3e7a047345057e6984dd43b7e9a6f72cf9b0e8b1ad67f59948177ae3f30aea9b'],
 ['workout-entry-ui.js','25dc9809156698b7e30a7357a3b6daabc101ab82ef4260398e914f87719870a6'],
 ['workout-composer.js','72f757b7a128ed0ddb7a86c40f8800b720a4e8e0142c0c9633685ffb2f1a6701'],
 ['care-followup.js','1989ca854111bf2423ac22a34c062cc1f158d8f60c57a5551b6291f53ddaf76c'],
 ['writes.js','fbebd10bfd09db8bbe1aab99ef72f9de4f2cb89148694377cefd6df03280bde6'],
 ['entry.js','37a2cffc48c84597ca232e4252643fd7bfefa694483693f7790fc88832b842dc'],
 ['training-session.js','6d79227f9f43520acf05be85517373c0dacd5124ec85c26133a1bd29f4bac062'],
 ['product-layout-v2.js','12beedea21797e919e5dc9b3e8309bac355e957efab96074dde8574b4f738035'],
 ['home-reference-experience.js','491283fdbf7d64d88b885886fa564f273812b3ae18746cf8149f3e55ed07c675'],
 ['health-dashboard-context.js','585cc8f104f19aab62c48d3fa6ab7fa5dd20cd16d31ab1915823902d2111e8cb'],
 ['timeline-screen.js','ae158a451ba363d3e663daf5e060ef7bcc721ddacffc12c2aafb21ea5d8cd460'],
 ['source-display.js','e750a8125e0157e6f61d65b0654231d62183c6e6edf75eee55c0d40422a64180'],
 ['evolution-body-chart.js','eb8a9ae9ec019fd1bffe429109f88acc3c0ce485a2fd7af590ee1b326ac3935c'],
 ['mobile-study.js','d66ecf74eaee710bb50e6552f8c0dc23dce8106b6b476071962ced7dc300cc2a'],
 ['integrated-review-view.js','39e25aae06a47afd8c4357d560493a844eeb8404e790aa6a7d5feeae5beebfa1'],
 ['health-dashboard.js','1e2da3170b52ef825b1cc9e9ba3d02d326ed2cf3695718647c4754b1345ce4e3'],
 ['treatment-screen.js','a4c7b67b629bcd7a448232fec7c9a5951a4a1422655efa1404338825497d2ac8'],
 ['labs-layout-v2.js','f39ea6c2694cf822691cb3fc6fe71e04181797b182fbacc7a3be85940aecab12'],
 ['evolution-overview.js','e28863671bb64f0ad54efdc7a6f25eeb090f20b8dd2349a03e58f684d5ba929a'],
 ['training-plan-view.js','aa010cf2f8b635674a39d155d88fef2084527b01076a4104553f5028d166d45c'],
 ['source-window-view.js','caa46c1cf756ba350778a39d4faf5b09cc6d24b22989624ef05e1b3a3076aa0b'],
 ['personal-goals.js','f7fd2988416ff494a40f1c9c1a46b992d6e141cdc1ddf3bc95b55ad948e23d50'],
 ['nutrition-plan-view.js','59c010e7f531f7efddb7158c4b94407b265a52d4bf71208027595d3c89585da8'],
 ['nutrition-plan-comparison.js','6c873a1e38d468729d793644e714c44735ae418b0bcadab0cf7272625debd036'],
 ['health-data-quality-view.js','dedfbc146416bbc427e0b952a278ae6abf5439ce1d45f9922c34495dfc2c3662'],
 ['documented-training-plan.js','b154d2f6f58b8f03c4d7ca66673641dce47c6e8ca89cbeea1f4217bcda8e8f5c'],
 ['calendar-report-overview.js','7218223b6ae17ec32a8ba91e5bffa29ec7fa9932aeb74577146122bbae24f7df'],
 ['body-interval-model.js','4836eb5f334a55e775314930d9d7d8c40a687e313a9159ec6d6e0560684bb771'],
 ['body-interval-view.js','c01fd5bb24af0828cff5414b92f703dbee8ef677ad4e4b7716ee05c7e934aa67'],
 ['calendar-report-model.js','56c2b126defbea10bdb2a273a2e5a3a6afb51dc47c0a4f9698d48f3f417ebcb4'],
 ['calendar-report-view.js','638e7d817bd31b819ddb2c98a9d7dd97642b792635e04c537555ddaa9a39aad2'],
 ['composition-layout-v2.js','16aa5ab248fdfaaf194a3da60b8ffa8d8a550f0336a6a9842dd9db3adef7488b'],
 ['data-layer.js','4947a6f7db01705f1ddfdc1d7b84e5277f727e13dbd2c7ce39a550003f931222'],
 ['data-screen.js','b86dc446df94e38f14d2a3bba7741d552a0a1f844d02950b1b45e3cacd886fe7'],
 ['health-context.js','c706e269157fb47dcdbb757509113fc6fa9d7731e29f4fa59ab56b4eb7870118'],
 ['health-dashboard-model.js','3594cd27a5bc388ae35c1e0f5a5512fb9cc1badc627914b5810519a2dea4eb6b'],
 ['history-tools.js','f23b776506132abd2a4a112b7dd4f0cf3040d8ed5bd767950bedfeaef40d18f0'],
 ['home-cockpit.js','1571c273342efe51c3e89954094dda84763ee78f7d99e986c8cdb07e5f02626f'],
 ['home-period-model.js','8f1277b3bd089329a37b37f4101b2e69bc0949494a9e95a16a944454b637e858'],
 ['integrated-review.js','0d58702d1bbe3ef1f327f76076ba13d5f71a7c8463075d8c61cedcea4369e101'],
 ['main.js','913ff4e7c7b5a791baeccf5afb235456efff72ac79f8da26236df231b3daedd4'],
 ['nutrition-product.js','c5fd97ea666a9f277fd1b053e2aa41990ca6bc9d172db9d4e0b2c4c4edfe74cc'],
 ['product-layout-runtime.js','0959208361b38ed132f7e5a2852103b72e26c7491351e42ea7b3f7fe30354609'],
 ['reports-model.js','633864276599853b347e8b4da125d8f6a834af756bd41e33883419596d807847'],
 ['reports-screen.js','f7ec337d998ccc79595e128093e08446adafc0378c8f57caaf36e95be5c0bf6d'],
 ['training-history.js','ededdc62d5c4d176c7b254713ba207e7721284fd7a7490a8973774b69ebae4ac'],
 ['training-reference-v2.js','29ae8f963985290670281dca9cada0cec8bf01e50130715a50d43bf0e48a2e01'],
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

