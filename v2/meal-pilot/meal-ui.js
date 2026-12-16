import {catalog,estimate,mealDraft,nutrients,reference} from './meal-model.js';
// Isolated pilot. The caller supplies persistence, not this UI. No image bytes
// leave this module: photos are only a visual reference and are never uploaded.
export function openMealPilot({onConfirm}){
 const dialog=document.createElement('dialog');dialog.className='ltsMealPilot';dialog.style.cssText='width:min(92vw,520px);height:min(86dvh,720px);max-height:86dvh;overflow:hidden;border:0;border-radius:16px;padding:18px;box-sizing:border-box;font:16px/1.4 system-ui;color:#17324f;background:#fff';
 dialog.innerHTML=`<form><header style="display:flex;justify-content:space-between;align-items:center"><h2>Registrar refeição</h2><button type="button" data-close aria-label="Fechar">×</button></header>
 <div class="meal-scroll"><p>Foto opcional para conferência. Neste piloto, escolha os alimentos e informe as porções; não há reconhecimento automático.</p>
 <label>Tirar foto <input type="file" accept="image/*" capture="environment" data-photo="camera"></label>
 <label>Escolher foto <input type="file" accept="image/*" data-photo="gallery"></label>
 <div data-preview></div><button hidden type="button" data-remove-photo>Remover foto</button>
 <fieldset style="border:0;padding:0"><legend>Alimentos, porções e estimativas</legend><div data-items></div><button type="button" data-add>+ Alimento</button></fieldset>
 <p data-totals role="status"></p><p>Revise os valores antes de salvar. Óleo, molho e porção podem alterar os resultados.</p>
 <details><summary>Fonte das estimativas</summary><a target="_blank" rel="noopener noreferrer" href="${reference}">TACO / NEPA–UNICAMP, 4ª edição, tabela 1</a></details></div>
 <footer class="meal-confirm"><p data-status role="status"></p><button type="submit">Salvar estimativa</button></footer></form>`;
 const style=document.createElement('style');style.textContent='.ltsMealPilot::backdrop{background:#10233599}.ltsMealPilot form{display:flex;flex-direction:column;height:100%;margin:0;min-height:0;overflow:hidden}.ltsMealPilot header{flex:none}.ltsMealPilot .meal-scroll{flex:1 1 0;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;padding:2px}.ltsMealPilot label{display:block;margin:.5rem 0}.ltsMealPilot input:not([type=checkbox]),.ltsMealPilot select{box-sizing:border-box;width:100%;font:inherit;padding:.6rem;border:1px solid #aab8c5;border-radius:7px}.ltsMealPilot button{min-height:44px;padding:.55rem .8rem;font:inherit;font-weight:600;border:1px solid #97a9ba;background:#edf5ff;border-radius:8px;color:#13558f}.ltsMealPilot .meal-confirm{flex:0 0 auto;position:relative;z-index:4;background:#fff;padding:8px 0 12px;border-top:1px solid #d8e1ea;isolation:isolate}.ltsMealPilot button[type=submit]{width:100%;background:#176dc6;color:#fff}.ltsMealPilot fieldset section{border:1px solid #d8e1ea;border-radius:10px;padding:10px;margin:10px 0}.ltsMealPilot .macros{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}.ltsMealPilot img{max-width:100%;max-height:180px;object-fit:contain}.ltsMealPilot h2{margin:0;font-size:23px}.ltsMealPilot p{margin:.6rem 0}';
 dialog.append(style);document.body.append(dialog);dialog.showModal();
 const form=dialog.querySelector('form'),container=dialog.querySelector('[data-items]'),status=dialog.querySelector('[data-status]'),preview=dialog.querySelector('[data-preview]');
 let url=null,photoUsed=false,busy=false,recordId=crypto.randomUUID(),submitted=null;
 function releasePhoto(){if(url)URL.revokeObjectURL(url);url=null;photoUsed=false;preview.replaceChildren();dialog.querySelector('[data-remove-photo]').hidden=true;for(const n of dialog.querySelectorAll('[data-photo]'))n.value='';}
 function readRows(){return [...container.querySelectorAll('section')].map(s=>({referenceId:s.querySelector('select').value,food:s.querySelector('[name=food]').value,grams:s.querySelector('[name=grams]').value,...Object.fromEntries(nutrients.map(k=>[k,s.querySelector('[name='+k+']').value])),uncertainty:Object.fromEntries(['portion','oil','sauce'].map(k=>[k,s.querySelector('[name='+k+']').checked]))}));}
 function totals(){try{const t=mealDraft(readRows(),{photoUsed}).totals;dialog.querySelector('[data-totals]').textContent=`Total estimado: ${t.kcal} kcal · P ${t.protein} g · C ${t.carbs} g · G ${t.fat} g`;}catch{dialog.querySelector('[data-totals]').textContent='Complete os alimentos para estimar o total.';}}
 function addRow(){const s=document.createElement('section');s.innerHTML=`<label>Referência <select><option value="">Outro — informar manualmente</option></select></label><label>Alimento <input name="food" required maxlength="140"></label><label>Porção (g) <input name="grams" required type="number" min="0.1" step="0.1" inputmode="decimal"></label><div class="macros">${[['kcal','Calorias (kcal)'],['protein','Proteínas (g)'],['carbs','Carboidratos (g)'],['fat','Gorduras (g)']].map(([key,label])=>`<label>${label}<input name="${key}" required type="number" min="0" step="0.1" inputmode="decimal"></label>`).join('')}</div>
 <label><input name="portion" type="checkbox" checked> Porção estimada</label><label><input name="oil" type="checkbox" checked> Óleo não confirmado</label><label><input name="sauce" type="checkbox" checked> Molho não confirmado</label><button type="button" data-estimate>Calcular pela referência</button> <button type="button" data-delete>Remover</button>`;
 const select=s.querySelector('select');for(const item of catalog){const option=document.createElement('option');option.value=item.id;option.textContent=item.name;select.append(option);}
 function apply(){const selected=catalog.find(x=>x.id===select.value),v=estimate(select.value,s.querySelector('[name=grams]').value);if(selected)s.querySelector('[name=food]').value=selected.name;if(v)for(const k of nutrients)s.querySelector('[name='+k+']').value=v[k];totals();}
 select.addEventListener('change',apply);s.querySelector('[data-estimate]').addEventListener('click',apply);
 s.querySelector('[name=grams]').addEventListener('change',apply);
 s.querySelector('[data-delete]').addEventListener('click',()=>{if(container.children.length>1){s.remove();totals();}});
 s.addEventListener('input',totals);container.append(s);totals();}
 for(const input of dialog.querySelectorAll('[data-photo]'))input.addEventListener('change',()=>{
   const f=input.files?.[0];releasePhoto();
   if(!f)return;
   if(!f.type.startsWith('image/')||f.size>20*1024*1024){status.textContent='Selecione uma foto de até 20 MB.';return;}
   url=URL.createObjectURL(f);const img=document.createElement('img');img.alt='Foto da refeição para conferência';img.src=url;
   img.onerror=()=>{releasePhoto();status.textContent='Não foi possível abrir a foto. Você pode continuar sem ela.';};
   preview.append(img);photoUsed=true;dialog.querySelector('[data-remove-photo]').hidden=false;status.textContent='Foto local; nenhum envio.';
 });
 dialog.querySelector('[data-remove-photo]').onclick=releasePhoto;dialog.querySelector('[data-add]').onclick=addRow;
 const close=()=>{if(busy)return;releasePhoto();dialog.close();dialog.remove();};dialog.querySelector('[data-close]').onclick=close;
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 form.addEventListener('submit',async e=>{e.preventDefault();if(busy)return;
  try{const draft=mealDraft(readRows(),{photoUsed});if(!submitted)submitted={entry_id:recordId,...draft};busy=true;for(const el of form.elements)el.disabled=true;status.textContent='Salvando…';
  await onConfirm(submitted);busy=false;close();
  }catch(err){busy=false;for(const el of form.elements)el.disabled=!!submitted&&el.type!=='submit';status.textContent=submitted?'Não foi possível confirmar. Tente salvar novamente; o mesmo identificador será usado.':err.message;}
 });
 addRow();return {dialog,close};
}
