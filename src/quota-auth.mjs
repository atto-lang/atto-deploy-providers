// Trusted composition root. This is not a production provider or key-management system.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {openLedger} from './quota-ledger.mjs';
const MAX=(1n<<64n)-1n;
const valid=x=>typeof x==='bigint'&&x>=0n&&x<=MAX;
const id=x=>typeof x==='string'&&x.length>=1&&x.length<=128&&! /[^A-Za-z0-9_.-]/.test(x);
const digest=x=>typeof x==='string'&&x.length===64&&! /[^0-9a-f]/.test(x);
const record=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const costValid=x=>Array.isArray(x)&&x.length===2&&[x[0],x[1]].every(v=>valid(v)&&v>0n);
export function quotaReceiptBytes(scope,provider,keyId,epoch,ticket,cost,outcome){
 if(!digest(scope)||!id(provider)||!id(keyId)||!valid(epoch)||!id(ticket)||!costValid(cost)||!['commit','cancel'].includes(outcome))throw Error('invalid receipt');
 return Buffer.from('atto-quota-receipt-v1\0'+JSON.stringify([scope,provider,keyId,String(epoch),ticket,cost.map(String),outcome]),'utf8');
}
export function openAuthenticatedLedger(path,caps,{scope,provider,keyId,publicKey}){
 if(!digest(scope)||!id(provider)||!id(keyId))throw Error('invalid binding');
 const key=publicKey?.type==='public'?publicKey:createPublicKey(publicKey);
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')throw Error('Ed25519 required');
 const fingerprint=createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex');
 const binding=createHash('sha256').update(JSON.stringify(['atto-quota-binding-v1',scope,provider,keyId,fingerprint])).digest('hex');
 const db=openLedger(path,caps,binding);
 function settle(receipt){
  let epoch,ticket,cost,outcome;
  try{
   if(!record(receipt,['epoch','ticket','cost','outcome','signature']))return 'UNVERIFIED';
   ({epoch,ticket,outcome}=receipt);cost=[receipt.cost?.[0],receipt.cost?.[1]];
   if(!costValid(receipt.cost))return 'UNVERIFIED';
   const signature=receipt.signature;
   if(typeof signature!=='string'||signature.length!==86||/[^A-Za-z0-9_-]/.test(signature))return 'UNVERIFIED';
   const raw=Buffer.from(signature,'base64url');
   if(raw.length!==64||raw.toString('base64url')!==signature||!verify(null,quotaReceiptBytes(scope,provider,keyId,epoch,ticket,cost,outcome),key,raw))return 'UNVERIFIED';
  }catch{return 'UNVERIFIED'}
  return db.settle(epoch,ticket,outcome,outcome==='cancel',cost);
 }
 // No raw boolean refund authority is exposed through this facade.
 return Object.freeze({snapshot:db.snapshot,reserve:db.reserve,rotate:db.rotate,close:db.close,settle,markUnknown:(epoch,ticket)=>db.settle(epoch,ticket,'unknown')});
}
