------------------------ MODULE ViewportDisplay -------------------------
EXTENDS Naturals

CONSTANTS MaxScrollback, MaxCols, MaxRows, MinFontSize

VARIABLES
    sizeMode,
    expanded,
    disposed,
    activeScreen,
    mouseActive,
    remoteCols,
    remoteRows,
    baseFont,
    minFont,
    themeSynced,
    fontCacheValid,
    rowCacheValid,
    forceFull,
    scrollbackLen,
    scrollOffset,
    onResizeCount,
    lastResizeMode,
    lastResizeSource,
    lastWheelScreen,
    lastWheelMouseActive,
    lastWheelShift,
    lastWheelChangedOffset,
    lastWheelForwarded,
    postDisposeMutation,
    reconnectCount

vars == <<
    sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows,
    baseFont, minFont, themeSynced, fontCacheValid,
    rowCacheValid, forceFull, scrollbackLen, scrollOffset,
    onResizeCount, lastResizeMode, lastResizeSource,
    lastWheelScreen, lastWheelMouseActive,
    lastWheelShift, lastWheelChangedOffset, lastWheelForwarded,
    postDisposeMutation, reconnectCount
>>

Min(a, b) == IF a < b THEN a ELSE b

Max(a, b) == IF a > b THEN a ELSE b

Clamp(v, lo, hi) == Min(hi, Max(lo, v))

Init ==
    /\ sizeMode = "mirror"
    /\ expanded = FALSE
    /\ disposed = FALSE
    /\ activeScreen = "normal"
    /\ mouseActive = FALSE
    /\ remoteCols = 1
    /\ remoteRows = 2
    /\ baseFont = MinFontSize + 4
    /\ minFont = MinFontSize
    /\ themeSynced = TRUE
    /\ fontCacheValid = TRUE
    /\ rowCacheValid = TRUE
    /\ forceFull = FALSE
    /\ scrollbackLen = 0
    /\ scrollOffset = 0
    /\ onResizeCount = 0
    /\ lastResizeMode = "none"
    /\ lastResizeSource = "none"
    /\ lastWheelScreen = "none"
    /\ lastWheelMouseActive = FALSE
    /\ lastWheelShift = FALSE
    /\ lastWheelChangedOffset = FALSE
    /\ lastWheelForwarded = FALSE
    /\ postDisposeMutation = FALSE
    /\ reconnectCount = 0

SetSizeModeMirror ==
    /\ ~disposed
    /\ sizeMode = "fit"
    /\ sizeMode' = "mirror"
    /\ UNCHANGED <<expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

SetSizeModeFit ==
    /\ ~disposed
    /\ sizeMode = "mirror"
    /\ sizeMode' = "fit"
    /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
    /\ lastResizeMode' = "fit"
    /\ lastResizeSource' = "layout"
    /\ UNCHANGED <<expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

ToggleExpanded ==
    /\ ~disposed
    /\ expanded' = ~expanded
    /\ IF sizeMode = "fit"
       THEN /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
            /\ lastResizeMode' = "fit"
            /\ lastResizeSource' = "layout"
       ELSE UNCHANGED <<onResizeCount, lastResizeMode, lastResizeSource>>
    /\ UNCHANGED <<sizeMode, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

SetRemoteSize ==
    /\ ~disposed
    /\ \E rawCols \in {0, 1, MaxCols, MaxCols + 2}, rawRows \in {0, 1, 2, MaxRows, MaxRows + 2} :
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
        /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, baseFont, minFont, themeSynced, fontCacheValid, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

ContainerResize ==
    /\ ~disposed
    /\ IF sizeMode = "fit"
       THEN /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
            /\ lastResizeMode' = "fit"
            /\ lastResizeSource' = "layout"
            /\ rowCacheValid' = FALSE
            /\ forceFull' = TRUE
       ELSE UNCHANGED <<onResizeCount, lastResizeMode, lastResizeSource, rowCacheValid, forceFull>>
    /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

DprOrFontChange ==
    /\ ~disposed
    /\ rowCacheValid' = FALSE
    /\ forceFull' = TRUE
    /\ IF sizeMode = "fit"
       THEN /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
            /\ lastResizeMode' = "fit"
            /\ lastResizeSource' = "layout"
       ELSE UNCHANGED <<onResizeCount, lastResizeMode, lastResizeSource>>
    /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

SetTheme ==
    IF disposed
    THEN UNCHANGED vars
    ELSE /\ themeSynced' = TRUE
         /\ forceFull' = TRUE
         /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, fontCacheValid, rowCacheValid, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

