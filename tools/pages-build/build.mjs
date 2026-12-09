// Bundle only the public presentation assets. Account data is fetched after login.
import {build} from 'esbuild';
import {readFile,writeFile,copyFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(process.argv[2]||'v2');
const here=path.dirname(fileURLToPath(import.meta.url));
let html=await readFile(path.join(root,'index.html'),'utf8');
const version=html.match(/name="lts-build" content="([^"]+)"/)[1];
const styles=[...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m=>m[1].split('?')[0]);
const imports=JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
const entries=[...html.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map(m=>m[1].split('?')[0]);
if(!entries.includes('./src/main.js')||!styles.includes('./week.css'))throw Error('Missing application inputs');
const dir=path.join(root,'release');
await mkdir(dir,{recursive:true});
const shared={absWorkingDir:root,bundle:true,minify:true,target:'safari16.4',logLevel:'warning',legalComments:'eof'};
await build({...shared,stdin:{contents:styles.map(s=>'@import "'+s+'";').join('\n'),loader:'css',resolveDir:root},loader:{'.svg':'dataurl','.png':'dataurl','.jpg':'dataurl'},outfile:path.join(dir,'health.css')});
await build({...shared,format:'esm',stdin:{contents:entries.map(s=>'import "'+s+'";').join('\n'),resolveDir:root},outfile:path.join(dir,'health.js'),plugins:[{name:'shared-public-state',setup(b){
  // Diagnostic and entry modules must all use the very same authenticated client.
  b.onResolve({filter:/\/core\.js(?:\?.*)?$/},()=>({path:'../src/core.js?v='+version,external:true}));
  b.onResolve({filter:/\.js(?:\?.*)?$/},args=>{
    const key='./'+path.relative(root,path.resolve(args.resolveDir,args.path));
    const mapped=imports[key];
    if(mapped)return {path:path.resolve(root,mapped.split('?')[0])};
    if(args.path.includes('?'))return {path:path.resolve(args.resolveDir,args.path.split('?')[0])};
  });
}}]});
await copyFile(path.join(here,'node_modules/@supabase/supabase-js/dist/umd/supabase.js'),path.join(dir,'supabase.js'));
html=html.replace(/<link rel="stylesheet" href="[^"]+">/g,'').replace('</head>','<link rel="stylesheet" href="./release/health.css?v='+version+'" media="print" onload="this.media=\'all\'"></head>');
html=html.replace(/<script type="module" src="[^"]+"><\/script>/g,'').replace('</body>','<script type="module" src="./release/health.js?v='+version+'"></script></body>');
html=html.replace('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js','./release/supabase.js?v=2.120.0');
const hints='<link rel="modulepreload" href="./src/core.js?v='+version+'"><link rel="modulepreload" href="./release/health.js?v='+version+'"><link rel="preload" as="script" href="./release/supabase.js?v=2.120.0">';
html=html.replace('</title>','</title>'+hints);
await writeFile(path.join(root,'index.html'),html);
