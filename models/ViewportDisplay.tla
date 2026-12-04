------------------------ MODULE ViewportDisplay -------------------------
EXTENDS Naturals

CONSTANTS MaxScrollback, MaxCols, MaxRows

VARIABLES
    sizeMode,
    expanded,
    activeScreen,
    mouseActive,
    remoteCols,
    remoteRows,
    rowCacheValid,
    forceFull,
    scrollbackLen,
    scrollOffset,
    onResizeCount,
    lastResizeMode,
    lastWheelScreen,
    lastWheelMouseActive,
    lastWheelShift,
    lastWheelChangedOffset,
    lastWheelForwarded,
    reconnectCount

vars == <<
    sizeMode, expanded, activeScreen, mouseActive, remoteCols, remoteRows,
    rowCacheValid, forceFull, scrollbackLen, scrollOffset,
    onResizeCount, lastResizeMode, lastWheelScreen, lastWheelMouseActive,
    lastWheelShift, lastWheelChangedOffset, lastWheelForwarded,
    reconnectCount
>>

Min(a, b) == IF a < b THEN a ELSE b

Max(a, b) == IF a > b THEN a ELSE b

Clamp(v, lo, hi) == Min(hi, Max(lo, v))

Init ==
    /\ sizeMode = "mirror"
    /\ expanded = FALSE
    /\ activeScreen = "normal"
    /\ mouseActive = FALSE
    /\ remoteCols = 1
    /\ remoteRows = 2
    /\ rowCacheValid = TRUE
    /\ forceFull = FALSE
    /\ scrollbackLen = 0
    /\ scrollOffset = 0
    /\ onResizeCount = 0
    /\ lastResizeMode = "none"
    /\ lastWheelScreen = "none"
    /\ lastWheelMouseActive = FALSE
    /\ lastWheelShift = FALSE
    /\ lastWheelChangedOffset = FALSE
    /\ lastWheelForwarded = FALSE
    /\ reconnectCount = 0

SetSizeModeMirror ==
    /\ sizeMode = "fit"
    /\ sizeMode' = "mirror"
    /\ UNCHANGED <<expanded, activeScreen, mouseActive, remoteCols, remoteRows, rowCacheValid, forceFull, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

SetSizeModeFit ==
    /\ sizeMode = "mirror"
    /\ sizeMode' = "fit"
    /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
    /\ lastResizeMode' = "fit"
    /\ UNCHANGED <<expanded, activeScreen, mouseActive, remoteCols, remoteRows, rowCacheValid, forceFull, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

ToggleExpanded ==
    /\ expanded' = ~expanded
    /\ IF sizeMode = "fit"
       THEN /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
            /\ lastResizeMode' = "fit"
       ELSE UNCHANGED <<onResizeCount, lastResizeMode>>
    /\ UNCHANGED <<sizeMode, activeScreen, mouseActive, remoteCols, remoteRows, rowCacheValid, forceFull, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

SetRemoteSize ==
    \E rawCols \in {0, 1, MaxCols, MaxCols + 2}, rawRows \in {0, 1, 2, MaxRows, MaxRows + 2} :
        LET nextCols == Clamp(rawCols, 1, MaxCols)
            nextRows == Clamp(rawRows, 2, MaxRows)
            changed == (nextCols /= remoteCols) \/ (nextRows /= remoteRows)
        IN
        /\ remoteCols' = nextCols
        /\ remoteRows' = nextRows
        /\ IF changed
           THEN /\ rowCacheValid' = FALSE
                /\ forceFull' = TRUE
           ELSE UNCHANGED <<rowCacheValid, forceFull>>
        /\ UNCHANGED <<sizeMode, expanded, activeScreen, mouseActive, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

ContainerResize ==
    /\ IF sizeMode = "fit"
       THEN /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
            /\ lastResizeMode' = "fit"
            /\ rowCacheValid' = FALSE
            /\ forceFull' = TRUE
       ELSE UNCHANGED <<onResizeCount, lastResizeMode, rowCacheValid, forceFull>>
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, mouseActive, remoteCols, remoteRows, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

DprOrFontChange ==
    /\ rowCacheValid' = FALSE
    /\ forceFull' = TRUE
    /\ IF sizeMode = "fit"
       THEN /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
            /\ lastResizeMode' = "fit"
       ELSE UNCHANGED <<onResizeCount, lastResizeMode>>
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, mouseActive, remoteCols, remoteRows, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

FlushRender ==
    /\ (~rowCacheValid) \/ forceFull
    /\ rowCacheValid' = IF forceFull THEN TRUE ELSE rowCacheValid
    /\ forceFull' = FALSE
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, mouseActive, remoteCols, remoteRows, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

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
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, mouseActive, remoteCols, remoteRows, rowCacheValid, forceFull, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

