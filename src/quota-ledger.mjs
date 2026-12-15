import {DatabaseSync} from 'node:sqlite';
const MAX=(1n<<64n)-1n;
const valid=x=>typeof x==='bigint'&&x>=0n&&x<=MAX;
const ident=x=>typeof x==='string'&&x.length>=1&&x.length<=128&&! /[^A-Za-z0-9_.-]/.test(x);
const num=x=>{if(typeof x!=='string'||! /^(0|[1-9][0-9]{0,19})$(?![\s\S])/.test(x)||!valid(BigInt(x)))throw Error('corrupt ledger integer');return BigInt(x)};
// Local reference only. One trusted scope per DB; callers authenticate outcomes.
export function openLedger(path,caps,binding="LOCAL_REFERENCE_UNSCOPED"){
 if(typeof binding!=="string"||! /^(?:LOCAL_REFERENCE_UNSCOPED|[0-9a-f]{64})$(?![\s\S])/.test(binding))throw Error("invalid binding");
 if(!Array.isArray(caps)||caps.length!==2||!caps.every(valid))throw Error('invalid caps');
 const db=new DatabaseSync(path); let closed=false;
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
 const run=(sql,...args)=>db.prepare(sql).run(...args);
 const get=(sql,...args)=>db.prepare(sql).get(...args);
 try{db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS quota_meta(singleton INTEGER PRIMARY KEY CHECK(singleton=1), epoch TEXT NOT NULL, a TEXT NOT NULL,b TEXT NOT NULL,cap_a TEXT NOT NULL,cap_b TEXT NOT NULL,binding TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS quota_ticket(epoch TEXT NOT NULL,id TEXT NOT NULL,a TEXT NOT NULL,b TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('reserved','consumed','refunded')),PRIMARY KEY(epoch,id)) STRICT;`);
 tx(()=>{run('INSERT OR IGNORE INTO quota_meta VALUES(1,?,?,?,?,?,?)','0','0','0',...caps.map(String),binding);const m=read();if(m.caps.some((v,i)=>v!==caps[i]))throw Error('cap mismatch')});
 }catch(e){db.close();throw e}
 function read(){const m=get('SELECT * FROM quota_meta WHERE singleton=1');if(m.binding!==binding)throw Error('ledger binding mismatch');const s={epoch:num(m.epoch),used:[num(m.a),num(m.b)],caps:[num(m.cap_a),num(m.cap_b)]};if(s.used.some((v,i)=>v>s.caps[i]))throw Error('corrupt quota bounds');return s}
 function write(epoch,used){run('UPDATE quota_meta SET epoch=?,a=?,b=? WHERE singleton=1',String(epoch),...used.map(String))}
 function ticket(epoch,id){return get('SELECT * FROM quota_ticket WHERE epoch=? AND id=?',String(epoch),id)}
 function reserve(epoch,id,cost){if(!valid(epoch)||!ident(id)||!Array.isArray(cost)||cost.length!==2||!cost.every(x=>valid(x)&&x>0n))return 'INVALID';return tx(()=>{const s=read();if(epoch!==s.epoch)return 'STALE';if(ticket(epoch,id))return 'DUPLICATE';if(cost.some((v,i)=>v>s.caps[i]-s.used[i]))return 'CAP';run('INSERT INTO quota_ticket VALUES(?,?,?,?,?)',String(epoch),id,...cost.map(String),'reserved');write(epoch,s.used.map((v,i)=>v+cost[i]));return 'RESERVED'})}
 function settle(epoch,id,outcome,proven=false,expectedCost=null){if(!valid(epoch)||!ident(id)||!['commit','unknown','cancel'].includes(outcome)||typeof proven!=='boolean'||(expectedCost!==null&&(!Array.isArray(expectedCost)||expectedCost.length!==2||!expectedCost.every(x=>valid(x)&&x>0n))))return 'INVALID';return tx(()=>{const s=read();if(epoch!==s.epoch)return 'STALE';const t=ticket(epoch,id);if(!t||t.status!=='reserved')return 'NOT_PENDING';if(expectedCost!==null&&[num(t.a),num(t.b)].some((v,i)=>v!==expectedCost[i]))return 'TICKET_MISMATCH';if(outcome==='cancel'&&!proven)return 'UNPROVEN';if(outcome==='cancel'){const cost=[num(t.a),num(t.b)];if(cost.some((v,i)=>v>s.used[i]))throw Error('corrupt charge');write(epoch,s.used.map((v,i)=>v-cost[i]));}const status=outcome==='cancel'?'refunded':'consumed';run('UPDATE quota_ticket SET status=? WHERE epoch=? AND id=?',status,String(epoch),id);return status.toUpperCase()})}
 function rotate(epoch){if(!valid(epoch))return 'INVALID';return tx(()=>{const s=read();if(epoch!==s.epoch)return 'STALE';if(epoch===MAX)return 'EXHAUSTED';if(get("SELECT 1 FROM quota_ticket WHERE epoch=? AND status='reserved' LIMIT 1",String(epoch)))return 'PENDING';write(epoch+1n,[0n,0n]);return 'ROTATED'})}
 return {snapshot:()=>tx(read),reserve,settle,rotate,close(){if(!closed){closed=true;db.close()}}};
}
