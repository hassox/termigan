------------------------ MODULE ViewportDisplay -------------------------
EXTENDS Naturals

CONSTANTS MaxScrollback

VARIABLES
    sizeMode,
    expanded,
    activeScreen,
    scrollbackLen,
    scrollOffset,
    onResizeCount,
    lastResizeMode,
    lastWheelScreen,
    lastWheelChangedOffset,
    reconnectCount

vars == <<
    sizeMode, expanded, activeScreen, scrollbackLen, scrollOffset,
    onResizeCount, lastResizeMode, lastWheelScreen, lastWheelChangedOffset,
    reconnectCount
>>

Min(a, b) == IF a < b THEN a ELSE b

Init ==
    /\ sizeMode = "mirror"
    /\ expanded = FALSE
    /\ activeScreen = "normal"
    /\ scrollbackLen = 0
    /\ scrollOffset = 0
    /\ onResizeCount = 0
    /\ lastResizeMode = "none"
    /\ lastWheelScreen = "none"
    /\ lastWheelChangedOffset = FALSE
    /\ reconnectCount = 0

SetSizeModeMirror ==
    /\ sizeMode = "fit"
    /\ sizeMode' = "mirror"
    /\ UNCHANGED <<expanded, activeScreen, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelChangedOffset, reconnectCount>>

SetSizeModeFit ==
    /\ sizeMode = "mirror"
    /\ sizeMode' = "fit"
    /\ onResizeCount' = IF onResizeCount < 4 THEN onResizeCount + 1 ELSE 4
    /\ lastResizeMode' = "fit"
    /\ UNCHANGED <<expanded, activeScreen, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelChangedOffset, reconnectCount>>

ToggleExpanded ==
    /\ expanded' = ~expanded
    /\ IF sizeMode = "fit"
       THEN /\ onResizeCount' = IF onResizeCount < 4 THEN onResizeCount + 1 ELSE 4
            /\ lastResizeMode' = "fit"
       ELSE UNCHANGED <<onResizeCount, lastResizeMode>>
    /\ UNCHANGED <<sizeMode, activeScreen, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelChangedOffset, reconnectCount>>

SetRemoteSize ==
    /\ UNCHANGED vars

ContainerResize ==
    /\ IF sizeMode = "fit"
       THEN /\ onResizeCount' = IF onResizeCount < 4 THEN onResizeCount + 1 ELSE 4
            /\ lastResizeMode' = "fit"
       ELSE UNCHANGED <<onResizeCount, lastResizeMode>>
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelChangedOffset, reconnectCount>>

AppendScrollback ==
    /\ activeScreen = "normal"
    /\ LET nextLen == Min(scrollbackLen + 1, MaxScrollback)
           grew == scrollbackLen < MaxScrollback
       IN
       /\ scrollbackLen' = nextLen
       /\ scrollOffset' = IF scrollOffset = 0
                          THEN 0
                          ELSE IF grew
                               THEN Min(scrollOffset + 1, nextLen)
                               ELSE Min(scrollOffset, nextLen)
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelChangedOffset, reconnectCount>>

WheelScrollUp ==
    /\ lastWheelScreen' = activeScreen
    /\ IF activeScreen = "normal"
       THEN /\ scrollOffset' = Min(scrollOffset + 1, scrollbackLen)
            /\ lastWheelChangedOffset' = (Min(scrollOffset + 1, scrollbackLen) /= scrollOffset)
       ELSE /\ UNCHANGED scrollOffset
            /\ lastWheelChangedOffset' = FALSE
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, scrollbackLen, onResizeCount, lastResizeMode, reconnectCount>>

WheelScrollDown ==
    /\ lastWheelScreen' = activeScreen
    /\ IF activeScreen = "normal" /\ scrollOffset > 0
       THEN /\ scrollOffset' = scrollOffset - 1
            /\ lastWheelChangedOffset' = TRUE
       ELSE /\ UNCHANGED scrollOffset
            /\ lastWheelChangedOffset' = FALSE
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, scrollbackLen, onResizeCount, lastResizeMode, reconnectCount>>

ScrollToBottom ==
    /\ scrollOffset' = 0
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, scrollbackLen, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelChangedOffset, reconnectCount>>

SwitchScreen ==
    /\ activeScreen' = IF activeScreen = "normal" THEN "alt" ELSE "normal"
    /\ UNCHANGED <<sizeMode, expanded, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelChangedOffset, reconnectCount>>

Next ==
    \/ SetSizeModeMirror
    \/ SetSizeModeFit
    \/ ToggleExpanded
    \/ SetRemoteSize
    \/ ContainerResize
    \/ AppendScrollback
    \/ WheelScrollUp
    \/ WheelScrollDown
    \/ ScrollToBottom
    \/ SwitchScreen

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ sizeMode \in {"mirror", "fit"}
    /\ expanded \in BOOLEAN
    /\ activeScreen \in {"normal", "alt"}
    /\ scrollbackLen \in 0..MaxScrollback
    /\ scrollOffset \in 0..MaxScrollback
    /\ onResizeCount \in 0..4
    /\ lastResizeMode \in {"none", "fit", "mirror"}
    /\ lastWheelScreen \in {"none", "normal", "alt"}
    /\ lastWheelChangedOffset \in BOOLEAN
    /\ reconnectCount \in 0..1

ScrollOffsetInRange ==
    scrollOffset <= scrollbackLen

ExpandedNeverReconnects ==
    reconnectCount = 0

MirrorNeverEmitsResize ==
    lastResizeMode /= "mirror"

AltScreenBlocksNormalScroll ==
    (lastWheelScreen = "alt") => ~lastWheelChangedOffset

=========================================================================