WheelScrollUp ==
    \E shift \in BOOLEAN :
        LET forward == (activeScreen = "alt") \/ (mouseActive /\ ~shift)
            nextOffset == Min(scrollOffset + 1, scrollbackLen)
        IN
        /\ lastWheelScreen' = activeScreen
        /\ lastWheelMouseActive' = mouseActive
        /\ lastWheelShift' = shift
        /\ lastWheelForwarded' = forward
        /\ IF ~forward
           THEN /\ scrollOffset' = nextOffset
                /\ lastWheelChangedOffset' = (nextOffset /= scrollOffset)
           ELSE /\ UNCHANGED scrollOffset
                /\ lastWheelChangedOffset' = FALSE
        /\ UNCHANGED <<sizeMode, expanded, activeScreen, mouseActive, remoteCols, remoteRows, rowCacheValid, forceFull, scrollbackLen, onResizeCount, lastResizeMode, reconnectCount>>

WheelScrollDown ==
    \E shift \in BOOLEAN :
        LET forward == (activeScreen = "alt") \/ (mouseActive /\ ~shift)
        IN
        /\ lastWheelScreen' = activeScreen
        /\ lastWheelMouseActive' = mouseActive
        /\ lastWheelShift' = shift
        /\ lastWheelForwarded' = forward
        /\ IF (~forward) /\ scrollOffset > 0
           THEN /\ scrollOffset' = scrollOffset - 1
                /\ lastWheelChangedOffset' = TRUE
           ELSE /\ UNCHANGED scrollOffset
                /\ lastWheelChangedOffset' = FALSE
        /\ UNCHANGED <<sizeMode, expanded, activeScreen, mouseActive, remoteCols, remoteRows, rowCacheValid, forceFull, scrollbackLen, onResizeCount, lastResizeMode, reconnectCount>>

ScrollToBottom ==
    /\ scrollOffset' = 0
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, mouseActive, remoteCols, remoteRows, rowCacheValid, forceFull, scrollbackLen, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

SwitchScreen ==
    /\ activeScreen' = IF activeScreen = "normal" THEN "alt" ELSE "normal"
    /\ UNCHANGED <<sizeMode, expanded, mouseActive, remoteCols, remoteRows, rowCacheValid, forceFull, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

ToggleMouseActive ==
    /\ mouseActive' = ~mouseActive
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, remoteCols, remoteRows, rowCacheValid, forceFull, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, reconnectCount>>

Next ==
    \/ SetSizeModeMirror
    \/ SetSizeModeFit
    \/ ToggleExpanded
    \/ SetRemoteSize
    \/ ContainerResize
    \/ DprOrFontChange
    \/ FlushRender
    \/ AppendScrollback
    \/ WheelScrollUp
    \/ WheelScrollDown
    \/ ScrollToBottom
    \/ SwitchScreen
    \/ ToggleMouseActive

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ sizeMode \in {"mirror", "fit"}
    /\ expanded \in BOOLEAN
    /\ activeScreen \in {"normal", "alt"}
    /\ mouseActive \in BOOLEAN
    /\ remoteCols \in 1..MaxCols
    /\ remoteRows \in 2..MaxRows
    /\ rowCacheValid \in BOOLEAN
    /\ forceFull \in BOOLEAN
    /\ scrollbackLen \in 0..MaxScrollback
    /\ scrollOffset \in 0..MaxScrollback
    /\ onResizeCount \in 0..2
    /\ lastResizeMode \in {"none", "fit", "mirror"}
    /\ lastWheelScreen \in {"none", "normal", "alt"}
    /\ lastWheelMouseActive \in BOOLEAN
    /\ lastWheelShift \in BOOLEAN
    /\ lastWheelChangedOffset \in BOOLEAN
    /\ lastWheelForwarded \in BOOLEAN
    /\ reconnectCount \in 0..1

DimensionsBounded ==
    /\ remoteCols >= 1
    /\ remoteCols <= MaxCols
    /\ remoteRows >= 2
    /\ remoteRows <= MaxRows

WipedCacheRequiresFullFrame ==
    (~rowCacheValid) => forceFull

ScrollOffsetInRange ==
    scrollOffset <= scrollbackLen

ExpandedNeverReconnects ==
    reconnectCount = 0

MirrorNeverEmitsResize ==
    lastResizeMode /= "mirror"

AltScreenBlocksNormalScroll ==
    (lastWheelScreen = "alt") => ~lastWheelChangedOffset

MouseWheelBlocksNormalScroll ==
    (lastWheelMouseActive /\ ~lastWheelShift) => (~lastWheelChangedOffset /\ lastWheelForwarded)

ShiftWheelScrollsNormalScreen ==
    (lastWheelScreen = "normal" /\ lastWheelShift) => ~lastWheelForwarded

=========================================================================
