import {sb,state,fixtureMode,CONFIG,esc,fmtDate} from './core.js';
import {diaryStatus} from './polar-readings.js';
import {renderAutoExportConnection} from './health-auto-export-connection.js';
import {localHealthDay} from './health-context.js';

let pending=null,sessionOwner=null;
const callback=`${CONFIG.url}/functions/v1/health-polar-callback`;
async function invoke(action,trigger='manual'){
  if(fixtureMode)return {configured:false,connected:false,callback_url:callback};
  if(!sb?.functions?.invoke)throw Error('unavailable');
  const {data,error}=await sb.functions.invoke('health-polar-connection',{body:{action,...(action==='sync'?{trigger}:{})}});if(error||data?.error)throw Error('unavailable');return data;
}
export async function checkDiary(owner){
  if(fixtureMode)return null;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
  try{
    const {data,error}=await sb.from('health_polar_total_sync_status').select('status,checked_at')
      .eq('user_id',owner).abortSignal(controller.signal).maybeSingle();
    return error?{status:'unavailable'}:data;
  }catch{return {status:'unavailable'};}
  finally{clearTimeout(timer);}
}
export function resetPolarConnection(){state.polarConnection=null;sessionOwner=null;pending=null;}
export async function checkPolarConnection({syncOnOpen=false}={}){
  const owner=state.session?.user?.id;if(!owner)return false;
  if(pending&&sessionOwner===owner)return syncOnOpen?pending.then(()=>state.session?.user?.id===owner?checkPolarConnection({syncOnOpen:true}):false):pending;
  sessionOwner=owner;state.polarConnection={status:'loading'};
  const diaryCheck=checkDiary(owner);
  const task=(async()=>{
    try{
      let result=await invoke('status'),synced=false;
      if(syncOnOpen&&result.configured&&result.connected&&(!result.last_attempt_at||Date.now()-Date.parse(result.last_attempt_at)>6*3600000)){
        const sync=await invoke('sync','app_open');synced=sync.synced===true;result=await invoke('status');
      }
      const diary=await diaryCheck;
      if(state.session?.user?.id===owner)state.polarConnection={...result,status:'ready',diary};
      return state.session?.user?.id===owner&&synced;
    }catch{const diary=await diaryCheck;if(state.session?.user?.id===owner)state.polarConnection={status:'error',diary};return false;}
    finally{if(pending===task)pending=null;}
  })();pending=task;return task;
}
export async function actOnPolar(action){
  if(!['start','start_activity','sync','activity','disconnect'].includes(action))return false;
  const owner=state.session?.user?.id;if(!owner)return false;
  state.polarConnection={...state.polarConnection,busy:true,message:''};
  try{
    const result=await invoke(action);if(state.session?.user?.id!==owner)return false;
    if(action==='start'||action==='start_activity'){
      const url=new URL(result.authorization_url);if(url.origin!=='https://auth.polar.com'||url.pathname!=='/oauth/authorize')throw Error('unexpected_url');
      location.assign(url.href);return false;
    }
    await checkPolarConnection();
    if(action==='activity'){
      const activity=result.activity;
      state.polarConnection.activity_read=activity;
      state.polarConnection.message=activity?.read?activity.observations?'Amostras Polar conferidas por aparelho. Elas não comprovam o total de um dia completo.':activity.status==='empty'?'O Polar não retornou dias de atividade nesta consulta. Isso não significa zero passos.':'O Polar retornou datas de atividade, mas não amostras de passos. Isso não significa zero passos.':result.in_progress?'Já existe uma atualização em andamento.':activity?.status==='authorization_required'?'A leitura dos passos ainda precisa da sua autorização oficial no Polar.':'Não foi possível concluir a consulta de passos. Treinos, sono e amostras anteriores foram preservados.';
      return Number(activity?.written)>0;
    }
    state.polarConnection.message=action==='disconnect'?'Autorização removida do LTS. O histórico recebido permanece disponível.':result.synced?'Consulta horária concluída. O gasto total é consultado a cada 30 minutos.':result.in_progress?'Já existe uma atualização em andamento.':'A atualização não foi concluída. O histórico anterior continua disponível.';
    return result.synced===true;
  }catch{if(state.session?.user?.id===owner)state.polarConnection={...state.polarConnection,busy:false,message:'Não foi possível concluir agora. Atualize o estado da conexão para tentar novamente.'};return false;}
}
function syncDate(value){
  const instant=new Date(value);
  return Number.isFinite(instant.getTime())?fmtDate(localHealthDay(instant)):'—';
}
function renderPolarActivity(s,connected,busy){
  if(!connected)return '';
  const authorized=s.activity_authorized===true,rows=Array.isArray(s.activity_observations)?s.activity_observations:[];
  const records=rows.filter(row=>row&&row.observed_steps!=null&&String(row.observed_steps).trim()!==''&&row.unit==='count'&&Number.isSafeInteger(Number(row.observed_steps))&&Number(row.observed_steps)>=0&&Number.isSafeInteger(row.sample_count)&&row.sample_count>0);
  const message=!authorized?'A conta atual permite treinos e sono. A leitura dos passos precisa de uma autorização adicional no Polar.':s.activity_status_unavailable?'Não foi possível conferir as amostras de passos agora. Os outros dados Polar continuam independentes.':records.length?'Amostras recebidas diretamente do Polar, separadas por aparelho. Elas não são somadas às do iPhone e não comprovam o total de um dia completo.':'Nenhuma amostra de passos foi recebida por esta conexão. A autorização, sozinha, não confirma disponibilidade na origem.';
  return `<section data-polar-activity><h3>Passos Polar</h3><p role="status">${esc(message)}</p><button type="button" data-polar-action="${authorized?'activity':'start_activity'}" ${busy?'disabled':''}>${authorized?'Conferir passos do Polar':'Permitir passos do Polar'}</button>${records.length?`<details class="sourceMore"><summary>Amostras recebidas do Polar</summary><ul>${records.map(row=>`<li><strong>${esc(fmtDate(row.date))} · ${esc(Number(row.observed_steps).toLocaleString('pt-BR'))} passos nas amostras</strong><p>${esc(row.source_name)} · ${esc(row.sample_count)} amostras. Recebimento: ${esc(row.received_at?new Date(row.received_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'não informado')}.</p></li>`).join('')}</ul></details>`:''}</section>`;
}
export function renderConnections(){
  const s=state.polarConnection,verified=s?.status==='ready',connected=verified&&s.connected,configured=verified&&s.configured,busy=s?.busy;
  const scheduled=connected&&s.update_mode==='scheduled_hourly';
  const reconnect=connected&&(s.sync_error==='authorization_expired'||s.diary?.status==='authorization_error');
  const scheduleNote=scheduled?'O Health consulta treinos, sono e amostras de passos a cada hora, sem precisar abrir o app. O Health consulta o gasto total na API da Polar a cada 30 minutos, mesmo com o site fechado.':s?.update_mode==='unverified'?'Não foi possível verificar as atualizações automáticas agora. O histórico permanece disponível.':'';
  const label=!s||s.status==='loading'?'Verificando conexão':s.status==='error'?'Conexão indisponível agora':connected?'Conta conectada':configured?'Pronta para conectar':'Configuração pendente';
  return `<section class="card sectionGap ltsConnections" data-connections><h2>Atualizações das suas contas</h2><p>Conecte suas contas para atualizar o histórico. Os arquivos já importados continuam disponíveis.</p><div class="sourceStatusGrid"><article class="sourceStatus"><div class="sourceStatusTop"><b>Polar Flow</b><span class="pill">${esc(label)}</span></div><p>${connected?`<b>Treinos, sono e passos</b> · Última atualização concluída: ${s.last_sync_at?syncDate(s.last_sync_at):'ainda não houve sincronização'}. Treinos Polar e sono mantêm sua origem. As sessões de musculação não são contadas novamente. ${scheduled?`Última atualização automática concluída para esses dados em ${s.last_scheduled_sync_at?esc(new Date(s.last_scheduled_sync_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})):'aguardando a primeira atualização'}.`:''}`:!verified?(s?.status==='error'?'Não foi possível verificar a conexão agora. Tente novamente; o histórico já importado continua guardado.':'Estamos verificando a conexão com o Polar.'):configured?'Autorize a leitura dos seus treinos e do sono na página oficial do Polar.':'A conexão ainda precisa ser configurada. As instruções de ativação estão logo abaixo.'}</p>${connected&&scheduleNote?`<p>${esc(scheduleNote)}</p>`:''}${s?.diary&&s.diary.status!=='ok'?`<p class="healthSourceCaution" role="status"><b>Gasto total</b> · ${esc(diaryStatus(s))}</p>`:''}${reconnect?'<p role="status">A autorização do Polar expirou. Autorize a conexão para voltar a receber dados.</p>':s?.sync_error?'<p role="status">A última tentativa não terminou. Tente atualizar novamente. O histórico anterior permanece disponível.</p>':''}${configured&&(!connected||reconnect)?`<button type="button" data-polar-action="${connected&&s.diary?.status==='authorization_error'?'start_activity':'start'}" ${busy?'disabled':''}>${connected?'Autorizar novamente':'Conectar Polar'}</button>`:''}${connected?`<button type="button" data-polar-action="sync" ${busy?'disabled':''}>Atualizar treinos, sono e passos</button><button type="button" data-polar-action="disconnect" ${busy?'disabled':''}>Desconectar conta</button>`:''}${renderPolarActivity(s,connected,busy)}<button type="button" data-polar-check ${busy?'disabled':''}>Verificar conexão</button><details class="sourceMore" data-disclosure="polar-setup"><summary>Configuração avançada do Polar</summary><p>Registre uma aplicação chamada LTS Health no <a href="https://admin.polaraccesslink.com" target="_blank" rel="noopener noreferrer">painel oficial Polar AccessLink</a>, usando o endereço do LTS como site.</p><p>Endereço de retorno da autorização:</p><code class="ltsCallback">${esc(callback)}</code><p>As credenciais da integração precisam ser configuradas na área segura do servidor. Não envie a senha Polar nem o segredo da integração pelo chat. Depois, o botão Conectar Polar abrirá a autorização oficial.</p></details></article><article class="sourceStatus"><div class="sourceStatusTop"><b>MyFitnessPal</b><span class="pill">Pelo Saúde do iPhone</span></div><p>A alimentação pode chegar pelo Saúde do iPhone, usando o Health Auto Export. As datas disponíveis e a situação dos envios aparecem logo abaixo.</p><p>Os arquivos originais do histórico continuam com prioridade. A água só chega por esta conexão quando estiver registrada no Saúde. O histórico antigo de água do MyFitnessPal pode ser importado separadamente.</p><details class="sourceMore" data-disclosure="mfp-export"><summary>Atualizar alimentação por arquivo</summary><p>No app MyFitnessPal, abra Mais ou Perfil → Nutrição → Exportar, escolha o período e solicite a exportação. Esse recurso exige Premium ou Premium+. O MyFitnessPal envia por e-mail um ZIP com alimentação, exercícios e medidas; envie o ZIP original em Adicionar arquivo, escolhendo MyFitnessPal.</p><p>O volume de água precisa de uma fonte própria: não será calculado a partir de calorias, líquidos ou bioimpedância. Para o histórico de água, use Importar histórico do MFP.</p><a href="https://support.myfitnesspal.com/hc/en-us/articles/360032273352-Export-your-nutrition-progress-and-exercise-data" target="_blank" rel="noopener noreferrer">Instruções oficiais de exportação ›</a><p><a href="https://www.myfitnesspal.com/apps/api/version" target="_blank" rel="noopener noreferrer">Informações técnicas de integração do MyFitnessPal ›</a></p></details></article></div><p class="footerNote" role="status">${esc(s?.message||'Para atualizar uma conta, conecte-a usando a autorização oficial do aplicativo.')}</p></section>${renderAutoExportConnection()}`;
}
