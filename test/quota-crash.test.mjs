import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {openAuthenticatedLedger,quotaReceiptBytes} from '../src/quota-auth.mjs';
const caps=[3n,4n],cost=[1n,2n],scope='a'.repeat(64),provider='Provider1',keyId='Key1';
const decode=x=>JSON.parse(x,(_,v)=>typeof v==='string'&&/^\d+n$/.test(v)?BigInt(v.slice(0,-1)):v);
const encode=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?String(v)+'n':v);
if(process.argv[2]==='child'){
 const [path,pem,mode,wire]=process.argv.slice(3);
 const db=openAuthenticatedLedger(path,caps,{scope,provider,keyId,publicKey:pem});
 const prepare=DatabaseSync.prototype.prepare,exec=DatabaseSync.prototype.exec;
 const target={reserve_before:'INSERT INTO quota_ticket',refund_before:'UPDATE quota_meta',refund_after_ticket:'UPDATE quota_ticket',rotate_before:'UPDATE quota_meta'}[mode];
 if(target)DatabaseSync.prototype.prepare=function(sql){const stmt=prepare.call(this,sql);if(!sql.startsWith(target))return stmt;return {run(...args){stmt.run(...args);process.kill(process.pid,'SIGKILL');throw Error('kill returned')}}};
 if(mode.endsWith('_after_commit'))DatabaseSync.prototype.exec=function(sql){const out=exec.call(this,sql);if(sql==='COMMIT'){process.kill(process.pid,'SIGKILL');throw Error('kill returned')}return out};
 if(mode.startsWith('reserve'))db.reserve(0n,'x',cost);
 else if(mode.startsWith('refund'))db.settle(decode(wire));
 else if(mode.startsWith('rotate'))db.rotate(0n);
 else throw Error('invalid test mode');
 throw Error('failpoint did not fire');
}
const root=mkdtempSync(join(tmpdir(),'atto-quota-crash-'));
const {publicKey,privateKey}=generateKeyPairSync('ed25519'),pem=publicKey.export({type:'spki',format:'pem'});
const cfg={scope,provider,keyId,publicKey};
const receipt={epoch:0n,ticket:'x',cost,outcome:'cancel',signature:sign(null,quotaReceiptBytes(scope,provider,keyId,0n,'x',cost,'cancel'),privateKey).toString('base64url')};
let checks=0,kills=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
function killAt(path,mode){const p=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'child',path,pem,mode,encode(receipt)],{encoding:'utf8',timeout:10000});assert.equal(p.error,undefined);assert.equal(p.status,null,p.stderr);eq(p.signal,'SIGKILL');kills++}
function use(path,fn){const d=openAuthenticatedLedger(path,caps,cfg);try{return fn(d)}finally{d.close()}}
try{
 for(const mode of ['reserve_before','reserve_after_commit','refund_before','refund_after_ticket','refund_after_commit','rotate_before','rotate_after_commit']){
  const path=join(root,mode+'.db');
  use(path,d=>{if(mode.startsWith('refund'))eq(d.reserve(0n,'x',cost),'RESERVED');if(mode.startsWith('rotate')){eq(d.reserve(0n,'x',cost),'RESERVED');eq(d.markUnknown(0n,'x'),'CONSUMED')}});
  killAt(path,mode);
  use(path,d=>{
   if(mode.startsWith('reserve')){const committed=mode.endsWith('_after_commit');eq(d.snapshot().used,committed?cost:[0n,0n]);eq(d.reserve(0n,'x',cost),committed?'DUPLICATE':'RESERVED');eq(d.settle(receipt),'REFUNDED');eq(d.snapshot().used,[0n,0n])}
   else if(mode.startsWith('refund')){const committed=mode.endsWith('_after_commit');eq(d.snapshot().used,committed?[0n,0n]:cost);eq(d.settle(receipt),committed?'NOT_PENDING':'REFUNDED');eq(d.settle(receipt),'NOT_PENDING');eq(d.snapshot().used,[0n,0n])}
   else {const committed=mode.endsWith('_after_commit');eq(d.snapshot().epoch,committed?1n:0n);eq(d.snapshot().used,committed?[0n,0n]:cost);eq(d.rotate(0n),committed?'STALE':'ROTATED');eq(d.settle(receipt),'STALE');eq(d.snapshot().used,[0n,0n])}
  });
 }
 assert.equal(kills,7);console.log(`QUOTA_CRASH_PASS checks=${checks} kills=${kills} scope=LOCAL_SQLITE_PROCESS_CRASH_ONLY`);
}finally{rmSync(root,{recursive:true,force:true})}
