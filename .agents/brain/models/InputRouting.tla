-------------------------- MODULE InputRouting --------------------------
EXTENDS Naturals

VARIABLES
    focusState,
    bracketedPaste,
    appCursorKeys,
    hasSelection,
    lastEvent,
    lastPrevented,
    lastEmitted,
    lastPasteBracketed,
    lastAppCursorEncoded

vars == <<
    focusState, bracketedPaste, appCursorKeys, hasSelection,
    lastEvent, lastPrevented, lastEmitted,
    lastPasteBracketed, lastAppCursorEncoded
>>

Init ==
    /\ focusState = "unfocused"
    /\ bracketedPaste = FALSE
    /\ appCursorKeys = FALSE
    /\ hasSelection = FALSE
    /\ lastEvent = "none"
    /\ lastPrevented = FALSE
    /\ lastEmitted = FALSE
    /\ lastPasteBracketed = FALSE
    /\ lastAppCursorEncoded = FALSE

Focus ==
    /\ focusState = "unfocused"
    /\ focusState' = "focused"
    /\ lastEvent' = "focus"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, lastPasteBracketed, lastAppCursorEncoded>>

Blur ==
    /\ focusState /= "unfocused"
    /\ focusState' = "unfocused"
    /\ lastEvent' = "blur"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, lastPasteBracketed, lastAppCursorEncoded>>

StartComposition ==
    /\ focusState = "focused"
    /\ focusState' = "composing"
    /\ lastEvent' = "comp_start"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, lastPasteBracketed, lastAppCursorEncoded>>

EndComposition ==
    /\ focusState = "composing"
    /\ focusState' = "focused"
    /\ lastEvent' = "comp_end"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = TRUE
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, lastPasteBracketed, lastAppCursorEncoded>>

KeydownUnfocused ==
    /\ focusState = "unfocused"
    /\ lastEvent' = "keydown_unfocused"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, lastPasteBracketed, lastAppCursorEncoded>>

KeydownComposing ==
    /\ focusState = "composing"
    /\ lastEvent' = "keydown_composing"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, lastPasteBracketed, lastAppCursorEncoded>>

KeydownHostClaimed ==
    /\ focusState = "focused"
    /\ lastEvent' = "keydown_host"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, lastPasteBracketed, lastAppCursorEncoded>>

KeydownTerminal ==
    /\ focusState = "focused"
    /\ lastEvent' = "keydown_terminal"
    /\ lastPrevented' = TRUE
    /\ lastEmitted' = TRUE
    /\ lastAppCursorEncoded' = appCursorKeys
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, lastPasteBracketed>>

SendKey ==
    /\ lastEvent' = "send_key"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = TRUE
    /\ lastAppCursorEncoded' = appCursorKeys
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, lastPasteBracketed>>

Paste ==
    /\ focusState = "focused"
    /\ lastEvent' = "paste"
    /\ lastPrevented' = TRUE
    /\ lastEmitted' = TRUE
    /\ lastPasteBracketed' = bracketedPaste
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, lastAppCursorEncoded>>

ToggleModes ==
    \E bp \in BOOLEAN, ack \in BOOLEAN, sel \in BOOLEAN :
        /\ bracketedPaste' = bp
        /\ appCursorKeys' = ack
        /\ hasSelection' = sel
        /\ lastEvent' = "mode_change"
        /\ lastPrevented' = FALSE
        /\ lastEmitted' = FALSE
        /\ UNCHANGED <<focusState, lastPasteBracketed, lastAppCursorEncoded>>

Next ==
    \/ Focus
    \/ Blur
    \/ StartComposition
    \/ EndComposition
    \/ KeydownUnfocused
    \/ KeydownComposing
    \/ KeydownHostClaimed
    \/ KeydownTerminal
    \/ SendKey
    \/ Paste
    \/ ToggleModes

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ focusState \in {"unfocused", "focused", "composing"}
    /\ bracketedPaste \in BOOLEAN
    /\ appCursorKeys \in BOOLEAN
    /\ hasSelection \in BOOLEAN
    /\ lastPrevented \in BOOLEAN
    /\ lastEmitted \in BOOLEAN
    /\ lastPasteBracketed \in BOOLEAN
    /\ lastAppCursorEncoded \in BOOLEAN

UnfocusedNeverCaptures ==
    (lastEvent = "keydown_unfocused") => (~lastPrevented /\ ~lastEmitted)

HostInterceptorWins ==
    (lastEvent = "keydown_host") => (~lastPrevented /\ ~lastEmitted)

ComposingBlocksKeydown ==
    (lastEvent = "keydown_composing") => (~lastPrevented /\ ~lastEmitted)

SendKeyMatchesMode ==
    (lastEvent = "send_key") => (lastEmitted /\ lastAppCursorEncoded = appCursorKeys)

PasteMatchesBracketedMode ==
    (lastEvent = "paste") => (lastEmitted /\ lastPasteBracketed = bracketedPaste)

=========================================================================
