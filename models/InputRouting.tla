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
    activeScreen,
    kittyNormal,
    kittyAlt,
    modifyOtherKeys,
    lastEvent,
    lastPrevented,
    lastEmitted,
    lastPasteBracketed,
    lastPasteSanitized,
    lastPastePayloadUnsafe,
    lastAppCursorEncoded,
    lastKeyProtocol,
    lastQueryReply

vars == <<
    focusState, bracketedPaste, appCursorKeys, hasSelection,
    mouseMode, mouseButtonDown, lastMotionKey,
    activeScreen, kittyNormal, kittyAlt, modifyOtherKeys,
    lastEvent, lastPrevented, lastEmitted,
    lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe,
    lastAppCursorEncoded, lastKeyProtocol, lastQueryReply
>>

ActiveKittyFlags ==
    IF activeScreen = "normal" THEN kittyNormal ELSE kittyAlt

EffectiveKeyProtocol ==
    IF ActiveKittyFlags = 1 THEN "kitty"
    ELSE IF modifyOtherKeys > 0 THEN "modify_other"
    ELSE "legacy"

Init ==
    /\ focusState = "unfocused"
    /\ bracketedPaste = FALSE
    /\ appCursorKeys = FALSE
    /\ hasSelection = FALSE
    /\ mouseMode = "off"
    /\ mouseButtonDown = FALSE
    /\ lastMotionKey = 0
    /\ activeScreen = "normal"
    /\ kittyNormal = 0
    /\ kittyAlt = 0
    /\ modifyOtherKeys = 0
    /\ lastEvent = "none"
    /\ lastPrevented = FALSE
    /\ lastEmitted = FALSE
    /\ lastPasteBracketed = FALSE
    /\ lastPasteSanitized = FALSE
    /\ lastPastePayloadUnsafe = FALSE
    /\ lastAppCursorEncoded = FALSE
    /\ lastKeyProtocol = "none"
    /\ lastQueryReply = 0

Focus ==
    /\ focusState = "unfocused"
    /\ focusState' = "focused"
    /\ lastEvent' = "focus"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

TapToFocus ==
    /\ focusState = "unfocused"
    /\ focusState' = "focused"
    /\ lastEvent' = "focus"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

Blur ==
    /\ focusState /= "unfocused"
    /\ focusState' = "unfocused"
    /\ lastEvent' = "blur"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

StartComposition ==
    /\ focusState = "focused"
    /\ focusState' = "composing"
    /\ lastEvent' = "comp_start"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

EndComposition ==
    /\ focusState = "composing"
    /\ focusState' = "focused"
    /\ lastEvent' = "comp_end"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = TRUE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

KeydownUnfocused ==
    /\ focusState = "unfocused"
    /\ lastEvent' = "keydown_unfocused"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

KeydownComposing ==
    /\ focusState = "composing"
    /\ lastEvent' = "keydown_composing"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

KeydownHostClaimed ==
    /\ focusState = "focused"
    /\ lastEvent' = "keydown_host"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

KeydownTerminal ==
    /\ focusState = "focused"
    /\ lastEvent' = "keydown_terminal"
    /\ lastPrevented' = TRUE
    /\ lastEmitted' = TRUE
    /\ lastAppCursorEncoded' = appCursorKeys
    /\ lastKeyProtocol' = EffectiveKeyProtocol
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe>>

SendKey ==
    /\ lastEvent' = "send_key"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = TRUE
    /\ lastAppCursorEncoded' = appCursorKeys
    /\ lastKeyProtocol' = EffectiveKeyProtocol
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe>>

Paste ==
    \E rawHasEscape \in BOOLEAN :
        /\ focusState = "focused"
        /\ lastEvent' = "paste"
        /\ lastPrevented' = TRUE
        /\ lastEmitted' = TRUE
        /\ lastPasteBracketed' = bracketedPaste
        /\ lastPasteSanitized' = bracketedPaste
        /\ lastPastePayloadUnsafe' = (~bracketedPaste /\ rawHasEscape)
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastAppCursorEncoded>>

