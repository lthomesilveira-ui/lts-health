// For local synthetic pages only. On failure report which layout branch
// contributes to horizontal scroll, without copying any field contents.
export function widthEvidence(){
  const root=document.documentElement,host=document.getElementById('screenHost');
  if(root.scrollWidth<=innerWidth+1&&host.scrollWidth<=host.clientWidth+1)return null;
  const limits=[innerWidth,root.scrollWidth,host.clientWidth,host.scrollWidth,getComputedStyle(host).paddingRight];
  const picker=host.querySelector('[data-evolution-point-select]');
  const pickerWidth=picker?[picker.offsetWidth,picker.parentElement.scrollWidth]:null;
  const trace=[];
  function walk(node,level){
    if(level>9)return;
    for(const el of node.children){
      const before=host.scrollWidth,style=el.getAttribute('style'),rect=el.getBoundingClientRect();
      el.style.setProperty('display','none','important');
      const after=host.scrollWidth;
      if(style==null)el.removeAttribute('style');else el.setAttribute('style',style);
      const name=el.getAttribute('class')||el.tagName;
      if(after<before||rect.right>host.clientWidth-10||el.scrollWidth>el.clientWidth+1)
        trace.push([level,name,Math.round(rect.right),el.clientWidth,el.scrollWidth,before-after]);
      if(after<before||el.scrollWidth>el.clientWidth+1)walk(el,level+1);
    }
  }
  walk(host,0);
  return {limits,pickerWidth,trace:trace.slice(0,30)};
}
