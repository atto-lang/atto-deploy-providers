; Abstract atomic admission of one selected ticket, with arbitrary other charges.
; Integers are mathematical; production machine arithmetic needs checked refinement.
; Status: 0 unused, 1 reserved, 2 consumed (including unknown), 3 refunded.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const capA Int)
(declare-const capB Int)
(declare-const otherA Int)
(declare-const otherB Int)
(declare-const usedA Int)
(declare-const usedB Int)
(declare-const status Int)
(declare-const event Int)
(declare-const epoch Int)
(declare-const ticketEpoch Int)
(declare-const pendingOther Int)
(declare-const provenNotExecuted Bool)
(assert (and (> a 0) (> b 0) (>= capA 0) (>= capB 0)
             (>= otherA 0) (>= otherB 0) (>= pendingOther 0)
             (>= epoch 0) (>= ticketEpoch 0) (<= 0 status 3) (<= 0 event 4)))
(define-fun charge ((s Int) (c Int)) Int (ite (or (= s 1) (= s 2)) c 0))
(define-fun inv ((s Int) (uA Int) (uB Int)) Bool
  (and (<= 0 s 3) (= uA (+ otherA (charge s a))) (= uB (+ otherB (charge s b)))
       (<= 0 uA capA) (<= 0 uB capB)))
(assert (inv status usedA usedB))
; 0 reserve, 1 commit, 2 unknown, 3 cancel, 4 rotate.
(define-fun reserve () Bool (and (= ticketEpoch epoch) (= status 0) (= event 0)
  (<= (+ usedA a) capA) (<= (+ usedB b) capB)))
(define-fun consume () Bool (and (= ticketEpoch epoch) (= status 1) (or (= event 1) (= event 2))))
(define-fun refund () Bool (and (= ticketEpoch epoch) (= status 1) (= event 3) provenNotExecuted))
(define-fun rotate () Bool (and (= event 4) (distinct status 1) (= pendingOther 0)))
(define-fun nextStatus () Int (ite reserve 1 (ite consume 2 (ite refund 3 status))))
(define-fun nextA () Int (+ usedA (ite reserve a (ite refund (- a) 0))))
(define-fun nextB () Int (+ usedB (ite reserve b (ite refund (- b) 0))))
; Rotation resets the ledger only after all outstanding reservations are settled.
(define-fun finalEpoch () Int (ite rotate (+ epoch 1) epoch))
(define-fun finalA () Int (ite rotate 0 nextA))
(define-fun finalB () Int (ite rotate 0 nextB))
; 1. Inductive preservation for any selected ticket and aggregate other charges.
(push) (assert (not (inv nextStatus nextA nextB))) (check-sat) (pop)
; 2. Final charges cannot violate either cap, even on rotation.
(push) (assert (not (and (<= 0 finalA capA) (<= 0 finalB capB)))) (check-sat) (pop)
; 3. Foreign epochs cannot change a ticket or its charge.
(push) (assert (distinct ticketEpoch epoch)) (assert (distinct event 4))
(assert (or (distinct nextStatus status) (distinct nextA usedA) (distinct nextB usedB))) (check-sat) (pop)
; 4. Unknown completion consumes the reservation and retains all charges.
(push) (assert (= ticketEpoch epoch)) (assert (= status 1)) (assert (= event 2))
(assert (or (distinct nextStatus 2) (distinct nextA usedA) (distinct nextB usedB))) (check-sat) (pop)
; 5. Terminal ticket cannot be refunded or consumed again.
(push) (assert (or (= status 2) (= status 3))) (assert (distinct event 4))
(assert (or (distinct nextStatus status) (distinct nextA usedA) (distinct nextB usedB))) (check-sat) (pop)
; 6. Rotation cannot abandon pending work or advance without the guard.
(push) (assert (or (= status 1) (> pendingOther 0)))
(assert (distinct finalEpoch epoch)) (check-sat) (pop)
; 7. No refund without independently proven nonexecution.
(push) (assert (not provenNotExecuted)) (assert refund) (check-sat) (pop)
; 8. A valid reserve is attainable; 9. refund and 10. rotation are attainable.
(push) (assert reserve) (check-sat) (pop)
(push) (assert refund) (check-sat) (pop)
(push) (assert rotate) (check-sat) (pop)
