------------------------ MODULE WasmMemoryBridge ------------------------
EXTENDS Naturals

CONSTANTS Instances

VARIABLES lifecycle, liveBox, outBufState, opCount

vars == <<lifecycle, liveBox, outBufState, opCount>>

Init ==
    /\ lifecycle = [i \in Instances |-> "Alive"]
    /\ liveBox = [i \in Instances |-> 1]
    /\ outBufState = [i \in Instances |-> "Empty"]
    /\ opCount = [i \in Instances |-> 0]

WriteOrResize(i) ==
    /\ lifecycle[i] = "Alive"
    /\ outBufState[i] = "Empty"
    /\ opCount' = [opCount EXCEPT ![i] = IF @ < 3 THEN @ + 1 ELSE 3]
    /\ UNCHANGED <<lifecycle, liveBox, outBufState>>

ProduceOutput(i) ==
    /\ lifecycle[i] = "Alive"
    /\ outBufState[i] = "Empty"
    /\ outBufState' = [outBufState EXCEPT ![i] = "PendingRead"]
    /\ UNCHANGED <<lifecycle, liveBox, opCount>>

ReleaseOutput(i) ==
    /\ lifecycle[i] = "Alive"
    /\ outBufState[i] = "PendingRead"
    /\ outBufState' = [outBufState EXCEPT ![i] = "Empty"]
    /\ UNCHANGED <<lifecycle, liveBox, opCount>>

Dispose(i) ==
    /\ lifecycle[i] = "Alive"
    /\ lifecycle' = [lifecycle EXCEPT ![i] = "Disposed"]
    /\ liveBox' = [liveBox EXCEPT ![i] = 0]
    /\ outBufState' = [outBufState EXCEPT ![i] = "Empty"]
    /\ UNCHANGED opCount

CallAfterDispose(i) ==
    /\ lifecycle[i] = "Disposed"
    /\ UNCHANGED vars

Next ==
    \E i \in Instances :
        \/ WriteOrResize(i)
        \/ ProduceOutput(i)
        \/ ReleaseOutput(i)
        \/ Dispose(i)
        \/ CallAfterDispose(i)

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ \A i \in Instances : lifecycle[i] \in {"Alive", "Disposed"}
    /\ \A i \in Instances : liveBox[i] \in {0, 1}
    /\ \A i \in Instances : outBufState[i] \in {"Empty", "PendingRead"}
    /\ \A i \in Instances : opCount[i] \in 0..3

LiveBoxCountMatchesLifecycle ==
    \A i \in Instances :
        (lifecycle[i] = "Alive" => liveBox[i] = 1) /\
        (lifecycle[i] = "Disposed" => liveBox[i] = 0)

NoLeakedOutputAfterDispose ==
    \A i \in Instances :
        (lifecycle[i] = "Disposed") => (outBufState[i] = "Empty")

=========================================================================
