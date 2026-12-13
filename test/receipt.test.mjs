import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {bind_receipt_verifier,receipt_bytes} from '../src/receipt.mjs';
const h=n=>n.toString(16).padStart(64,'0'),scope=h(1),provider='LocalReference',key_id='Key1';
const {publicKey,privateKey}=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
const t={scope,epoch:1n,baseline:h(2),desired:h(3),plan:h(4)};
const o={scope,revision:h(5),cohorts:[{id:'A',artifacts:[h(6),h(7)]},{id:'B',artifacts:[h(8)]}]};
const verify=bind_receipt_verifier({provider,key_id,scope,public_key:publicKey});
const signed=(ticket=t,outcome='APPLIED',obs=o,p=provider,k=key_id,sk=privateKey)=>({provider:p,key_id:k,observed:obs,signature:sign(null,receipt_bytes(p,k,ticket,outcome,obs),sk).toString('base64url')});
let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++};const rejects=f=>{assert.throws(f);checks++};
for(const outcome of ['APPLIED','NOT_APPLIED']){
 const e=signed(t,outcome);eq(verify(t,outcome,e),o);eq(verify(t,outcome,e),o); // replay handling belongs to the journal
 for(const k of ['scope','baseline','desired','plan'])eq(verify({...t,[k]:h(99)},outcome,e),null);
 for(const epoch of [0n,2n,(1n<<64n),1,'1'])eq(verify({...t,epoch},outcome,e),null);
 eq(verify(t,outcome==='APPLIED'?'NOT_APPLIED':'APPLIED',e),null);
 for(const v of [{...o,revision:h(99)},{...o,scope:h(99)},{...o,cohorts:[{id:'A',artifacts:[h(6)]}]},{...o,cohorts:[{id:'A',artifacts:[h(6),h(6)]}]},{...o,cohorts:[...o.cohorts,o.cohorts[0]]},{...o,cohorts:[{id:'A\n',artifacts:[h(6)]}]},{...o,cohorts:[]},{...o,extra:true}])eq(verify(t,outcome,{...e,observed:v}),null);
 eq(verify(t,outcome,{...e,provider:'Other'}),null);eq(verify(t,outcome,{...e,key_id:'Key2'}),null);eq(verify(t,outcome,signed(t,outcome,o,provider,key_id,other.privateKey)),null);
 eq(verify(t,outcome,{...e,signature:e.signature+'='}),null);eq(verify(t,outcome,{...e,signature:'x'.repeat(86)}),null);eq(verify(t,outcome,{...e,extra:true}),null);eq(verify(t,outcome,null),null);
 eq(verify(t,outcome,{...e,observed:{...o,cohorts:[...o.cohorts].reverse().map(c=>({...c,artifacts:[...c.artifacts].reverse()}))}}),o);
 for(let i=0;i<64;i++){const sig=Buffer.from(e.signature,'base64url');sig[i]^=1;eq(verify(t,outcome,{...e,signature:sig.toString('base64url')}),null)}
}
const max={...t,epoch:(1n<<64n)-1n};eq(verify(max,'APPLIED',signed(max)),o);
rejects(()=>receipt_bytes(provider,key_id,{...t,epoch:0n},'APPLIED',o));rejects(()=>receipt_bytes(provider,key_id,t,'UNKNOWN',o));
rejects(()=>bind_receipt_verifier({provider,key_id,scope,public_key:generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey}));
const pem=publicKey.export({type:'spki',format:'pem'});eq(bind_receipt_verifier({provider,key_id,scope,public_key:pem})(t,'APPLIED',signed()),o);
console.log(JSON.stringify({checks,signature_byte_mutations:128,scope:'LOCAL_ED25519_RECEIPT_REFERENCE'}));
