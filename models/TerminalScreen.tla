------------------------- MODULE TerminalScreen -------------------------
EXTENDS Naturals

CONSTANTS MaxCols, MaxRows, MaxScrollback, MaxEvicted, MaxGraphemes

VARIABLES
    cols,
    rows,
    activeScreen,
    curRow,
    curCol,
    pendingWrap,
    scrollTop,
    scrollBottom,
    scrollbackLen,
    scrollbackHead,
    evictedCount,
    savedRow,
    savedCol,
    savedScrollback,
    savedScrollbackHead,
    savedEvictedCount,
    dirtyCount,
    partialRegionGrewScrollback,
    deleteLineGrewScrollback,
    evictedRegressed,
    clearMutatedAlt,
    hasWidePad,
    graphemeCount,
    tabStopsLen,
    reverseVideo,
    decstrViolated

vars == <<
    cols, rows, activeScreen, curRow, curCol, pendingWrap,
    scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount,
    savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount,
    dirtyCount, partialRegionGrewScrollback, deleteLineGrewScrollback,
    evictedRegressed, clearMutatedAlt, hasWidePad,
    graphemeCount, tabStopsLen, reverseVideo, decstrViolated
>>

Min(a, b) == IF a < b THEN a ELSE b

Clamp(v, lo, hi) == IF v < lo THEN lo ELSE IF v > hi THEN hi ELSE v

MaxHead == IF MaxScrollback > 0 THEN MaxScrollback - 1 ELSE 0

IsFullHeightScroll(top, bottom) ==
    top = 0 /\ bottom = rows - 1 /\ scrollTop = 0

ScrollRegionUpLen(policy, top, bottom, count) ==
    IF policy = "EvictToScrollback"
       /\ activeScreen = "Normal"
       /\ IsFullHeightScroll(top, bottom)
       /\ MaxScrollback > 0
    THEN Min(scrollbackLen + Min(count, bottom - top + 1), MaxScrollback)
    ELSE scrollbackLen

ScrollRegionUpDropped(policy, top, bottom, count) ==
    IF policy = "EvictToScrollback"
       /\ activeScreen = "Normal"
       /\ IsFullHeightScroll(top, bottom)
       /\ MaxScrollback > 0
    THEN
        LET total == scrollbackLen + Min(count, bottom - top + 1)
        IN IF total > MaxScrollback THEN total - MaxScrollback ELSE 0
    ELSE 0

ScrollRegionUpHead(policy, top, bottom, count) ==
    LET dropped == ScrollRegionUpDropped(policy, top, bottom, count)
    IN IF dropped > 0 /\ MaxScrollback > 0
       THEN (scrollbackHead + dropped) % MaxScrollback
       ELSE scrollbackHead

Init ==
    \E rc \in 0..(MaxCols + 1), rr \in 0..(MaxRows + 1) :
        LET ic == Clamp(rc, 1, MaxCols)
            ir == Clamp(rr, 2, MaxRows)
        IN
        /\ cols = ic
        /\ rows = ir
        /\ activeScreen = "Normal"
        /\ curRow = 0
        /\ curCol = 0
        /\ pendingWrap = FALSE
        /\ scrollTop = 0
        /\ scrollBottom = ir - 1
        /\ scrollbackLen = 0
        /\ scrollbackHead = 0
        /\ evictedCount = 0
        /\ savedRow = 0
        /\ savedCol = 0
        /\ savedScrollback = 0
        /\ savedScrollbackHead = 0
        /\ savedEvictedCount = 0
        /\ dirtyCount = 0
        /\ partialRegionGrewScrollback = FALSE
        /\ deleteLineGrewScrollback = FALSE
        /\ evictedRegressed = FALSE
        /\ clearMutatedAlt = FALSE
        /\ hasWidePad = FALSE
        /\ graphemeCount = 0
        /\ tabStopsLen = ic
        /\ reverseVideo = FALSE
        /\ decstrViolated = FALSE

