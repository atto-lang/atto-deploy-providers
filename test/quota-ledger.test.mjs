import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {spawn} from 'node:child_process';
import {openLedger} from '../src/quota-ledger.mjs';
const dir=mkdtempSync(join(tmpdir(),'atto-quota-'));let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++};
try{
 const p=join(dir,'quota.db'),caps=[3n,4n];let a=openLedger(p,caps),b=openLedger(p,caps);
 eq(a.reserve(0n,'x',[1n,3n]),'RESERVED');eq(b.reserve(0n,'y',[1n,2n]),'CAP');eq(b.reserve(0n,'x',[1n,1n]),'DUPLICATE');eq(b.settle(0n,'x','cancel'),'UNPROVEN');eq(b.rotate(0n),'PENDING');eq(b.snapshot().used,[1n,3n]);
 a.close();b.close();a=openLedger(p,caps);b=openLedger(p,caps);eq(a.snapshot().used,[1n,3n]);eq(b.settle(0n,'x','unknown'),'CONSUMED');eq(a.settle(0n,'x','cancel',true),'NOT_PENDING');eq(a.snapshot().used,[1n,3n]);eq(a.rotate(0n),'ROTATED');eq(b.settle(0n,'x','commit'),'STALE');eq(b.reserve(1n,'x',[3n,4n]),'RESERVED');eq(a.settle(1n,'x','cancel',true),'REFUNDED');eq(b.settle(1n,'x','cancel',true),'NOT_PENDING');eq(a.snapshot().used,[0n,0n]);eq(b.reserve(1n,'x',[1n,1n]),'DUPLICATE');a.close();b.close();
 assert.throws(()=>openLedger(p,[4n,4n]));checks++;
 const max=(1n<<64n)-1n;const c=openLedger(join(dir,'max.db'),[max,max]);eq(c.reserve(0n,'max',[max,max]),'RESERVED');eq(c.reserve(0n,'overflow',[1n,1n]),'CAP');eq(c.snapshot().used,[max,max]);eq(c.settle(0n,'max','cancel',true),'REFUNDED');eq(c.snapshot().used,[0n,0n]);eq(c.reserve(0n,'invalid',[max+1n,1n]),'INVALID');c.close();
 const q=join(dir,'fault.db'),d=openLedger(q,[3n,4n]),raw=new DatabaseSync(q);
 eq(d.reserve(0n,'bad\n',[1n,1n]),'INVALID');
 raw.exec("CREATE TRIGGER injected_failure BEFORE UPDATE ON quota_meta BEGIN SELECT RAISE(ABORT,'injected'); END;");
 assert.throws(()=>d.reserve(0n,'rollback',[1n,2n]));checks++;eq(d.snapshot().used,[0n,0n]);
 raw.exec('DROP TRIGGER injected_failure');eq(d.reserve(0n,'rollback',[1n,2n]),'RESERVED');
 raw.exec("CREATE TRIGGER injected_failure BEFORE UPDATE ON quota_ticket BEGIN SELECT RAISE(ABORT,'injected'); END;");
 assert.throws(()=>d.settle(0n,'rollback','cancel',true));checks++;eq(d.snapshot().used,[1n,2n]);
 raw.exec('DROP TRIGGER injected_failure');eq(d.settle(0n,'rollback','cancel',true),'REFUNDED');raw.close();d.close();
 const race=join(dir,'race.db');openLedger(race,[3n,4n]).close();
 const module=new URL('../src/quota-ledger.mjs',import.meta.url).href;
 const child=id=>new Promise((resolve,reject)=>{const code=`import {openLedger} from ${JSON.stringify(module)}; const d=openLedger(${JSON.stringify(race)},[3n,4n]);console.log(d.reserve(0n,${JSON.stringify(id)},[2n,2n]));d.close();`;const p=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','pipe']});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('error',reject);p.on('exit',n=>n===0?resolve(out.trim()):reject(Error(err)));});
 eq((await Promise.all([child('a'),child('b')])).sort(),['CAP','RESERVED']);const e=openLedger(race,[3n,4n]);eq(e.snapshot().used,[2n,2n]);e.close();
 console.log('QUOTA_SQLITE_REFERENCE_PASS checks='+checks+' scope=LOCAL_SQLITE_HOST_ONLY');
}finally{rmSync(dir,{recursive:true,force:true})}