ProgrammaticPaste ==
    \E rawHasEscape \in BOOLEAN :
        /\ hasSelection' = FALSE
        /\ lastEvent' = "paste"
        /\ lastPrevented' = FALSE
        /\ lastEmitted' = TRUE
        /\ lastPasteBracketed' = bracketedPaste
        /\ lastPasteSanitized' = bracketedPaste
        /\ lastPastePayloadUnsafe' = (~bracketedPaste /\ rawHasEscape)
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastAppCursorEncoded>>

SelectAll ==
    /\ hasSelection' = TRUE
    /\ lastEvent' = "selection_change"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

ClearSelection ==
    /\ hasSelection' = FALSE
    /\ lastEvent' = "selection_change"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

ToggleModes ==
    \E bp \in BOOLEAN, ack \in BOOLEAN, sel \in BOOLEAN :
        /\ bracketedPaste' = bp
        /\ appCursorKeys' = ack
        /\ hasSelection' = sel
        /\ lastEvent' = "mode_change"
        /\ lastPrevented' = FALSE
        /\ lastEmitted' = FALSE
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

SetMouseMode ==
    \E m \in {"off", "click", "button_motion", "any_motion"} :
        /\ mouseMode' = m
        /\ lastMotionKey' = IF m /= mouseMode THEN 0 ELSE lastMotionKey
        /\ lastEvent' = "mouse_mode_change"
        /\ lastPrevented' = FALSE
        /\ lastEmitted' = FALSE
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseButtonDown, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

MouseDown ==
    \E shift \in BOOLEAN :
        /\ mouseMode /= "off"
        /\ ~shift
        /\ mouseButtonDown' = TRUE
        /\ lastMotionKey' = 0
        /\ lastEvent' = "mouse_down"
        /\ lastPrevented' = TRUE
        /\ lastEmitted' = TRUE
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

MouseUp ==
    /\ mouseButtonDown = TRUE
    /\ mouseButtonDown' = FALSE
    /\ lastMotionKey' = 0
    /\ lastEvent' = "mouse_up"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = (mouseMode /= "off")
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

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
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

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
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

MouseLeave ==
    /\ lastMotionKey' = 0
    /\ lastEvent' = "mouse_leave"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

ContextMenu ==
    \E shift \in BOOLEAN :
        LET suppress == (mouseMode /= "off") /\ ~shift
        IN
        /\ lastEvent' = IF suppress THEN "contextmenu_suppressed" ELSE "contextmenu_allowed"
        /\ lastPrevented' = suppress
        /\ lastEmitted' = FALSE
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

SwitchScreen ==
    /\ activeScreen' = IF activeScreen = "normal" THEN "alt" ELSE "normal"
    /\ lastEvent' = "screen_switch"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

UpdateKittyFlags ==
    \E nextFlag \in {0, 1} :
        /\ kittyNormal' = IF activeScreen = "normal" THEN nextFlag ELSE kittyNormal
        /\ kittyAlt' = IF activeScreen = "alt" THEN nextFlag ELSE kittyAlt
        /\ lastEvent' = "kitty_update"
        /\ lastPrevented' = FALSE
        /\ lastEmitted' = FALSE
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

QueryKittyFlags ==
    /\ lastEvent' = "kitty_query"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = TRUE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = ActiveKittyFlags
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

SetModifyOtherKeys ==
    \E lvl \in 0..2 :
        /\ modifyOtherKeys' = lvl
        /\ lastEvent' = "mok_update"
        /\ lastPrevented' = FALSE
        /\ lastEmitted' = FALSE
        /\ lastKeyProtocol' = "none"
        /\ lastQueryReply' = 0
        /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

QueryModifyOtherKeys ==
    /\ lastEvent' = "mok_query"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = TRUE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = modifyOtherKeys
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, kittyNormal, kittyAlt, modifyOtherKeys, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

