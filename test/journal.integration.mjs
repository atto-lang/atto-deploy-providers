import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {bind_receipt_verifier,receipt_bytes} from '../src/receipt.mjs';
if(process.argv.length!==3)throw Error('provide reviewed atto-gitops/src directory');
const load=name=>import(pathToFileURL(resolve(process.argv[2],name)).href);
const {open_stage_journal}=await load('stage-journal.mjs');
const {provision_stage_sqlite,open_stage_sqlite}=await load('stage-sqlite.mjs');
const {observed_fingerprint}=await load('stage-admission.mjs');
const h=n=>n.toString(16).padStart(64,'0'),scope=h(1),a=h(2),b=h(3),provider='LocalReference',key_id='Key1';
const start=[{id:'A',artifacts:[a]}],next=[{id:'A',artifacts:[a,b]}],goal=[{id:'A',artifacts:[b]}];
const observed={scope,revision:h(10),cohorts:start},applied={scope,revision:h(11),cohorts:next};
const intent={previous:{},desired:{},workspace:{},inventory:{start,goal}};
const preview=()=>({plan:{deployment_authorized:false},previous_fingerprint:a,desired_fingerprint:b,rollout:{status:'FOUND',stages:[start,next,goal],deployment_authorized:false},global_model_route_found:true,deployment_authorized:false,requires_authenticated_live_inventory:true,evidence:'FIXED_TOPOLOGY_HOST_REFERENCE_ONLY'});
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const verify=bind_receipt_verifier({provider,key_id,scope,public_key:publicKey});
const signed=(ticket,outcome,o)=>({provider,key_id,observed:o,signature:sign(null,receipt_bytes(provider,key_id,ticket,outcome,o),privateKey).toString('base64url')});
const root=mkdtempSync(join(tmpdir(),'atto-receipt-'));let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
const status=(r,s)=>{eq(r.status,s);eq(r.deployment_authorized,false)};
function use(path,fn){const s=open_stage_sqlite(path,scope);try{return fn(open_stage_journal(scope,s,preview,verify),s)}finally{s.close()}}
try{
 for(const outcome of ['APPLIED','NOT_APPLIED']){
  const path=join(root,outcome+'.db');provision_stage_sqlite(path,scope,observed);
  const result=use(path,j=>j.reserve_next(0n,observed,intent));status(result,'RESERVED');const t=result.ticket;
  const expected=outcome==='APPLIED'?applied:observed,valid=signed(t,outcome,expected);
  use(path,(j,s)=>{const before=s.read();status(j.report(t,outcome,{...valid,observed:{...expected,revision:h(99)}}),'UNVERIFIED_OUTCOME');eq(s.read(),before);
   const wrong=outcome==='APPLIED'?{...applied,cohorts:goal}:applied;
   status(j.report(t,outcome,signed(t,outcome,wrong)),'POSTCONDITION_MISMATCH');eq(s.read(),before);eq(s.completed(1n),null);
   status(j.mark_interrupted(),'UNKNOWN');status(j.report(t,outcome,valid),'REJECTED');
  });
  use(path,(j,s)=>{status(j.recover(t,outcome,valid),outcome);eq(j.snapshot().observed,observed_fingerprint(expected));eq(j.pending_plan(),null);eq(s.completed(1n).plan,t.plan);status(j.recover(t,outcome,valid),'REJECTED')});
  use(path,(j,s)=>{eq(j.snapshot().epoch,1n);eq(s.completed(1n).plan,t.plan)});
 }
 console.log(JSON.stringify({checks,scope:'ED25519_WITH_LOCAL_SQLITE_REFERENCE'}));
}finally{rmSync(root,{recursive:true,force:true})}
