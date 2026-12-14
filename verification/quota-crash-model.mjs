// Finite crash/ack protocol, not a proof of SQLite or physical provider durability.
const result = (function verifyCrashProtocol(){
 // Abstract serialized durable transaction, one ticket per epoch, two epochs.
 // Authentication and atomic commits are assumptions, not cryptographic/storage proofs.
 const init={epoch:0,ticket:0,used:0,phase:"idle",op:""};
 const events=["begin_reserve","begin_refund","begin_bad_refund","begin_unknown","begin_rotate","write","commit","ack","crash","restart"];
 const key=s=>JSON.stringify(s);
 const state=(s,patch)=>({...s,...patch});
 const updates={reserve:{ticket:1,used:2},refund:{ticket:3,used:0},unknown:{ticket:2,used:2},rotate:{epoch:1,ticket:0,used:0}};
 function impl(s,e,m=""){
  if(e==="crash")return state(s,{phase:"offline",op:"",...(m==="lose_committed"&&s.phase==="committed"?{ticket:0,used:0}:{})});
  if(e==="restart")return s.phase==="offline"?state(s,{phase:"idle",op:""}):s;
  if(s.phase==="offline")return s;
  if(s.phase==="idle"&&e.startsWith("begin_")){
   let op=e.slice(6);
   if(op==="bad_refund"){if(m!=="unauth_refund")return s;op="refund"}
   if(op==="reserve"&&s.ticket!==0)return s;
   if(op==="refund"&&s.ticket!==1&&!(m==="repeat_refund"&&s.ticket===3))return s;
   if(op==="unknown"&&s.ticket!==1)return s;
   if(op==="rotate"&&(s.epoch!==0||(s.ticket===1&&m!=="rotate_pending")))return s;
   return state(s,{phase:"staged",op});
  }
  if(e==="write"&&s.phase==="staged")return state(s,{phase:"written",...(m==="partial_write"?updates[s.op]:{})});
  if(e==="commit"&&s.phase==="written")return state(s,{phase:"committed",...updates[s.op]});
  if(e==="ack"&&(s.phase==="committed"||(m==="early_ack"&&s.phase==="written")))return state(s,{phase:"idle",op:""});
  return s;
 }
 function oracle(s,e){
  if(e==="crash")return state(s,{phase:"offline",op:""});
  if(s.phase==="offline")return e==="restart"?state(s,{phase:"idle"}):s;
  if(s.phase==="idle"){
   const eligible={begin_reserve:s.ticket===0,begin_refund:s.ticket===1,begin_unknown:s.ticket===1,begin_rotate:s.epoch===0&&s.ticket!==1};
   return eligible[e]?state(s,{phase:"staged",op:e.slice(6)}):s;
  }
  if(s.phase==="staged"&&e==="write")return state(s,{phase:"written"});
  if(s.phase==="written"&&e==="commit"){
   const ticket={reserve:1,refund:3,unknown:2,rotate:0}[s.op];
   return state(s,{epoch:s.epoch+Number(s.op==="rotate"),ticket,used:ticket===1||ticket===2?2:0,phase:"committed"});
  }
  if(s.phase==="committed"&&e==="ack")return state(s,{phase:"idle",op:""});
  return s;
 }
 function explore(m){
  const q=[{s:init,trace:[]}],seen=new Set([key(init)]);let transitions=0;const witnesses=new Set();
  for(const {s,trace} of q){
   if(s.used!==(s.ticket===1||s.ticket===2?2:0))throw Error("bad durable charge");
   for(const e of events){
    const n=impl(s,e,m),want=oracle(s,e);transitions++;
    if(key(n)!==key(want))return {detected:true,trace:[...trace,e],actual:n,expected:want};
    if(e==="crash"&&(s.phase==="written"||s.phase==="committed"))witnesses.add(s.op+":"+s.phase);
    const k=key(n);if(!seen.has(k)){if(seen.size>=200)throw Error("state budget");seen.add(k);q.push({s:n,trace:[...trace,e]})}
   }
  }
  return {detected:false,states:q.length,transitions,witnesses:[...witnesses].sort()};
 }
 const base=explore("");if(base.detected||base.witnesses.length!==8)throw Error("baseline/witness failure "+JSON.stringify(base));
 const mutants=["partial_write","lose_committed","unauth_refund","repeat_refund","rotate_pending","early_ack"].map(name=>({name,...explore(name)}));
 if(mutants.some(m=>!m.detected))throw Error("surviving mutant");
 return {scope:"ABSTRACT_CRASH_PROTOCOL_ONLY",base,mutants};
})();
console.log(JSON.stringify(result));