PrintChar ==
    IF pendingWrap THEN
        IF curRow = scrollBottom THEN
            LET nextSb == ScrollRegionUpLen("EvictToScrollback", scrollTop, scrollBottom, 1)
                dropped == ScrollRegionUpDropped("EvictToScrollback", scrollTop, scrollBottom, 1)
                rawEvicted == evictedCount + dropped
            IN
            /\ scrollbackLen' = nextSb
            /\ scrollbackHead' = ScrollRegionUpHead("EvictToScrollback", scrollTop, scrollBottom, 1)
            /\ evictedCount' = Min(rawEvicted, MaxEvicted)
            /\ evictedRegressed' = evictedRegressed \/ (rawEvicted < evictedCount)
            /\ partialRegionGrewScrollback' = partialRegionGrewScrollback
                \/ ((~IsFullHeightScroll(scrollTop, scrollBottom)) /\ nextSb > scrollbackLen)
            /\ curRow' = curRow
            /\ curCol' = IF cols > 1 THEN 1 ELSE 0
            /\ pendingWrap' = (cols = 1)
            /\ dirtyCount' = rows
            /\ UNCHANGED <<cols, rows, activeScreen, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, deleteLineGrewScrollback, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>
        ELSE
            /\ curRow' = Min(curRow + 1, rows - 1)
            /\ curCol' = IF cols > 1 THEN 1 ELSE 0
            /\ pendingWrap' = (cols = 1)
            /\ dirtyCount' = rows
            /\ UNCHANGED <<cols, rows, activeScreen, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>
    ELSE
        IF curCol + 1 < cols THEN
            /\ curCol' = curCol + 1
            /\ pendingWrap' = FALSE
            /\ dirtyCount' = Min(dirtyCount + 1, rows)
            /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>
        ELSE
            /\ curCol' = cols - 1
            /\ pendingWrap' = TRUE
            /\ dirtyCount' = Min(dirtyCount + 1, rows)
            /\ hasWidePad' = FALSE
            /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

PrintWideCharWrap ==
    /\ cols >= 2
    /\ ~pendingWrap
    /\ curCol = cols - 1
    /\ IF curRow = scrollBottom THEN
           LET nextSb == ScrollRegionUpLen("EvictToScrollback", scrollTop, scrollBottom, 1)
               dropped == ScrollRegionUpDropped("EvictToScrollback", scrollTop, scrollBottom, 1)
               rawEvicted == evictedCount + dropped
           IN
           /\ scrollbackLen' = nextSb
           /\ scrollbackHead' = ScrollRegionUpHead("EvictToScrollback", scrollTop, scrollBottom, 1)
           /\ evictedCount' = Min(rawEvicted, MaxEvicted)
           /\ evictedRegressed' = evictedRegressed \/ (rawEvicted < evictedCount)
           /\ partialRegionGrewScrollback' = partialRegionGrewScrollback
               \/ ((~IsFullHeightScroll(scrollTop, scrollBottom)) /\ nextSb > scrollbackLen)
           /\ curRow' = curRow
       ELSE
           /\ curRow' = Min(curRow + 1, rows - 1)
           /\ UNCHANGED <<scrollbackLen, scrollbackHead, evictedCount, evictedRegressed, partialRegionGrewScrollback>>
    /\ curCol' = IF cols > 2 THEN 2 ELSE cols - 1
    /\ pendingWrap' = (cols = 2)
    /\ dirtyCount' = rows
    /\ hasWidePad' = TRUE
    /\ UNCHANGED <<cols, rows, activeScreen, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, deleteLineGrewScrollback, clearMutatedAlt, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

AttachGrapheme ==
    /\ (pendingWrap \/ curCol > 0)
    /\ graphemeCount' = IF graphemeCount < MaxGraphemes THEN graphemeCount + 1 ELSE graphemeCount
    /\ dirtyCount' = Min(dirtyCount + 1, rows)
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, tabStopsLen, reverseVideo, decstrViolated>>

LineFeed ==
    /\ pendingWrap' = FALSE
    /\ IF curRow = scrollBottom THEN
           LET nextSb == ScrollRegionUpLen("EvictToScrollback", scrollTop, scrollBottom, 1)
               dropped == ScrollRegionUpDropped("EvictToScrollback", scrollTop, scrollBottom, 1)
               rawEvicted == evictedCount + dropped
           IN
           /\ scrollbackLen' = nextSb
           /\ scrollbackHead' = ScrollRegionUpHead("EvictToScrollback", scrollTop, scrollBottom, 1)
           /\ evictedCount' = Min(rawEvicted, MaxEvicted)
           /\ evictedRegressed' = evictedRegressed \/ (rawEvicted < evictedCount)
           /\ partialRegionGrewScrollback' = partialRegionGrewScrollback
               \/ ((~IsFullHeightScroll(scrollTop, scrollBottom)) /\ nextSb > scrollbackLen)
           /\ dirtyCount' = rows
           /\ UNCHANGED curRow
       ELSE
           /\ curRow' = Min(curRow + 1, rows - 1)
           /\ UNCHANGED <<scrollbackLen, scrollbackHead, evictedCount, evictedRegressed, dirtyCount, partialRegionGrewScrollback>>
    /\ UNCHANGED <<cols, rows, activeScreen, curCol, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, deleteLineGrewScrollback, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

