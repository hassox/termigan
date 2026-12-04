------------------------- MODULE TerminalScreen -------------------------
EXTENDS Naturals

CONSTANTS MaxCols, MaxRows, MaxScrollback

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
    savedRow,
    savedCol,
    savedScrollback,
    dirtyCount,
    partialRegionGrewScrollback,
    deleteLineGrewScrollback

vars == <<
    cols, rows, activeScreen, curRow, curCol, pendingWrap,
    scrollTop, scrollBottom, scrollbackLen,
    savedRow, savedCol, savedScrollback, dirtyCount,
    partialRegionGrewScrollback, deleteLineGrewScrollback
>>

Min(a, b) == IF a < b THEN a ELSE b

Clamp(v, lo, hi) == IF v < lo THEN lo ELSE IF v > hi THEN hi ELSE v

IsFullHeightScroll(top, bottom) ==
    top = 0 /\ bottom = rows - 1 /\ scrollTop = 0

ScrollRegionUpLen(policy, top, bottom, count) ==
    IF policy = "EvictToScrollback"
       /\ activeScreen = "Normal"
       /\ IsFullHeightScroll(top, bottom)
       /\ MaxScrollback > 0
    THEN Min(scrollbackLen + Min(count, bottom - top + 1), MaxScrollback)
    ELSE scrollbackLen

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
        /\ savedRow = 0
        /\ savedCol = 0
        /\ savedScrollback = 0
        /\ dirtyCount = 0
        /\ partialRegionGrewScrollback = FALSE
        /\ deleteLineGrewScrollback = FALSE

PrintChar ==
    IF pendingWrap THEN
        IF curRow = scrollBottom THEN
            LET nextSb == ScrollRegionUpLen("EvictToScrollback", scrollTop, scrollBottom, 1)
            IN
            /\ scrollbackLen' = nextSb
            /\ partialRegionGrewScrollback' = partialRegionGrewScrollback
                \/ ((~IsFullHeightScroll(scrollTop, scrollBottom)) /\ nextSb > scrollbackLen)
            /\ curRow' = curRow
            /\ curCol' = IF cols > 1 THEN 1 ELSE 0
            /\ pendingWrap' = (cols = 1)
            /\ dirtyCount' = rows
            /\ UNCHANGED <<cols, rows, activeScreen, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback, deleteLineGrewScrollback>>
        ELSE
            /\ curRow' = Min(curRow + 1, rows - 1)
            /\ curCol' = IF cols > 1 THEN 1 ELSE 0
            /\ pendingWrap' = (cols = 1)
            /\ dirtyCount' = rows
            /\ UNCHANGED <<cols, rows, activeScreen, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback, partialRegionGrewScrollback, deleteLineGrewScrollback>>
    ELSE
        IF curCol + 1 < cols THEN
            /\ curCol' = curCol + 1
            /\ pendingWrap' = FALSE
            /\ dirtyCount' = Min(dirtyCount + 1, rows)
            /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback, partialRegionGrewScrollback, deleteLineGrewScrollback>>
        ELSE
            /\ curCol' = cols - 1
            /\ pendingWrap' = TRUE
            /\ dirtyCount' = Min(dirtyCount + 1, rows)
            /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback, partialRegionGrewScrollback, deleteLineGrewScrollback>>

LineFeed ==
    /\ pendingWrap' = FALSE
    /\ IF curRow = scrollBottom THEN
           LET nextSb == ScrollRegionUpLen("EvictToScrollback", scrollTop, scrollBottom, 1)
           IN
           /\ scrollbackLen' = nextSb
           /\ partialRegionGrewScrollback' = partialRegionGrewScrollback
               \/ ((~IsFullHeightScroll(scrollTop, scrollBottom)) /\ nextSb > scrollbackLen)
           /\ dirtyCount' = rows
           /\ UNCHANGED curRow
       ELSE
           /\ curRow' = Min(curRow + 1, rows - 1)
           /\ UNCHANGED <<scrollbackLen, dirtyCount, partialRegionGrewScrollback>>
    /\ UNCHANGED <<cols, rows, activeScreen, curCol, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback, deleteLineGrewScrollback>>

ScrollUp ==
    \E count \in 1..rows :
        LET nextSb == ScrollRegionUpLen("EvictToScrollback", scrollTop, scrollBottom, count)
        IN
        /\ scrollbackLen' = nextSb
        /\ partialRegionGrewScrollback' = partialRegionGrewScrollback
            \/ ((~IsFullHeightScroll(scrollTop, scrollBottom)) /\ nextSb > scrollbackLen)
        /\ dirtyCount' = rows
        /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback, deleteLineGrewScrollback>>

DeleteLine ==
    /\ curRow >= scrollTop
    /\ curRow <= scrollBottom
    /\ \E count \in 1..rows :
           LET nextSb == ScrollRegionUpLen("DiscardEvicted", curRow, scrollBottom, count)
           IN
           /\ scrollbackLen' = nextSb
           /\ deleteLineGrewScrollback' = deleteLineGrewScrollback \/ (nextSb > scrollbackLen)
           /\ dirtyCount' = rows
           /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback, partialRegionGrewScrollback>>

