import {config,configured,service,tokenExchange} from '../_shared/polar-runtime.mjs';
import {digest,encryptTokens,decryptTokens} from '../_shared/polar-contract.mjs';
import {syncDaily} from '../_shared/polar-daily-sync.mjs';
const answer=(status:number,data:Record<string,unknown>)=>new Response(JSON.stringify(data),
 {status,headers:{'Cache-Control':'no-store','Content-Type':'application/json'}});
// Signed-in clients cannot start jobs. A short-lived database ticket is
// consumed exactly once before any connection or credential is read.
Deno.serve(async req=>{
 if(req.method!=='POST'||req.headers.has('origin'))return answer(403,{error:'forbidden'});
 const ticket=req.headers.get('x-lts-daily')||'';
 if(!/^[a-f0-9]{64}$/.test(ticket))return answer(401,{error:'unauthorized'});
 try{
  const c=config();
  if(!configured(c))return answer(503,{error:'configuration_required'});
  const db=service(c);
  const claim=await db.rpc('health_polar_claim_daily',{p_hash:await digest(ticket)});
  if(claim.error||claim.data!==true)return answer(401,{error:'unauthorized'});
  if(await req.text()!=='{}')return answer(400,{error:'bad_request'});
  const {data,error}=await db.from('health_polar_connections').select('user_id').contains('scopes',['activity:read']).limit(51);
  if(error||!data||data.length>50)throw Error();
  const deps={
   recover:2,
   renew:(refresh_token:string)=>tokenExchange(c,{grant_type:'refresh_token',refresh_token}),
   open:(blob:string,id:string)=>decryptTokens(blob,c.encryptionKey,id),
   seal:(value:unknown,id:string)=>encryptTokens(value,c.encryptionKey,id)
  };
  const counts={attempted:data.length,completed:0,incomplete:0,busy:0,failed:0};
  for(let i=0;i<data.length;i+=3){
   const results=await Promise.all(data.slice(i,i+3).map(async (r:{user_id:string})=>{
    try{return await syncDaily(db,r.user_id,deps);}catch{return 'save_error';}
   }));
   for(const status of results){
    if(status==='ok')counts.completed++;
    else if(status==='busy')counts.busy++;
    else if(status==='partial'||status==='no_reading')counts.incomplete++;
    else counts.failed++;
   }
  }
  return answer(counts.failed?503:200,counts);
 }catch{return answer(503,{error:'unavailable'});}
});