ScrollUp ==
    \E count \in 1..rows :
        LET nextSb == ScrollRegionUpLen("EvictToScrollback", scrollTop, scrollBottom, count)
            dropped == ScrollRegionUpDropped("EvictToScrollback", scrollTop, scrollBottom, count)
            rawEvicted == evictedCount + dropped
        IN
        /\ scrollbackLen' = nextSb
        /\ scrollbackHead' = ScrollRegionUpHead("EvictToScrollback", scrollTop, scrollBottom, count)
        /\ evictedCount' = Min(rawEvicted, MaxEvicted)
        /\ evictedRegressed' = evictedRegressed \/ (rawEvicted < evictedCount)
        /\ partialRegionGrewScrollback' = partialRegionGrewScrollback
            \/ ((~IsFullHeightScroll(scrollTop, scrollBottom)) /\ nextSb > scrollbackLen)
        /\ dirtyCount' = rows
        /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, deleteLineGrewScrollback, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

DeleteLine ==
    /\ curRow >= scrollTop
    /\ curRow <= scrollBottom
    /\ \E count \in 1..rows :
           LET nextSb == ScrollRegionUpLen("DiscardEvicted", curRow, scrollBottom, count)
           IN
           /\ scrollbackLen' = nextSb
           /\ deleteLineGrewScrollback' = deleteLineGrewScrollback \/ (nextSb > scrollbackLen)
           /\ dirtyCount' = rows
           /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, partialRegionGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

ClearScrollback ==
    LET nextLen == IF activeScreen = "Alt" THEN scrollbackLen ELSE 0
        nextHead == IF activeScreen = "Alt" THEN scrollbackHead ELSE 0
        rawEvicted == IF activeScreen = "Alt" THEN evictedCount ELSE evictedCount + scrollbackLen
        nextEvicted == Min(rawEvicted, MaxEvicted)
    IN
    /\ scrollbackLen' = nextLen
    /\ scrollbackHead' = nextHead
    /\ evictedCount' = nextEvicted
    /\ evictedRegressed' = evictedRegressed \/ (rawEvicted < evictedCount)
    /\ clearMutatedAlt' = clearMutatedAlt
        \/ (activeScreen = "Alt"
            /\ (nextLen /= scrollbackLen \/ nextHead /= scrollbackHead \/ nextEvicted /= evictedCount))
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, dirtyCount, partialRegionGrewScrollback, deleteLineGrewScrollback, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

CarriageReturn ==
    /\ curCol' = 0
    /\ pendingWrap' = FALSE
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, dirtyCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

TabForward ==
    \E nc \in curCol..(cols - 1) :
        /\ (curCol < cols - 1 => nc > curCol)
        /\ curCol' = nc
        /\ pendingWrap' = FALSE
        /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, dirtyCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

TabBackward ==
    \E nc \in 0..curCol :
        /\ (curCol > 0 => nc < curCol)
        /\ curCol' = nc
        /\ pendingWrap' = FALSE
        /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, dirtyCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

ToggleTabStop ==
    /\ tabStopsLen' = cols
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, dirtyCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, reverseVideo, decstrViolated>>

ToggleReverseVideo ==
    /\ reverseVideo' = ~reverseVideo
    /\ dirtyCount' = rows
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, decstrViolated>>

SetScrollRegion ==
    \E t \in 0..(rows - 1), b \in 0..(rows - 1) :
        /\ t < b
        /\ scrollTop' = t
        /\ scrollBottom' = b
        /\ curRow' = 0
        /\ curCol' = 0
        /\ pendingWrap' = FALSE
        /\ UNCHANGED <<cols, rows, activeScreen, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, dirtyCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

EnterAltScreen ==
    /\ activeScreen = "Normal"
    /\ activeScreen' = "Alt"
    /\ savedRow' = curRow
    /\ savedCol' = curCol
    /\ savedScrollback' = scrollbackLen
    /\ savedScrollbackHead' = scrollbackHead
    /\ savedEvictedCount' = evictedCount
    /\ curRow' = 0
    /\ curCol' = 0
    /\ pendingWrap' = FALSE
    /\ scrollTop' = 0
    /\ scrollBottom' = rows - 1
    /\ dirtyCount' = rows
    /\ hasWidePad' = FALSE
    /\ UNCHANGED <<cols, rows, scrollbackLen, scrollbackHead, evictedCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