CarriageReturn ==
    /\ curCol' = 0
    /\ pendingWrap' = FALSE
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback, dirtyCount, partialRegionGrewScrollback, deleteLineGrewScrollback>>

SetScrollRegion ==
    \E t \in 0..(rows - 1), b \in 0..(rows - 1) :
        /\ t < b
        /\ scrollTop' = t
        /\ scrollBottom' = b
        /\ curRow' = 0
        /\ curCol' = 0
        /\ pendingWrap' = FALSE
        /\ UNCHANGED <<cols, rows, activeScreen, scrollbackLen, savedRow, savedCol, savedScrollback, dirtyCount, partialRegionGrewScrollback, deleteLineGrewScrollback>>

EnterAltScreen ==
    /\ activeScreen = "Normal"
    /\ activeScreen' = "Alt"
    /\ savedRow' = curRow
    /\ savedCol' = curCol
    /\ savedScrollback' = scrollbackLen
    /\ curRow' = 0
    /\ curCol' = 0
    /\ pendingWrap' = FALSE
    /\ scrollTop' = 0
    /\ scrollBottom' = rows - 1
    /\ dirtyCount' = rows
    /\ UNCHANGED <<cols, rows, scrollbackLen, partialRegionGrewScrollback, deleteLineGrewScrollback>>

ExitAltScreen ==
    /\ activeScreen = "Alt"
    /\ activeScreen' = "Normal"
    /\ curRow' = Min(savedRow, rows - 1)
    /\ curCol' = Min(savedCol, cols - 1)
    /\ pendingWrap' = FALSE
    /\ scrollTop' = 0
    /\ scrollBottom' = rows - 1
    /\ scrollbackLen' = savedScrollback
    /\ dirtyCount' = rows
    /\ UNCHANGED <<cols, rows, savedRow, savedCol, savedScrollback, partialRegionGrewScrollback, deleteLineGrewScrollback>>

Resize ==
    \E rc \in 0..(MaxCols + 1), rr \in 0..(MaxRows + 1) :
        LET nc == Clamp(rc, 1, MaxCols)
            nr == Clamp(rr, 2, MaxRows)
        IN
        /\ (nc /= cols \/ nr /= rows)
        /\ cols' = nc
        /\ rows' = nr
        /\ curRow' = Min(curRow, nr - 1)
        /\ curCol' = Min(curCol, nc - 1)
        /\ pendingWrap' = FALSE
        /\ scrollTop' = 0
        /\ scrollBottom' = nr - 1
        /\ scrollbackLen' = IF activeScreen = "Normal" /\ nr < rows
                            THEN Min(scrollbackLen + (rows - nr), MaxScrollback)
                            ELSE scrollbackLen
        /\ savedRow' = Min(savedRow, nr - 1)
        /\ savedCol' = Min(savedCol, nc - 1)
        /\ dirtyCount' = nr
        /\ UNCHANGED <<activeScreen, savedScrollback, partialRegionGrewScrollback, deleteLineGrewScrollback>>

RenderFlush ==
    /\ dirtyCount > 0
    /\ dirtyCount' = 0
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback, partialRegionGrewScrollback, deleteLineGrewScrollback>>

Reset ==
    /\ activeScreen' = "Normal"
    /\ curRow' = 0
    /\ curCol' = 0
    /\ pendingWrap' = FALSE
    /\ scrollTop' = 0
    /\ scrollBottom' = rows - 1
    /\ scrollbackLen' = 0
    /\ savedRow' = 0
    /\ savedCol' = 0
    /\ savedScrollback' = 0
    /\ dirtyCount' = rows
    /\ UNCHANGED <<cols, rows, partialRegionGrewScrollback, deleteLineGrewScrollback>>

SetDefaultColors ==
    /\ UNCHANGED vars

DeviceQuery ==
    /\ UNCHANGED vars

Next ==
    \/ PrintChar
    \/ LineFeed
    \/ ScrollUp
    \/ DeleteLine
    \/ CarriageReturn
    \/ SetScrollRegion
    \/ EnterAltScreen
    \/ ExitAltScreen
    \/ Resize
    \/ RenderFlush
    \/ Reset
    \/ SetDefaultColors
    \/ DeviceQuery

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ cols \in 1..MaxCols
    /\ rows \in 2..MaxRows
    /\ activeScreen \in {"Normal", "Alt"}
    /\ pendingWrap \in BOOLEAN
    /\ dirtyCount \in 0..rows
    /\ partialRegionGrewScrollback \in BOOLEAN
    /\ deleteLineGrewScrollback \in BOOLEAN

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

AltPreservesNormal ==
    (activeScreen = "Alt") => (scrollbackLen = savedScrollback)

PartialRegionNeverGrowsScrollback ==
    ~partialRegionGrewScrollback

DeleteLineNeverGrowsScrollback ==
    ~deleteLineGrewScrollback

=========================================================================
