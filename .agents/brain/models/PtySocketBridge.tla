------------------------ MODULE PtySocketBridge ------------------------
EXTENDS Naturals

VARIABLES
    bridgeState,
    socketState,
    bidirectional,
    resizeEnabled,
    messageListenerBound,
    inputListenerBound,
    resizeListenerBound,
    pendingBlobs,
    socketClosedByBridge,
    lastEffect

vars == <<
    bridgeState, socketState, bidirectional, resizeEnabled,
    messageListenerBound, inputListenerBound, resizeListenerBound,
    pendingBlobs, socketClosedByBridge, lastEffect
>>

Init ==
    \E bi \in BOOLEAN, re \in BOOLEAN, ss \in {"connecting", "open"} :
        /\ bridgeState = "attached"
        /\ socketState = ss
        /\ bidirectional = bi
        /\ resizeEnabled = (bi /\ re)
        /\ messageListenerBound = TRUE
        /\ inputListenerBound = bi
        /\ resizeListenerBound = (bi /\ re)
        /\ pendingBlobs = 0
        /\ socketClosedByBridge = FALSE
        /\ lastEffect = "none"

SocketOpen ==
    /\ socketState = "connecting"
    /\ socketState' = "open"
    /\ lastEffect' = "none"
    /\ UNCHANGED <<bridgeState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, pendingBlobs, socketClosedByBridge>>

SocketBeginClose ==
    /\ socketState = "open"
    /\ socketState' = "closing"
    /\ lastEffect' = "none"
    /\ UNCHANGED <<bridgeState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, pendingBlobs, socketClosedByBridge>>

SocketClose ==
    /\ socketState \in {"connecting", "open", "closing"}
    /\ socketState' = "closed"
    /\ lastEffect' = "none"
    /\ UNCHANGED <<bridgeState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, pendingBlobs, socketClosedByBridge>>

RecvOutputMessage ==
    /\ messageListenerBound
    /\ socketState = "open"
    /\ lastEffect' = "viewer_write"
    /\ UNCHANGED <<bridgeState, socketState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, pendingBlobs, socketClosedByBridge>>

RecvSizeMessage ==
    /\ messageListenerBound
    /\ socketState = "open"
    /\ lastEffect' = "viewer_set_size"
    /\ UNCHANGED <<bridgeState, socketState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, pendingBlobs, socketClosedByBridge>>

RecvIgnoredMessage ==
    /\ messageListenerBound
    /\ socketState = "open"
    /\ lastEffect' = "none"
    /\ UNCHANGED <<bridgeState, socketState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, pendingBlobs, socketClosedByBridge>>

RecvBlobStart ==
    /\ messageListenerBound
    /\ socketState = "open"
    /\ pendingBlobs < 2
    /\ pendingBlobs' = pendingBlobs + 1
    /\ lastEffect' = "none"
    /\ UNCHANGED <<bridgeState, socketState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, socketClosedByBridge>>

BlobResolve ==
    /\ pendingBlobs > 0
    /\ pendingBlobs' = pendingBlobs - 1
    /\ lastEffect' = IF bridgeState = "attached" THEN "viewer_write" ELSE "none"
    /\ UNCHANGED <<bridgeState, socketState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, socketClosedByBridge>>

ViewerInput ==
    /\ inputListenerBound
    /\ lastEffect' = IF (bridgeState = "attached" /\ socketState = "open") THEN "socket_send_input" ELSE "none"
    /\ UNCHANGED <<bridgeState, socketState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, pendingBlobs, socketClosedByBridge>>

ViewerResize ==
    /\ resizeListenerBound
    /\ lastEffect' = IF (bridgeState = "attached" /\ socketState = "open") THEN "socket_send_resize" ELSE "none"
    /\ UNCHANGED <<bridgeState, socketState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, pendingBlobs, socketClosedByBridge>>

Detach ==
    /\ bridgeState = "attached"
    /\ bridgeState' = "detached"
    /\ messageListenerBound' = FALSE
    /\ inputListenerBound' = FALSE
    /\ resizeListenerBound' = FALSE
    /\ lastEffect' = "none"
    /\ UNCHANGED <<socketState, bidirectional, resizeEnabled, pendingBlobs, socketClosedByBridge>>

DetachIdempotent ==
    /\ bridgeState = "detached"
    /\ lastEffect' = "none"
    /\ UNCHANGED <<bridgeState, socketState, bidirectional, resizeEnabled, messageListenerBound, inputListenerBound, resizeListenerBound, pendingBlobs, socketClosedByBridge>>

Next ==
    \/ SocketOpen
    \/ SocketBeginClose
    \/ SocketClose
    \/ RecvOutputMessage
    \/ RecvSizeMessage
    \/ RecvIgnoredMessage
    \/ RecvBlobStart
    \/ BlobResolve
    \/ ViewerInput
    \/ ViewerResize
    \/ Detach
    \/ DetachIdempotent

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ bridgeState \in {"attached", "detached"}
    /\ socketState \in {"connecting", "open", "closing", "closed"}
    /\ bidirectional \in BOOLEAN
    /\ resizeEnabled \in BOOLEAN
    /\ messageListenerBound \in BOOLEAN
    /\ inputListenerBound \in BOOLEAN
    /\ resizeListenerBound \in BOOLEAN
    /\ pendingBlobs \in 0..2
    /\ socketClosedByBridge \in BOOLEAN
    /\ lastEffect \in {"none", "viewer_write", "viewer_set_size", "socket_send_input", "socket_send_resize"}

BridgeNeverClosesSocket ==
    ~socketClosedByBridge

ListenersMatchState ==
    /\ (bridgeState = "detached") =>
        (~messageListenerBound /\ ~inputListenerBound /\ ~resizeListenerBound)
    /\ (bridgeState = "attached") =>
        (messageListenerBound /\ inputListenerBound = bidirectional /\ resizeListenerBound = (bidirectional /\ resizeEnabled))

NoEffectWhenDetached ==
    (bridgeState = "detached") => (lastEffect = "none")

SendRequiresOpenAndAttached ==
    (lastEffect \in {"socket_send_input", "socket_send_resize"}) =>
        (bridgeState = "attached" /\ socketState = "open" /\ bidirectional)

ReadOnlyNeverSends ==
    (~bidirectional) => (lastEffect \notin {"socket_send_input", "socket_send_resize"})

ResizeDisabledNeverSendsResize ==
    (~resizeEnabled) => (lastEffect /= "socket_send_resize")

=========================================================================