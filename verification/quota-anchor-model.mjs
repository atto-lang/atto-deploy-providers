// Snapshot restoration model; no real external anchor or cryptographic refinement.
const result = (function verifyQuotaAnchor(){
  // One fenced writer; external authority is linearizable and nonrollbackable.
  // Digest equality is abstracted as exact state identity. No effect before anchor commit.
  // Pending authority survives local crash/restore. Authorization is a point decision only.
  const init={a:0,p:-1,l:0,online:true};
  const events=["begin","write","finalize","authorize","crash","restart","restore0","restore1","restore2","substitute"];
  const key=s=>JSON.stringify(s);
  function step(s,e,m=""){
    const n={...s};
    if(e.startsWith("restore")){
      n.l=Number(e.slice(-1));
      if(m==="rollback_anchor"&&e==="restore0"){n.a=0;n.p=-1}
      return [n,false];
    }
    if(e==="substitute"){n.l=3;return [n,false]} // same version as 1, different digest
    if(e==="crash"){n.online=false;return [n,false]}
    if(e==="restart"){n.online=true;return [n,false]}
    if(!s.online)return [s,false];
    const match=(l,a)=>l===a||(m==="version_only"&&l===3&&a===1);
    if(e==="authorize")return [s,(s.p===-1||m==="authorize_pending")&&(match(s.l,s.a)||m==="trust_local")];
    if(e==="begin"&&s.p===-1&&match(s.l,s.a)&&s.a<2){n.p=s.a+1;return [n,false]}
    if(e==="write"&&s.p!==-1){n.l=s.p;return [n,false]}
    if(e==="finalize"&&s.p!==-1&&(match(s.l,s.p)||m==="finalize_wrong")){n.a=s.p;n.p=-1;return [n,false]}
    return [s,false];
  }
  function oracle(s,e){
    if(e.startsWith("restore"))return [{...s,l:Number(e.slice(-1))},false];
    if(e==="substitute")return [{...s,l:3},false];
    if(e==="crash"||e==="restart")return [{...s,online:e==="restart"},false];
    if(!s.online)return [s,false];
    const aligned=s.l===s.a, pending=s.p>=0;
    switch(e){
      case "authorize":return [s,aligned&&!pending];
      case "begin":return [aligned&&!pending&&s.a<2?{...s,p:s.a+1}:s,false];
      case "write":return [pending?{...s,l:s.p}:s,false];
      case "finalize":return [pending&&s.l===s.p?{...s,a:s.p,p:-1}:s,false];
      default:return [s,false];
    }
  }
  const mutants=["version_only","authorize_pending","trust_local","finalize_wrong","rollback_anchor"];
  function explore(m){
    const q=[{s:init,trace:[]}],seen=new Set([key(init)]);let attempts=0,allow=0,deny=0;const witnesses=new Set();
    for(const {s,trace} of q){
      if(s.a<0||s.a>2||s.p!==-1&&s.p!==s.a+1)throw Error("anchor invariant");
      for(const e of events){
        const actual=step(s,e,m),expected=oracle(s,e);attempts++;
        if(key(actual)!==key(expected))return {detected:true,trace:[...trace,e],actual,expected};
        const [n,ok]=actual;
        if(n.a<s.a)throw Error("anchor rollback");
        if(e==="authorize"&&s.online){if(ok){allow++;witnesses.add("authorized:"+s.a)}else{deny++;if(s.p!==-1)witnesses.add("pending");if(s.l<s.a)witnesses.add("rollback");if(s.l===3&&s.a===1)witnesses.add("same_version_substitution");if(s.l>s.a&&s.l!==3)witnesses.add("ahead")}}
        if(e==="finalize"&&s.p!==-1&&n.p===-1)witnesses.add("finalized");
        const k=key(n);if(!seen.has(k)){if(seen.size>=100)throw Error("state bound");seen.add(k);q.push({s:n,trace:[...trace,e]})}
      }
    }
    return {detected:false,states:q.length,attempts,allow,deny,witnesses:[...witnesses].sort()};
  }
  const baseline=explore("");
  if(baseline.detected||baseline.states!==40||baseline.attempts!==400||baseline.allow!==3||baseline.deny!==17||!["authorized:0","authorized:1","authorized:2","pending","rollback","same_version_substitution","ahead","finalized"].every(x=>baseline.witnesses.includes(x)))throw Error("coverage failure");
  const defects=mutants.map(name=>({name,...explore(name)}));
  if(defects.some(m=>!m.detected))throw Error("surviving mutant");
  return {scope:"ABSTRACT_EXTERNAL_ANCHOR_ONLY",baseline,defects};
})();
console.log(JSON.stringify(result));