ExitAltScreen ==
    /\ activeScreen = "Alt"
    /\ activeScreen' = "Normal"
    /\ curRow' = Min(savedRow, rows - 1)
    /\ curCol' = Min(savedCol, cols - 1)
    /\ pendingWrap' = FALSE
    /\ scrollTop' = 0
    /\ scrollBottom' = rows - 1
    /\ scrollbackLen' = savedScrollback
    /\ scrollbackHead' = savedScrollbackHead
    /\ evictedCount' = savedEvictedCount
    /\ savedRow' = 0
    /\ savedCol' = 0
    /\ savedScrollback' = 0
    /\ savedScrollbackHead' = 0
    /\ savedEvictedCount' = 0
    /\ dirtyCount' = rows
    /\ hasWidePad' = FALSE
    /\ UNCHANGED <<cols, rows, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

Resize ==
    \E rc \in 0..(MaxCols + 1), rr \in 0..(MaxRows + 1) :
        LET nc == Clamp(rc, 1, MaxCols)
            nr == Clamp(rr, 2, MaxRows)
            pushed == IF activeScreen = "Normal" /\ nr < rows /\ MaxScrollback > 0
                      THEN rows - nr
                      ELSE 0
            total == scrollbackLen + pushed
            dropped == IF activeScreen = "Normal" /\ MaxScrollback > 0 /\ total > MaxScrollback
                       THEN total - MaxScrollback
                       ELSE 0
            rawEvicted == evictedCount + dropped
        IN
        /\ (nc /= cols \/ nr /= rows)
        /\ cols' = nc
        /\ rows' = nr
        /\ curRow' = Min(curRow, nr - 1)
        /\ curCol' = Min(curCol, nc - 1)
        /\ pendingWrap' = FALSE
        /\ scrollTop' = 0
        /\ scrollBottom' = nr - 1
        /\ scrollbackLen' = IF activeScreen = "Normal"
                            THEN IF MaxScrollback > 0 THEN Min(total, MaxScrollback) ELSE 0
                            ELSE scrollbackLen
        /\ scrollbackHead' = IF activeScreen = "Normal" THEN 0 ELSE scrollbackHead
        /\ evictedCount' = IF activeScreen = "Normal" THEN Min(rawEvicted, MaxEvicted) ELSE evictedCount
        /\ evictedRegressed' = evictedRegressed \/ (activeScreen = "Normal" /\ rawEvicted < evictedCount)
        /\ savedRow' = Min(savedRow, nr - 1)
        /\ savedCol' = Min(savedCol, nc - 1)
        /\ dirtyCount' = nr
        /\ hasWidePad' = IF nc < 2 THEN FALSE ELSE hasWidePad
        /\ tabStopsLen' = nc
        /\ UNCHANGED <<activeScreen, savedScrollback, savedScrollbackHead, savedEvictedCount, partialRegionGrewScrollback, deleteLineGrewScrollback, clearMutatedAlt, graphemeCount, reverseVideo, decstrViolated>>

RenderFlush ==
    /\ dirtyCount > 0
    /\ dirtyCount' = 0
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount, tabStopsLen, reverseVideo, decstrViolated>>

SoftReset ==
    LET nextScreen == activeScreen
        nextSbLen == scrollbackLen
        nextSbHead == scrollbackHead
        nextEvicted == evictedCount
        nextGraphemes == graphemeCount
    IN
    /\ pendingWrap' = FALSE
    /\ scrollTop' = 0
    /\ scrollBottom' = rows - 1
    /\ reverseVideo' = FALSE
    /\ tabStopsLen' = cols
    /\ dirtyCount' = IF reverseVideo THEN rows ELSE dirtyCount
    /\ decstrViolated' = decstrViolated
        \/ nextScreen /= activeScreen
        \/ nextSbLen /= scrollbackLen
        \/ nextSbHead /= scrollbackHead
        \/ nextEvicted /= evictedCount
        \/ nextGraphemes /= graphemeCount
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, scrollbackLen, scrollbackHead, evictedCount, savedRow, savedCol, savedScrollback, savedScrollbackHead, savedEvictedCount, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, hasWidePad, graphemeCount>>

