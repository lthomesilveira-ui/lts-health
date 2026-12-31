import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const index=read('./index.html');
const main=read('./src/main.js');
const runtime=read('./src/product-layout-runtime.js');
const home=read('./src/home-reference.js');
const homeCss=read('./home-reference.css');
const training=read('./src/training-reference-v2.js');
const trainingCss=read('./training-reference-v2.css');
const internalCss=read('./public-audit-remediation.css');
const physicalIphoneCss=read('./physical-iphone-remediation-20260915.css');
const core=read('./src/core.js');
const timeline=read('./src/timeline-screen.js');
const analysis=read('./src/analysis-screen.js');
const evolution=read('./src/evolution-screen.js');
const realAuth=read('./real-auth-e2e.mjs');
const realAuthDepth=read('./real-auth-depth-checks.mjs');
const dataLayer=read('./src/data-layer.js');

const build=index.match(/name="lts-build" content="([^"]+)"/)?.[1];
assert.match(build||'',/^health-integrated-\d{8}\.\d+$/,'public entry must identify the integrated build');
for(const asset of ['home-reference.css','training-reference-v2.css','public-audit-remediation.css']){
  assert.ok(index.includes(`./${asset}?v=${build}`),`${asset} is not tied to the audited build`);
}
assert.ok(index.includes(`./physical-iphone-remediation-20260915.css?v=${build}`),'physical iPhone remediation is not versioned with the current build');
assert.ok(index.includes(`./integrated-review.css?v=${build}`),'integrated review is not versioned with the current build');
for(const retired of ['training-reference.css','visual-convergence-20260914.css','reference-parity-20260914.css']){
  assert.ok(!index.includes(`href="./${retired}`),`${retired} is still active in the public document`);
}
assert.ok(!index.includes('src="./src/training-reference-runtime.js'),'training-reference-runtime.js is still active in the public document');

assert.match(main,/fixtureMode\?legacyScreenRenderers:\{\.\.\.legacyScreenRenderers,evolucao:renderEvolutionOverview,bio:renderProductComposition,treinos:renderProductTraining,analise:renderRecoveryDepth,saude:renderProductLabs,nutricao:renderProductNutrition,hoje:renderProductHomeReference\}/);
assert.doesNotMatch(main,/state\.route==='nutricao'\|\|state\.route==='hoje'/);
assert.match(runtime,/from '\.\/training-reference-v2\.js'/);
assert.doesNotMatch(runtime,/from '\.\/product-layout-v2\.js'/);
assert.match(runtime,/treinos:'\.ltsTrainingReference'/);

