// Advisory receipt verifier; key trust and provider-side observation are external.
import {createPublicKey,verify} from 'node:crypto';
const MAX=(1n<<64n)-1n;
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)&&x.length===64;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_.-]{0,127}$(?![\s\S])/.test(x);
const record=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const dense=(x,n)=>Array.isArray(x)&&x.length<=n&&Object.keys(x).length===x.length&&Array.from({length:x.length},(_,i)=>Object.hasOwn(x,i)).every(Boolean);
const validEpoch=x=>typeof x==='bigint'&&x>0n&&x<=MAX;
const compare=(a,b)=>a<b?-1:a>b?1:0;
const ticketKeys=['scope','epoch','baseline','desired','plan'];
function ticket(t){
 if(!record(t,ticketKeys)||!validEpoch(t.epoch)||![t.scope,t.baseline,t.desired,t.plan].every(digest))throw Error('invalid ticket');
 return {scope:t.scope,epoch:String(t.epoch),baseline:t.baseline,desired:t.desired,plan:t.plan};
}
function observed(o,scope){
 if(!record(o,['scope','revision','cohorts'])||o.scope!==scope||!digest(o.revision)||!dense(o.cohorts,12)||!o.cohorts.length)throw Error('invalid observation');
 const cs=o.cohorts.map(c=>{
  if(!record(c,['id','artifacts'])||!id(c.id)||!dense(c.artifacts,6)||!c.artifacts.length||!c.artifacts.every(digest)||new Set(c.artifacts).size!==c.artifacts.length)throw Error('invalid cohort');
  return {id:c.id,artifacts:[...c.artifacts].sort(compare)};
 }).sort((a,b)=>compare(a.id,b.id));
 if(new Set(cs.map(c=>c.id)).size!==cs.length||cs.reduce((n,c)=>n+c.artifacts.length,0)>12)throw Error('invalid cohort set');
 return {scope,revision:o.revision,cohorts:cs};
}
export function receipt_bytes(provider,key_id,t,outcome,o){
 if(!id(provider)||!id(key_id)||!['APPLIED','NOT_APPLIED'].includes(outcome))throw Error('invalid receipt identity');
 const tk=ticket(t);
 return Buffer.from('atto-provider-receipt-v1\0'+JSON.stringify({version:1,provider,key_id,ticket:tk,outcome,observed:observed(o,tk.scope)}),'utf8');
}
// A verifier is bound at the trusted composition root to one provider, key and scope.
// A valid signature is an attestation, not proof that a provider actually acted.
export function bind_receipt_verifier({provider,key_id,scope,public_key}){
 if(!id(provider)||!id(key_id)||!digest(scope))throw Error('invalid verifier binding');
 const key=public_key?.type==='public'?public_key:createPublicKey(public_key);
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')throw Error('Ed25519 public key required');
 return (t,outcome,evidence)=>{
  try{
   if(t.scope!==scope||!record(evidence,['provider','key_id','observed','signature'])||evidence.provider!==provider||evidence.key_id!==key_id||typeof evidence.signature!=='string'||evidence.signature.length!==86||!/^[A-Za-z0-9_-]+$/.test(evidence.signature))return null;
   const sig=Buffer.from(evidence.signature,'base64url');if(sig.length!==64||sig.toString('base64url')!==evidence.signature)return null;
   const o=observed(evidence.observed,scope),bytes=receipt_bytes(provider,key_id,t,outcome,o);
   return verify(null,bytes,key,sig)?o:null;
  }catch{return null}
 };
}
