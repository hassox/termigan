-------------------------- MODULE InputRouting --------------------------
EXTENDS Naturals

VARIABLES
    focusState,
    bracketedPaste,
    appCursorKeys,
    hasSelection,
    mouseMode,
    mouseButtonDown,
    lastMotionKey,
    lastEvent,
    lastPrevented,
    lastEmitted,
    lastPasteBracketed,
    lastPasteSanitized,
    lastPastePayloadUnsafe,
    lastAppCursorEncoded

vars == <<
    focusState, bracketedPaste, appCursorKeys, hasSelection,
    mouseMode, mouseButtonDown, lastMotionKey,
    lastEvent, lastPrevented, lastEmitted,
    lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded
>>

Init ==
    /\ focusState = "unfocused"
    /\ bracketedPaste = FALSE
    /\ appCursorKeys = FALSE
    /\ hasSelection = FALSE
    /\ mouseMode = "off"
    /\ mouseButtonDown = FALSE
    /\ lastMotionKey = 0
    /\ lastEvent = "none"
    /\ lastPrevented = FALSE
    /\ lastEmitted = FALSE
    /\ lastPasteBracketed = FALSE
    /\ lastPasteSanitized = FALSE
    /\ lastPastePayloadUnsafe = FALSE
    /\ lastAppCursorEncoded = FALSE

Focus ==
    /\ focusState = "unfocused"
    /\ focusState' = "focused"
    /\ lastEvent' = "focus"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

Blur ==
    /\ focusState /= "unfocused"
    /\ focusState' = "unfocused"
    /\ lastEvent' = "blur"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

StartComposition ==
    /\ focusState = "focused"
    /\ focusState' = "composing"
    /\ lastEvent' = "comp_start"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

EndComposition ==
    /\ focusState = "composing"
    /\ focusState' = "focused"
    /\ lastEvent' = "comp_end"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = TRUE
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

KeydownUnfocused ==
    /\ focusState = "unfocused"
    /\ lastEvent' = "keydown_unfocused"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

KeydownComposing ==
    /\ focusState = "composing"
    /\ lastEvent' = "keydown_composing"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

KeydownHostClaimed ==
    /\ focusState = "focused"
    /\ lastEvent' = "keydown_host"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

KeydownTerminal ==
    /\ focusState = "focused"
    /\ lastEvent' = "keydown_terminal"
    /\ lastPrevented' = TRUE
    /\ lastEmitted' = TRUE
    /\ lastAppCursorEncoded' = appCursorKeys
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe>>

SendKey ==
    /\ lastEvent' = "send_key"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = TRUE
    /\ lastAppCursorEncoded' = appCursorKeys
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe>>

Paste ==
    \E rawHasEscape \in BOOLEAN :
        /\ focusState = "focused"
        /\ lastEvent' = "paste"
        /\ lastPrevented' = TRUE
        /\ lastEmitted' = TRUE
        /\ lastPasteBracketed' = bracketedPaste
        /\ lastPasteSanitized' = bracketedPaste
        /\ lastPastePayloadUnsafe' = (~bracketedPaste /\ rawHasEscape)
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastAppCursorEncoded>>

ToggleModes ==
    \E bp \in BOOLEAN, ack \in BOOLEAN, sel \in BOOLEAN :
        /\ bracketedPaste' = bp
        /\ appCursorKeys' = ack
        /\ hasSelection' = sel
        /\ lastEvent' = "mode_change"
        /\ lastPrevented' = FALSE
        /\ lastEmitted' = FALSE
        /\ UNCHANGED <<focusState, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

SetMouseMode ==
    \E m \in {"off", "click", "button_motion", "any_motion"} :
        /\ mouseMode' = m
        /\ lastMotionKey' = IF m /= mouseMode THEN 0 ELSE lastMotionKey
        /\ lastEvent' = "mouse_mode_change"
        /\ lastPrevented' = FALSE
        /\ lastEmitted' = FALSE
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseButtonDown, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

MouseDown ==
    \E shift \in BOOLEAN :
        /\ mouseMode /= "off"
        /\ ~shift
        /\ mouseButtonDown' = TRUE
        /\ lastMotionKey' = 0
        /\ lastEvent' = "mouse_down"
        /\ lastPrevented' = TRUE
        /\ lastEmitted' = TRUE
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

