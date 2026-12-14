; External anchor, mathematical versions, abstract digest identities.
; One fenced writer, linearizable nonrollbackable authority, no provider effects here.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const ah Int)
(declare-const pending Bool)
(declare-const pv Int)
(declare-const ph Int)
(declare-const l Int)
(declare-const lh Int)
(declare-const proposed Int)
(declare-const action Int)
(assert (and (>= a 0) (>= l 0) (<= 0 action 3)))
(assert (=> pending (= pv (+ a 1))))
; 0 begin, 1 finalize, 2 authorize, 3 stutter (including unavailable authority).
(define-fun aligned () Bool (and (= l a) (= lh ah)))
(define-fun begin () Bool (and (= action 0) (not pending) aligned))
(define-fun finalize () Bool (and (= action 1) pending (= l pv) (= lh ph)))
(define-fun authorize () Bool (and (= action 2) (not pending) aligned))
(define-fun next-a () Int (ite finalize pv a))
(define-fun next-ah () Int (ite finalize ph ah))
(define-fun next-pending () Bool (or begin (and pending (not finalize))))
(define-fun next-pv () Int (ite begin (+ a 1) pv))
(define-fun next-ph () Int (ite begin proposed ph))
; 1. Inductive preservation and monotonic authority.
(push) (assert (not (and (>= next-a a) (=> next-pending (= next-pv (+ next-a 1)))))) (check-sat) (pop)
; 2. Older or future local version cannot authorize.
(push) (assert (distinct l a)) (assert authorize) (check-sat) (pop)
; 3. Same-version digest substitution cannot authorize.
(push) (assert (= l a)) (assert (distinct lh ah)) (assert authorize) (check-sat) (pop)
; 4. Pending transaction cannot authorize.
(push) (assert pending) (assert authorize) (check-sat) (pop)
; 5. Finalization requires exact target version and digest.
(push) (assert finalize) (assert (or (distinct l pv) (distinct lh ph))) (check-sat) (pop)
; 6. Only valid finalization changes authoritative committed state.
(push) (assert (not finalize)) (assert (or (distinct next-a a) (distinct next-ah ah))) (check-sat) (pop)
; 7. A second begin cannot replace an unresolved target.
(push) (assert pending) (assert (not finalize)) (assert (or (not next-pending) (distinct next-pv pv) (distinct next-ph ph))) (check-sat) (pop)
; Attainability, not defect proofs.
(push) (assert begin) (check-sat) (pop)
(push) (assert finalize) (check-sat) (pop)
(push) (assert authorize) (check-sat) (pop)