ResetKeyboardProtocol ==
    /\ kittyNormal' = 0
    /\ kittyAlt' = 0
    /\ modifyOtherKeys' = 0
    /\ lastEvent' = "kb_reset"
    /\ lastPrevented' = FALSE
    /\ lastEmitted' = FALSE
    /\ lastKeyProtocol' = "none"
    /\ lastQueryReply' = 0
    /\ UNCHANGED <<focusState, bracketedPaste, appCursorKeys, hasSelection, mouseMode, mouseButtonDown, lastMotionKey, activeScreen, lastPasteBracketed, lastPasteSanitized, lastPastePayloadUnsafe, lastAppCursorEncoded>>

Next ==
    \/ Focus
    \/ TapToFocus
    \/ Blur
    \/ StartComposition
    \/ EndComposition
    \/ KeydownUnfocused
    \/ KeydownComposing
    \/ KeydownHostClaimed
    \/ KeydownTerminal
    \/ SendKey
    \/ Paste
    \/ ProgrammaticPaste
    \/ SelectAll
    \/ ClearSelection
    \/ ToggleModes
    \/ SetMouseMode
    \/ MouseDown
    \/ MouseUp
    \/ MouseMoveDrag
    \/ MouseMoveHover
    \/ MouseLeave
    \/ ContextMenu
    \/ SwitchScreen
    \/ UpdateKittyFlags
    \/ QueryKittyFlags
    \/ SetModifyOtherKeys
    \/ QueryModifyOtherKeys
    \/ ResetKeyboardProtocol

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ focusState \in {"unfocused", "focused", "composing"}
    /\ bracketedPaste \in BOOLEAN
    /\ appCursorKeys \in BOOLEAN
    /\ hasSelection \in BOOLEAN
    /\ mouseMode \in {"off", "click", "button_motion", "any_motion"}
    /\ mouseButtonDown \in BOOLEAN
    /\ lastMotionKey \in 0..2
    /\ activeScreen \in {"normal", "alt"}
    /\ kittyNormal \in {0, 1}
    /\ kittyAlt \in {0, 1}
    /\ modifyOtherKeys \in 0..2
    /\ lastPrevented \in BOOLEAN
    /\ lastEmitted \in BOOLEAN
    /\ lastPasteBracketed \in BOOLEAN
    /\ lastPasteSanitized \in BOOLEAN
    /\ lastPastePayloadUnsafe \in BOOLEAN
    /\ lastAppCursorEncoded \in BOOLEAN
    /\ lastKeyProtocol \in {"none", "legacy", "modify_other", "kitty"}
    /\ lastQueryReply \in 0..2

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

KeyProtocolMatchesActiveMode ==
    (lastEvent \in {"keydown_terminal", "send_key"}) => (lastEmitted /\ lastKeyProtocol = EffectiveKeyProtocol)

KittyOverridesModifyOtherKeys ==
    (lastEvent \in {"keydown_terminal", "send_key"} /\ ActiveKittyFlags = 1 /\ modifyOtherKeys > 0) => (lastKeyProtocol = "kitty")

LegacyWhenProtocolsOff ==
    (lastEvent \in {"keydown_terminal", "send_key"} /\ ActiveKittyFlags = 0 /\ modifyOtherKeys = 0) => (lastKeyProtocol = "legacy")

KittyQueryMatchesActiveScreen ==
    (lastEvent = "kitty_query") => (lastEmitted /\ ~lastPrevented /\ lastQueryReply = ActiveKittyFlags)

ModifyOtherKeysQueryMatchesMode ==
    (lastEvent = "mok_query") => (lastEmitted /\ ~lastPrevented /\ lastQueryReply = modifyOtherKeys)

ResetClearsKeyboardProtocols ==
    (lastEvent = "kb_reset") => (kittyNormal = 0 /\ kittyAlt = 0 /\ modifyOtherKeys = 0)

=========================================================================