MouseUp ==
    /\ mouseButtonDown = TRUE
    /\ mouseButtonDown' = FALSE
    /\ lastMotionKey' = 0
    /\ lastEvent' = "mouse_up"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = (mouseMode /= "off")
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

MouseMoveDrag ==
    \E key \in {1, 2}, shift \in BOOLEAN :
        /\ mouseButtonDown = TRUE
        /\ LET tracks == mouseMode \in {"button_motion", "any_motion"} /\ ~shift
               duplicate == key = lastMotionKey
           IN
           /\ lastMotionKey' = IF tracks /\ ~duplicate THEN key ELSE lastMotionKey
           /\ lastEvent' = IF ~tracks
                           THEN "mouse_move_ignored"
                           ELSE IF duplicate
                                THEN "mouse_move_dedup"
                                ELSE "mouse_move_drag"
           /\ lastEmitted' = (tracks /\ ~duplicate)
           /\ lastPrevented' = FALSE
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

MouseMoveHover ==
    \E key \in {1, 2}, inside \in BOOLEAN, shift \in BOOLEAN :
        /\ mouseButtonDown = FALSE
        /\ LET active == (mouseMode = "any_motion") /\ inside /\ ~shift
               duplicate == key = lastMotionKey
           IN
           /\ lastMotionKey' = IF active THEN key ELSE 0
           /\ lastEvent' = IF ~active
                           THEN "mouse_move_ignored"
                           ELSE IF duplicate
                                THEN "mouse_move_dedup"
                                ELSE "mouse_move_hover"
           /\ lastEmitted' = (active /\ ~duplicate)
           /\ lastPrevented' = FALSE
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

MouseLeave ==
    /\ lastMotionKey' = 0
    /\ lastEvent' = "mouse_leave"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

ContextMenu ==
    \E shift \in BOOLEAN :
        LET suppress == (mouseMode /= "off") /\ ~shift
        IN
        /\ lastEvent' = IF suppress THEN "contextmenu_suppressed" ELSE "contextmenu_allowed"
        /\ lastPrevented' = suppress
        /\ lastEmitted' = FALSE
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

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
    \/ SetMouseMode
    \/ MouseDown
    \/ MouseUp
    \/ MouseMoveDrag
    \/ MouseMoveHover
    \/ MouseLeave
    \/ ContextMenu

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ focusState \in {"unfocused", "focused", "composing"}
    /\ bracketedPaste \in BOOLEAN
    /\ appCursorKeys \in BOOLEAN
    /\ hasSelection \in BOOLEAN
    /\ mouseMode \in {"off", "click", "button_motion", "any_motion"}
    /\ mouseButtonDown \in BOOLEAN
    /\ lastMotionKey \in 0..2
    /\ lastPrevented \in BOOLEAN
    /\ lastEmitted \in BOOLEAN
    /\ lastPasteBracketed \in BOOLEAN
    /\ lastPasteSanitized \in BOOLEAN
    /\ lastPastePayloadUnsafe \in BOOLEAN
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

BracketedPasteSanitized ==
    (lastEvent = "paste" /\ lastPasteBracketed) => (lastPasteSanitized /\ ~lastPastePayloadUnsafe)

RawPastePreservesBytes ==
    (lastEvent = "paste" /\ ~lastPasteBracketed) => ~lastPasteSanitized

DuplicateMotionNeverEmits ==
    (lastEvent = "mouse_move_dedup") => ~lastEmitted

HoverRequiresAnyMotion ==
    (lastEvent = "mouse_move_hover") => (mouseMode = "any_motion" /\ ~mouseButtonDown /\ lastEmitted)

DragMotionRequiresMotionMode ==
    (lastEvent = "mouse_move_drag") => (mouseMode \in {"button_motion", "any_motion"} /\ mouseButtonDown /\ lastEmitted)

ContextMenuSuppressedOnlyInMouseMode ==
    (lastEvent = "contextmenu_suppressed") => (mouseMode /= "off" /\ lastPrevented)

ContextMenuAllowedNeverPrevented ==
    (lastEvent = "contextmenu_allowed") => ~lastPrevented

=========================================================================