const evolutionCss=read('./evolution-product.css'),cockpit=read('./src/home-cockpit.js');
assert.match(home,/renderReferenceHome\(state.data,state.domainStatus/);assert.match(home,/ltsEvolutionHome/);
assert.match(cockpit,/Água consumida/);assert.match(cockpit,/evolutionModel/);assert.doesNotMatch(home,/ltsRefRing|ltsRefProgress/);
assert.match(evolutionCss,/min-height:44px/);assert.match(evolutionCss,/outline:3px/);assert.match(evolutionCss,/ltsDesktopCockpit\{display:block!important/);
assert.match(dataLayer,/async function loadRows\(key\)[\s\S]*attempt<2[\s\S]*await wait\(180\)/);

assert.match(training,/ltsRefTrainTabs ltsRefTrainPrimaryTabs/);
assert.match(trainingCss,/\.ltsRefExerciseCard\s*\{[^}]*display:\s*block;/s);
assert.match(trainingCss,/\.ltsRefExercisePreview\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto;/s);
assert.match(trainingCss,/data-training-view="exercise"\] \.ltsRefTrainPrimaryTabs/);

assert.match(core,/timelineLimit:\s*50/);
assert.match(timeline,/timelineLimit\|\|50/);
assert.match(timeline,/Math\.min\(50,matching\.length-filtered\.length\)/);
assert.match(analysis,/option value="365"\$\{selected\('365'\)\}/);
assert.match(evolution,/grid sectionGap evolutionLowerGrid/);
assert.match(evolution,/evolutionTrainingRhythm[\s\S]*evolutionSegmental/);
assert.match(main,/mobileMoreRoutes=new Set\(\['timeline','bio','saude','tratamentos','dados','analise'\]\)/);

for(const selector of ['.timelineContextCard','.protocolSummaryCard','.reviewInbox','.analysisDigestCard']){
  assert.ok(internalCss.includes(selector),`audited readability reset is missing ${selector}`);
}
for(const selector of ['body[data-product-route="nutricao"] .nutritionMonthHead b','body[data-product-route="nutricao"] .nutritionDays small','body[data-product-route="evolucao"] [data-evolution-metric]','body[data-product-route="evolucao"] .changeRow','.topActionIcon']){
  assert.ok(internalCss.includes(selector),`internal legibility contract is missing ${selector}`);
}
assert.match(internalCss,/body:has\(\.ltsHomeReference\) \.topbar #routeAction,[\s\S]*body\[data-product-route="nutricao"\] \.topbar #routeAction\s*\{[^}]*display:\s*none !important;/s);
assert.match(internalCss,/\.topbar #routeAction\.hidden\s*\{[^}]*display:\s*none !important;/s);
assert.match(internalCss,/body\[data-product-route="evolucao"\] \.evolutionLowerGrid\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);[^}]*align-items:\s*start;/s);
assert.match(internalCss,/body\[data-product-route="nutricao"\] \.hydrationSecondaryAction\s*\{[^}]*appearance:\s*none;[^}]*border-radius:\s*10px;/s);
assert.match(internalCss,/#screenHost h1\[tabindex="-1"\]:focus[\s\S]*outline:\s*none !important;/s);
assert.match(physicalIphoneCss,/body\[data-product-route="hoje"\] \.app\s*\{[^}]*grid-template-rows:\s*minmax\(0, 1fr\) 60px !important;/s);
assert.match(physicalIphoneCss,/body\[data-product-route="hoje"\] \.screenHost\s*\{[^}]*grid-row:\s*1 !important;[^}]*min-height:\s*0 !important;/s);
const navigationCss=read('./home-screen.css');
for(const layout of ['#app{grid-template-rows:50px minmax(0,1fr) auto!important}',
 'body[data-product-route="hoje"] #app{grid-template-rows:minmax(0,1fr) auto!important}',
 '#app{grid-template-rows:46px minmax(0,1fr) auto!important}']){
 assert.ok(navigationCss.includes(layout),'Navigation grid must allow for the home indicator');
}
assert.match(physicalIphoneCss,/@media \(max-width: 840px\) and \(max-height: 700px\)/);
assert.match(realAuth,/locator\('\.ltsNutritionDiary'\)\.scrollIntoViewIfNeeded\(\)/);
assert.doesNotMatch(realAuth,/locator\('\.nutritionMonth'\)(?:\.first\(\))?\.scrollIntoViewIfNeeded\(\)/);
assert.match(realAuth,/document\.body\.dataset\.productRoute===value/);
assert.match(realAuth,/mobileButtons\.length===6/);
assert.match(realAuth,/mobile navigation has competing or incorrect active destinations/);
assert.match(realAuth,/page\.locator\(direct\)\.click\(\)/);
assert.match(realAuth,/page\.locator\(more\)\.click\(\)/);
assert.match(realAuth,/#moreSheet:not\(\.hidden\)/);
assert.doesNotMatch(realAuth,/page\.evaluate\(value=>\{location\.hash=/);
assert.match(realAuth,/dados:'\[data-freshness\]'/);
assert.match(realAuth,/tendencias:'\.ltsTrends'/);
assert.match(realAuth,/hoje,nutricao,treinos,tendencias,evolucao,mais/);
assert.match(realAuth,/Boolean\(document\.querySelector\(readySelector\)\)/);
assert.match(realAuth,/!document\.querySelector\('#screenHost \.loadingState'\)/);
assert.match(realAuth,/assertStableMobileShell\('mobile Timeline'\)/);
assert.match(realAuth,/desktop-evolution-lower\.png/);
assert.match(realAuth,/desktop-evolution-segmental\.png/);
assert.match(realAuth,/mobile-evolution-training\.png/);
assert.match(realAuthDepth,/const goto=async\(route,selector\)=>\{await waitForRoute\(route\)/);
assert.match(index,/id="refreshBtn" aria-label="Atualizar dados"[^>]*><svg class="topActionIcon"/);
assert.match(index,/id="logoutBtn" aria-label="Sair do LTS Health"[^>]*><svg class="topActionIcon"/);

const canonicalSizes=[...`${homeCss}\n${trainingCss}`.matchAll(/font-size:\s*([0-9.]+)px/g)].map(match=>Number(match[1]));
assert.ok(canonicalSizes.length>30,'canonical responsive typography was not found');
assert.ok(Math.min(...canonicalSizes)>=9.5,`canonical Home/Training contains type below 9.5px: ${Math.min(...canonicalSizes)}px`);

console.log('LTS Health public-audit contract smoke passed');

