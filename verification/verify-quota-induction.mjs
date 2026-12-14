import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const model = readFileSync(new URL('quota-induction.smt2', import.meta.url), 'utf8');
const expected = [...Array(7).fill('unsat'), ...Array(3).fill('sat')];
function solve(input) {
  const r = spawnSync('z3', ['-in', '-smt2'], {input, encoding:'utf8', timeout:30000, maxBuffer:65536});
  assert.equal(r.error, undefined);
  assert.equal(r.signal, null);
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /^(?:(?:un)?sat\n){10}$/);
  return r.stdout.trimEnd().split('\n');
}
assert.deepEqual(solve(model), expected);
const mutants = [
  ['drop-cap-b','(<= (+ usedB b) capB)','true',0],
  ['accept-foreign-reserve','(and (= ticketEpoch epoch) (= status 0)','(and true (= status 0)',2],
  ['ignore-unknown','(or (= event 1) (= event 2))','(= event 1)',3],
  ['refund-terminal','(= status 1) (= event 3)','(or (= status 1) (= status 2)) (= event 3)',4],
  ['rotate-pending','(distinct status 1) (= pendingOther 0)','true true',5],
  ['unproven-refund','(= event 3) provenNotExecuted','(= event 3) true',6],
];
for (const [name, old, replacement, obligation] of mutants) {
  assert.equal(model.split(old).length, 2, name);
  assert.equal(expected[obligation], 'unsat', name);
  assert.equal(solve(model.replace(old,replacement))[obligation], 'sat', name);
  console.log('QUOTA_MUTANT_DETECTED', name);
}
console.log('QUOTA_INDUCTION_PASS unsat=7 sat=3 mutants=6/6 guest=NOT_EXECUTED');