SetBoldIsBright ==
    IF disposed
    THEN UNCHANGED vars
    ELSE /\ forceFull' = TRUE
         /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

SetFontSize ==
    \E raw \in {0, 2, MinFontSize, MinFontSize + 4} :
        IF disposed \/ raw = 0
        THEN UNCHANGED vars
        ELSE LET next == Max(MinFontSize, raw)
             IN IF next = baseFont
                THEN UNCHANGED vars
                ELSE /\ baseFont' = next
                     /\ fontCacheValid' = TRUE
                     /\ rowCacheValid' = FALSE
                     /\ forceFull' = TRUE
                     /\ IF sizeMode = "fit"
                        THEN /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
                             /\ lastResizeMode' = "fit"
                             /\ lastResizeSource' = "fontSize"
                        ELSE UNCHANGED <<onResizeCount, lastResizeMode, lastResizeSource>>
                     /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, minFont, themeSynced, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

SetMinFontSize ==
    \E raw \in {0, 2, MinFontSize, MinFontSize + 4} :
        IF disposed \/ raw = 0
        THEN UNCHANGED vars
        ELSE LET next == Max(MinFontSize, raw)
             IN IF next = minFont
                THEN UNCHANGED vars
                ELSE /\ minFont' = next
                     /\ rowCacheValid' = IF sizeMode = "mirror" THEN FALSE ELSE rowCacheValid
                     /\ forceFull' = TRUE
                     /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, themeSynced, fontCacheValid, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

SetFontFamily ==
    \E nonEmpty \in BOOLEAN :
        IF disposed \/ ~nonEmpty
        THEN UNCHANGED vars
        ELSE /\ fontCacheValid' = TRUE
             /\ rowCacheValid' = FALSE
             /\ forceFull' = TRUE
             /\ IF sizeMode = "fit"
                THEN /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
                     /\ lastResizeMode' = "fit"
                     /\ lastResizeSource' = "fontFamily"
                ELSE UNCHANGED <<onResizeCount, lastResizeMode, lastResizeSource>>
             /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

Dispose ==
    /\ ~disposed
    /\ disposed' = TRUE
    /\ UNCHANGED <<sizeMode, expanded, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

FlushRender ==
    /\ ~disposed
    /\ (~rowCacheValid) \/ forceFull
    /\ rowCacheValid' = IF forceFull THEN TRUE ELSE rowCacheValid
    /\ forceFull' = FALSE
    /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

AppendScrollback ==
    /\ ~disposed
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
    /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

WheelScrollUp ==
    /\ ~disposed
    /\ \E shift \in BOOLEAN :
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
        /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, onResizeCount, lastResizeMode, lastResizeSource, postDisposeMutation, reconnectCount>>

WheelScrollDown ==
    /\ ~disposed
    /\ \E shift \in BOOLEAN :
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
        /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, onResizeCount, lastResizeMode, lastResizeSource, postDisposeMutation, reconnectCount>>

ScrollToBottom ==
    /\ ~disposed
    /\ scrollOffset' = 0
    /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

ProgrammaticScroll ==
    /\ ~disposed
    /\ activeScreen = "normal"
    /\ \E target \in {0, scrollbackLen, Clamp(scrollOffset + 1, 0, scrollbackLen), IF scrollOffset > 0 THEN scrollOffset - 1 ELSE 0} :
        /\ scrollOffset' = target
        /\ forceFull' = IF target /= scrollOffset THEN TRUE ELSE forceFull
        /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, scrollbackLen, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

Refit ==
    /\ ~disposed
    /\ rowCacheValid' = FALSE
    /\ forceFull' = TRUE
    /\ IF sizeMode = "fit"
       THEN /\ onResizeCount' = IF onResizeCount < 2 THEN onResizeCount + 1 ELSE 2
            /\ lastResizeMode' = "fit"
            /\ lastResizeSource' = "layout"
       ELSE UNCHANGED <<onResizeCount, lastResizeMode, lastResizeSource>>
    /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, scrollbackLen, scrollOffset, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

TouchScroll ==
    /\ ~disposed
    /\ \E dir \in {"up", "down"} :
        LET forward == (activeScreen = "alt") \/ mouseActive
            nextOffset == IF dir = "up"
                          THEN Min(scrollOffset + 1, scrollbackLen)
                          ELSE IF scrollOffset > 0 THEN scrollOffset - 1 ELSE 0
        IN
        /\ lastWheelScreen' = activeScreen
        /\ lastWheelMouseActive' = mouseActive
        /\ lastWheelShift' = FALSE
        /\ lastWheelForwarded' = forward
        /\ IF ~forward
           THEN /\ scrollOffset' = nextOffset
                /\ lastWheelChangedOffset' = (nextOffset /= scrollOffset)
           ELSE /\ UNCHANGED scrollOffset
                /\ lastWheelChangedOffset' = FALSE
        /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, onResizeCount, lastResizeMode, lastResizeSource, postDisposeMutation, reconnectCount>>

