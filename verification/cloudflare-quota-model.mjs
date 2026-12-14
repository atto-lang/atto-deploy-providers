// Proposed finite model for a free-tier deployment admission ledger.
// Limits are illustrative, not vendor quotas. No provider apply or billing guarantee.
// Unknown operation outcomes are conservatively charged. Only authenticated proof of nonexecution permits refund.
// Run: node verification/cloudflare-quota-model.mjs
const result = (function checkCloudflareBudgetModel() {
  // Abstract provider admission, not Cloudflare's billing or a production implementation.
  // Two independent quota dimensions, two request IDs per epoch, two epochs.
  // State per ticket: 0 unused, 1 reserved, 2 consumed (incl. ambiguous), 3 refunded.
  const limit=[3,4], cost=[[2,1],[1,3]];
  const initial={epoch:0,t:[0,0],used:[0,0]};
  const events=[{kind:"rotate"}];
  for(let epoch=0;epoch<2;epoch++)for(let id=0;id<2;id++)
    for(const kind of ["reserve","commit","unknown","cancel_proven","cancel_unproven"])
      events.push({kind,epoch,id});
  const key=s=>JSON.stringify(s);
  function step(s,e,mutant="") {
    if(e.kind==="rotate") {
      if(s.epoch===1 || (mutant!=="rotate_pending"&&s.t.includes(1)))return s;
      return {epoch:1,t:[0,0],used:[0,0]};
    }
    if(mutant!=="stale_epoch"&&s.epoch!==e.epoch)return s;
    const i=e.id, t=s.t[i], c=cost[i], n={epoch:s.epoch,t:s.t.slice(),used:s.used.slice()};
    if(e.kind==="reserve") {
      if(t!==0 || n.used.some((v,k)=>v+c[k]>limit[k]&&!(mutant==="omit_second_limit"&&k===1)))return s;
      n.t[i]=1;n.used=n.used.map((v,k)=>v+c[k]);
    } else {
      if(e.kind==="cancel_unproven"&&mutant!=="unproven_refund")return s;
      if(t!==1 && !(mutant==="double_refund"&&e.kind==="cancel_proven"&&t===3))return s;
      if(e.kind==="cancel_proven" || (mutant==="unproven_refund"&&e.kind==="cancel_unproven") || (mutant==="refund_unknown"&&e.kind==="unknown")){
        n.t[i]=3;n.used=n.used.map((v,k)=>v-c[k]);
      } else n.t[i]=2;
    }
    return n;
  }
  // Independent declarative oracle derives accepted state from ticket transitions,
  // recomputes charges from the whole ledger rather than incrementing counters.
  function oracle(s,e) {
    if(e.kind==="rotate")return s.epoch===0&&!s.t.includes(1)?{epoch:1,t:[0,0],used:[0,0]}:s;
    if(e.epoch!==s.epoch||e.kind==="cancel_unproven")return s;
    const transitions={reserve:[0,1],commit:[1,2],unknown:[1,2],cancel_proven:[1,3]};
    const [from,to]=transitions[e.kind];
    if(s.t[e.id]!==from)return s;
    const t=s.t.map((v,i)=>i===e.id?to:v);
    const used=limit.map((_,k)=>t.reduce((sum,v,i)=>sum+((v===1||v===2)?cost[i][k]:0),0));
    if(used.some((v,k)=>v>limit[k]))return s;
    return {epoch:s.epoch,t,used};
  }
  // Add deliberately incompatible reservation profiles to ensure the second cap is independently exercised.
  const scenarios=[[[2,1],[1,3]],[[1,3],[1,2]],[[2,1],[2,1]]];
  function explore(mutant) {
    let states=0, attempts=0;
    for(const profile of scenarios) {
      cost[0]=profile[0];cost[1]=profile[1];
      const seen=new Set([key(initial)]),queue=[initial];
      for(let j=0;j<queue.length;j++) {
        const s=queue[j];states++;
        for(const e of events) {
          attempts++;
          const actual=step(s,e,mutant), expected=oracle(s,e);
          if(key(actual)!==key(expected))return {detected:true,states,attempts,witness:{s,e,actual,expected}};
          if(actual.used.some((v,k)=>v<0||v>limit[k]))throw Error("budget invariant");
          const k=key(actual);if(!seen.has(k)){seen.add(k);queue.push(actual);}
        }
      }
    }
    return {detected:false,states,attempts};
  }
  const baseline=explore("");
  if(baseline.detected||baseline.states!==80||baseline.attempts!==1680)throw Error("baseline disagrees with oracle or census");
  const mutants=["rotate_pending","stale_epoch","omit_second_limit","double_refund","refund_unknown","unproven_refund"].map(m=>({name:m,...explore(m)}));
  if(mutants.some(m=>!m.detected))throw Error("undetected mutant");
  return {scope:"HOST_ONLY_ABSTRACT",baseline,mutants};
})();
console.log(JSON.stringify(result));
