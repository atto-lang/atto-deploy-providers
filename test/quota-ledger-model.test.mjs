import assert from 'node:assert/strict';
import {openLedger} from '../src/quota-ledger.mjs';
const cap=[3n,4n],profiles=[[[2n,1n],[1n,3n]],[[1n,3n],[1n,2n]],[[2n,1n],[2n,1n]]];
const initial={epoch:0,t:[0,0]},key=s=>JSON.stringify(s);
const events=[{op:'rotate'}];
for(let epoch=0;epoch<2;epoch++)for(let id=0;id<2;id++)for(const op of ['reserve','commit','unknown','cancel_proven','cancel_unproven'])events.push({op,epoch,id});
const used=(s,cost)=>cap.map((_,k)=>s.t.reduce((sum,v,i)=>sum+(v===1||v===2?cost[i][k]:0n),0n));
function oracle(s,e,cost){
 if(e.op==='rotate')return s.epoch===1?[s,'SKIP']:s.t.includes(1)?[s,'PENDING']:[{epoch:1,t:[0,0]},'ROTATED'];
 if(e.epoch!==s.epoch)return [s,'STALE'];
 const t=s.t[e.id];
 if(e.op==='reserve'){
  if(t!==0)return [s,'DUPLICATE'];
  if(used(s,cost).some((v,k)=>v+cost[e.id][k]>cap[k]))return [s,'CAP'];
 }else{if(t!==1)return [s,'NOT_PENDING'];if(e.op==='cancel_unproven')return [s,'UNPROVEN'];}
 const state={epoch:s.epoch,t:s.t.map((v,i)=>i===e.id?(e.op==='reserve'?1:e.op==='cancel_proven'?3:2):v)};
 return [state,e.op==='reserve'?'RESERVED':e.op==='cancel_proven'?'REFUNDED':'CONSUMED'];
}
function actual(db,s,e,cost){
 if(e.op==='rotate')return s.epoch===1?'SKIP':db.rotate(BigInt(s.epoch));
 const args=[BigInt(e.epoch),String(e.id)];
 return e.op==='reserve'?db.reserve(...args,cost[e.id]):db.settle(...args,e.op.startsWith('cancel')?'cancel':e.op,e.op==='cancel_proven');
}
let states=0,attempts=0,skipped=0;
for(const cost of profiles){const queue=[{s:initial,trace:[]}],seen=new Set([key(initial)]);
 for(const {s,trace} of queue){states++;
  for(const e of events){const [next,result]=oracle(s,e,cost);const db=openLedger(':memory:',cap);
   try{let replay=initial;for(const event of trace){const [n,r]=oracle(replay,event,cost);assert.equal(actual(db,replay,event,cost),r);replay=n;}
    assert.deepEqual(replay,s);assert.deepEqual(db.snapshot().used,used(s,cost));
    assert.equal(actual(db,s,e,cost),result);assert.deepEqual(db.snapshot(),{epoch:BigInt(next.epoch),used:used(next,cost),caps:cap});attempts++;if(result==='SKIP')skipped++;
   }finally{db.close()}
   if(!seen.has(key(next))){seen.add(key(next));queue.push({s:next,trace:[...trace,e]});}
  }
 }
}
assert.equal(states,80);assert.equal(attempts,1680);assert.equal(skipped,40);
console.log(`QUOTA_SQLITE_DIFFERENTIAL_PASS states=${states} attempts=${attempts} executed=${attempts-skipped} bound_skips=${skipped} scope=LOCAL_SQLITE_HOST_ONLY`);
