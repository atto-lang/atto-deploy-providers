import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openAuthenticatedLedger,quotaReceiptBytes} from '../src/quota-auth.mjs';
import {openLedger} from '../src/quota-ledger.mjs';
const root=mkdtempSync(join(tmpdir(),'atto-quota-auth-')),path=join(root,'ledger.db');
const scope='a'.repeat(64),provider='Provider1',keyId='Key1',caps=[3n,4n];
const {publicKey,privateKey}=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
const cfg={scope,provider,keyId,publicKey};let count=0;const eq=(a,b)=>{assert.deepEqual(a,b);count++};const rejects=f=>{assert.throws(f);count++};
const signed=(epoch=0n,ticket='x',cost=[1n,2n],outcome='cancel',s=scope,p=provider,k=keyId,sk=privateKey)=>({epoch,ticket,cost,outcome,signature:sign(null,quotaReceiptBytes(s,p,k,epoch,ticket,cost,outcome),sk).toString('base64url')});
try{
 let db=openAuthenticatedLedger(path,caps,cfg);eq(db.reserve(0n,'x',[1n,2n]),'RESERVED');const receipt=signed();
 for(const bad of [null,{}, {...receipt,extra:true},{...receipt,signature:receipt.signature+'='},{...receipt,epoch:1n},{...receipt,ticket:'y'},{...receipt,cost:[1n,1n]},{...receipt,outcome:'commit'},signed(0n,'x',[1n,2n],'cancel','b'.repeat(64)),signed(0n,'x',[1n,2n],'cancel',scope,'Provider2'),signed(0n,'x',[1n,2n],'cancel',scope,provider,'Key2'),signed(0n,'x',[1n,2n],'cancel',scope,provider,keyId,other.privateKey)])eq(db.settle(bad),'UNVERIFIED');
 for(let i=0;i<64;i++){const raw=Buffer.from(receipt.signature,'base64url');raw[i]^=1;eq(db.settle({...receipt,signature:raw.toString('base64url')}),'UNVERIFIED')}
 eq(db.settle(signed(0n,'x',[1n,1n])),'TICKET_MISMATCH');eq(db.snapshot().used,[1n,2n]);db.close();
 rejects(()=>openAuthenticatedLedger(path,caps,{...cfg,scope:'b'.repeat(64)}));rejects(()=>openAuthenticatedLedger(path,caps,{...cfg,publicKey:other.publicKey}));rejects(()=>openAuthenticatedLedger(path,caps,{...cfg,keyId:'Key2'}));rejects(()=>openLedger(path,caps));
 db=openAuthenticatedLedger(path,caps,cfg);eq(db.settle(receipt),'REFUNDED');eq(db.settle(receipt),'NOT_PENDING');eq(db.snapshot().used,[0n,0n]);eq(db.rotate(0n),'ROTATED');eq(db.reserve(1n,'x',[1n,2n]),'RESERVED');eq(db.settle(receipt),'STALE');eq(db.markUnknown(1n,'x'),'CONSUMED');eq(db.settle(signed(1n)),'NOT_PENDING');eq(db.snapshot().used,[1n,2n]);eq(db.reserve(1n,'y',[2n,2n]),'RESERVED');eq(db.settle(signed(1n,'y',[2n,2n],'commit')),'CONSUMED');eq(db.snapshot().used,[3n,4n]);db.close();
 const old=join(root,'unbound.db');openLedger(old,caps).close();rejects(()=>openAuthenticatedLedger(old,caps,cfg));
 console.log('QUOTA_AUTH_PASS checks='+count+' signature_mutations=64 scope=LOCAL_SQLITE_HOST_ONLY');
}finally{rmSync(root,{recursive:true,force:true})}
