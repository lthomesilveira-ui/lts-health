// Presentation only. Move existing nodes, retaining their IDs, labels and listeners.
const names={
  hoje:'Registro de hoje',nutricao:'Alimentação',treinos:'Treinos',evolucao:'Progresso',
  saude:'Exames',bio:'Medições',analise:'Resumo do período',tratamentos:'Protocolos',
  dados:'Atualização das fontes',timeline:'Histórico'
};
const clean=s=>String(s||'').trim().replace(/\s+/g,' ');
const aboutTitle='Sobre estes dados';
const titleOf=node=>clean(node.querySelector(':scope > summary')?.textContent);
const isAbout=node=>/^Sobre (?:estes|os) dados$/i.test(titleOf(node));
function noteHeading(node,route){
  const name=clean(node.dataset.readingNote);
  if(name&&name!=='true')return name;
  const group=node.parentElement?.closest('article,section,details');
  const label=group?.querySelector(':scope > h2,:scope > h3,:scope > header h2,:scope > summary b,:scope > header h3');
  const s=clean(label?.textContent);
  return s&&s!==aboutTitle&&s.length<55?s:names[route]||'Como ler';
}
export function revealSection(node){
  for(let parent=node;parent;parent=parent.parentElement){
    if(parent.tagName==='DETAILS')parent.open=true;
  }
  return node;
}
export function collectReadingNotes(host,route){
  if(!host?.querySelectorAll||!host.firstElementChild)return;
  const root=host.firstElementChild;
  if(route==='saude'){
    const method=host.querySelector('#productLabMethodDetails');
    if(method){
      method.dataset.readingAbout='';
      method.dataset.disclosure='labs-method';
      method.querySelector('summary').textContent=aboutTitle;
      host.querySelectorAll('.ltsLabReferenceLegend small,.ltsLabSeriesDetails + .ltsLabScaleNote').forEach(n=>n.dataset.readingNote='');
    }
  }
  let panel=host.querySelector('details[data-reading-about]');
  const notes=[...host.querySelectorAll('details,[data-reading-note]')].filter(node=>
    node!==panel&&(node.hasAttribute('data-reading-note')||node.hasAttribute('data-reading-about')||isAbout(node)));
  // Sources attached to an interactive chart remain selectable in that chart.
  // Explicitly marked notes always travel to the page-level explanation.
  const pending=[];
  for(const node of notes){
    const heading=noteHeading(node,route);
    if(!node.hasAttribute('data-reading-note')&&node.matches('details')&&
      (node.closest('[data-health-dashboard]')||node.querySelector('select,input,textarea,form,[data-coverage-audit]'))){
      if(isAbout(node))node.querySelector(':scope > summary').textContent=node.querySelector('select')?'Escolher fonte':'Detalhes de '+heading;
      continue;
    }
    if(node.closest('details[data-reading-about]')===panel&&panel||node.parentElement?.closest('[data-reading-note]')){
      if(isAbout(node))node.querySelector(':scope > summary').textContent=heading;
      continue;
    }
    pending.push({node,heading});
  }
  if(!panel&&!pending.length)return;
  if(!panel){
    panel=document.createElement('details');
    const summary=document.createElement('summary');
    summary.textContent=aboutTitle;panel.append(summary);
    (root.matches('article,section,div')?root:host).append(panel);
  }
  panel.dataset.readingAbout='';
  if(!panel.dataset.disclosure)panel.dataset.disclosure='reading-about-'+route;
  const seen=new Set();
  for(const {node,heading} of pending){
    if(node.contains(panel)||!host.contains(node))continue;
    const isFolder=node.matches('details');
    const summary=isFolder&&node.querySelector(':scope > summary');
    const key=clean(node.textContent);
    if(!key&&!node.querySelector('input,select,button'))continue;
    if(!node.querySelector('input,select,button,a,[id]')&&!node.id){
      if(seen.has(key)){node.remove();continue;}
      seen.add(key);
    }
    if(summary){
      if(isAbout(node))summary.textContent=heading;
      node.removeAttribute('data-reading-about');
      node.open=false;
    }
    const parent=node.parentElement;
    panel.append(node);
    if(parent.matches('.ltsCompositionTrust,.ltsLabsTrust,[data-evidence-traceability]')&&!parent.querySelector('details'))parent.remove();
  }
}