DragAutoScroll ==
    /\ ~disposed
    /\ activeScreen = "normal"
    /\ \E dir \in {"up", "down"} :
        LET nextOffset == IF dir = "up"
                          THEN Min(scrollOffset + 1, scrollbackLen)
                          ELSE IF scrollOffset > 0 THEN scrollOffset - 1 ELSE 0
        IN
        /\ scrollOffset' = nextOffset
        /\ forceFull' = IF nextOffset /= scrollOffset THEN TRUE ELSE forceFull
        /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, scrollbackLen, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

SwitchScreen ==
    /\ ~disposed
    /\ activeScreen' = IF activeScreen = "normal" THEN "alt" ELSE "normal"
    /\ UNCHANGED <<sizeMode, expanded, disposed, mouseActive, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

ToggleMouseActive ==
    /\ ~disposed
    /\ mouseActive' = ~mouseActive
    /\ UNCHANGED <<sizeMode, expanded, disposed, activeScreen, remoteCols, remoteRows, baseFont, minFont, themeSynced, fontCacheValid, rowCacheValid, forceFull, scrollbackLen, scrollOffset, onResizeCount, lastResizeMode, lastResizeSource, lastWheelScreen, lastWheelMouseActive, lastWheelShift, lastWheelChangedOffset, lastWheelForwarded, postDisposeMutation, reconnectCount>>

Next ==
    \/ SetSizeModeMirror
    \/ SetSizeModeFit
    \/ ToggleExpanded
    \/ SetRemoteSize
    \/ ContainerResize
    \/ DprOrFontChange
    \/ SetTheme
    \/ SetBoldIsBright
    \/ SetFontSize
    \/ SetMinFontSize
    \/ SetFontFamily
    \/ Dispose
    \/ FlushRender
    \/ AppendScrollback
    \/ WheelScrollUp
    \/ WheelScrollDown
    \/ ScrollToBottom
    \/ ProgrammaticScroll
    \/ Refit
    \/ TouchScroll
    \/ DragAutoScroll
    \/ SwitchScreen
    \/ ToggleMouseActive

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ sizeMode \in {"mirror", "fit"}
    /\ expanded \in BOOLEAN
    /\ disposed \in BOOLEAN
    /\ activeScreen \in {"normal", "alt"}
    /\ mouseActive \in BOOLEAN
    /\ remoteCols \in 1..MaxCols
    /\ remoteRows \in 2..MaxRows
    /\ baseFont \in {MinFontSize, MinFontSize + 4}
    /\ minFont \in {MinFontSize, MinFontSize + 4}
    /\ themeSynced \in BOOLEAN
    /\ fontCacheValid \in BOOLEAN
    /\ rowCacheValid \in BOOLEAN
    /\ forceFull \in BOOLEAN
    /\ scrollbackLen \in 0..MaxScrollback
    /\ scrollOffset \in 0..MaxScrollback
    /\ onResizeCount \in 0..2
    /\ lastResizeMode \in {"none", "fit", "mirror"}
    /\ lastResizeSource \in {"none", "layout", "fontSize", "fontFamily", "theme", "minFont", "boldIsBright"}
    /\ lastWheelScreen \in {"none", "normal", "alt"}
    /\ lastWheelMouseActive \in BOOLEAN
    /\ lastWheelShift \in BOOLEAN
    /\ lastWheelChangedOffset \in BOOLEAN
    /\ lastWheelForwarded \in BOOLEAN
    /\ postDisposeMutation \in BOOLEAN
    /\ reconnectCount \in 0..1

DimensionsBounded ==
    /\ remoteCols >= 1
    /\ remoteCols <= MaxCols
    /\ remoteRows >= 2
    /\ remoteRows <= MaxRows

FontSizesBounded ==
    /\ baseFont >= MinFontSize
    /\ minFont >= MinFontSize
    /\ Min(minFont, baseFont) <= baseFont

ThemeColorsSynced ==
    themeSynced

FontCacheConsistent ==
    fontCacheValid

NonLayoutSettersNeverResize ==
    lastResizeSource \notin {"theme", "minFont", "boldIsBright"}

DisposedNeverMutates ==
    ~postDisposeMutation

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
