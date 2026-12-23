// Only the five visible statements and their dates. Never send the page URL,
// account name, calendar details or records to a sharing or PDF service.
export function storyText(root){
  const period=root.querySelector('[data-story-period]')?.textContent.trim();
  const lines=Array.from(root.querySelectorAll('[data-story-line]'),el=>el.textContent.trim());
  if(!period||lines.length!==5||lines.some(line=>!line))return '';
  return 'LTS Health · Últimos 7 dias encerrados · '+period+'\n'+lines.join('\n');
}

export async function shareWeeklyStory(button){
  const root=button.closest('[data-weekly-story]');
  if(!root||button.disabled)return;
  const message=root.querySelector('[data-story-status]'),manual=root.querySelector('[data-story-copy]');
  const text=storyText(root);
  manual.hidden=true;
  manual.value='';
  message.textContent='';
  if(!text){message.textContent='Atualize o relatório para compartilhar.';return;}
  button.disabled=true;
  try{
    if(button.dataset.storyShare==='native'){
      // Canceling or blocking the system sheet must not copy private text.
      await navigator.share({text});
    }else{
      await navigator.clipboard.writeText(text);
      message.textContent='Resumo copiado.';
    }
  }catch(error){
    if(error?.name==='AbortError')return;
    message.textContent='Selecione e copie o resumo abaixo.';
    manual.value=text;
    manual.hidden=false;
    manual.focus();
    manual.select();
  }finally{button.disabled=false;}
}
