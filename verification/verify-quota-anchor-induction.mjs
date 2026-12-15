import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const source=readFileSync(new URL('quota-anchor-induction.smt2',import.meta.url),'utf8');
function solve(input){
 const r=spawnSync('z3',['-in','-smt2'],{input,encoding:'utf8',timeout:30000,maxBuffer:65536});
 assert.equal(r.error,undefined);assert.equal(r.signal,null);assert.equal(r.status,0);assert.equal(r.stderr,'');
 assert.match(r.stdout,/^(?:(?:un)?sat\n){10}$/);
 return r.stdout.trimEnd().split('\n');
}
assert.deepEqual(solve(source),[...Array(7).fill('unsat'),...Array(3).fill('sat')]);
const mutants=[
 ['version_only','(define-fun aligned () Bool (and (= l a) (= lh ah)))','(define-fun aligned () Bool (= l a))',2],
 ['pending_authorization','(define-fun authorize () Bool (and (= action 2) (not pending) aligned))','(define-fun authorize () Bool (and (= action 2) aligned))',3],
 ['trust_local','(define-fun authorize () Bool (and (= action 2) (not pending) aligned))','(define-fun authorize () Bool (and (= action 2) (not pending)))',1],
 ['wrong_digest','(define-fun finalize () Bool (and (= action 1) pending (= l pv) (= lh ph)))','(define-fun finalize () Bool (and (= action 1) pending (= l pv)))',4],
 ['anchor_rollback','(define-fun next-a () Int (ite finalize pv a))','(define-fun next-a () Int (ite finalize 0 a))',0],
 ['replace_pending','(define-fun begin () Bool (and (= action 0) (not pending) aligned))','(define-fun begin () Bool (and (= action 0) aligned))',6],
];
for(const [name,old,replacement,index] of mutants){
 assert.equal(source.split(old).length,2,name);
 assert.equal(solve(source.replace(old,replacement))[index],'sat',name);
 console.log('ANCHOR_MUTANT_DETECTED',name);
}
console.log('QUOTA_ANCHOR_INDUCTION_PASS unsat=7 sat=3 mutants=6/6 scope=ABSTRACT_EXTERNAL_ANCHOR_ONLY');