Reset ==
    /\ activeScreen' = "Normal"
    /\ curRow' = 0
    /\ curCol' = 0
    /\ pendingWrap' = FALSE
    /\ scrollTop' = 0
    /\ scrollBottom' = rows - 1
    /\ scrollbackLen' = 0
    /\ scrollbackHead' = 0
    /\ evictedCount' = 0
    /\ savedRow' = 0
    /\ savedCol' = 0
    /\ savedScrollback' = 0
    /\ savedScrollbackHead' = 0
    /\ savedEvictedCount' = 0
    /\ dirtyCount' = rows
    /\ hasWidePad' = FALSE
    /\ graphemeCount' = 0
    /\ tabStopsLen' = cols
    /\ reverseVideo' = FALSE
    /\ UNCHANGED <<cols, rows, partialRegionGrewScrollback, deleteLineGrewScrollback, evictedRegressed, clearMutatedAlt, decstrViolated>>

SetDefaultColors ==
    /\ UNCHANGED vars

DeviceQuery ==
    /\ UNCHANGED vars

Next ==
    \/ PrintChar
    \/ PrintWideCharWrap
    \/ AttachGrapheme
    \/ LineFeed
    \/ ScrollUp
    \/ DeleteLine
    \/ ClearScrollback
    \/ CarriageReturn
    \/ TabForward
    \/ TabBackward
    \/ ToggleTabStop
    \/ ToggleReverseVideo
    \/ SetScrollRegion
    \/ EnterAltScreen
    \/ ExitAltScreen
    \/ Resize
    \/ RenderFlush
    \/ SoftReset
    \/ Reset
    \/ SetDefaultColors
    \/ DeviceQuery

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ cols \in 1..MaxCols
    /\ rows \in 2..MaxRows
    /\ activeScreen \in {"Normal", "Alt"}
    /\ pendingWrap \in BOOLEAN
    /\ scrollbackHead \in 0..MaxHead
    /\ evictedCount \in 0..MaxEvicted
    /\ savedScrollbackHead \in 0..MaxHead
    /\ savedEvictedCount \in 0..MaxEvicted
    /\ dirtyCount \in 0..rows
    /\ partialRegionGrewScrollback \in BOOLEAN
    /\ deleteLineGrewScrollback \in BOOLEAN
    /\ evictedRegressed \in BOOLEAN
    /\ clearMutatedAlt \in BOOLEAN
    /\ hasWidePad \in BOOLEAN
    /\ graphemeCount \in 0..MaxGraphemes
    /\ tabStopsLen \in 1..MaxCols
    /\ reverseVideo \in BOOLEAN
    /\ decstrViolated \in BOOLEAN

DimensionsPositive ==
    cols >= 1 /\ rows >= 2

DimensionsInBounds ==
    cols >= 1 /\ cols <= MaxCols /\ rows >= 2 /\ rows <= MaxRows

GridAreaBounded ==
    cols * rows <= MaxCols * MaxRows

CursorInBounds ==
    /\ curRow >= 0 /\ curRow < rows
    /\ curCol >= 0 /\ curCol < cols

ScrollRegionValid ==
    /\ scrollTop >= 0
    /\ scrollBottom < rows
    /\ scrollTop < scrollBottom

ScrollbackBounded ==
    /\ scrollbackLen >= 0
    /\ scrollbackLen <= MaxScrollback

RingHeadValid ==
    /\ (MaxScrollback = 0 => scrollbackHead = 0)
    /\ (MaxScrollback > 0 => scrollbackHead >= 0 /\ scrollbackHead < MaxScrollback)
    /\ (scrollbackLen < MaxScrollback => scrollbackHead = 0)

EvictedMonotonic ==
    ~evictedRegressed

AltPreservesNormal ==
    (activeScreen = "Alt") =>
        /\ scrollbackLen = savedScrollback
        /\ scrollbackHead = savedScrollbackHead
        /\ evictedCount = savedEvictedCount

ClearOnAltNeverMutatesScrollback ==
    ~clearMutatedAlt

WidePadRequiresMinWidth ==
    hasWidePad => cols >= 2

PartialRegionNeverGrowsScrollback ==
    ~partialRegionGrewScrollback

DeleteLineNeverGrowsScrollback ==
    ~deleteLineGrewScrollback

GraphemesBounded ==
    /\ graphemeCount >= 0
    /\ graphemeCount <= MaxGraphemes

TabStopsMatchCols ==
    tabStopsLen = cols

SoftResetPreservesScreenAndScrollback ==
    ~decstrViolated

=========================================================================
