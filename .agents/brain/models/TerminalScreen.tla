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
    dirtyCount

vars == <<
    cols, rows, activeScreen, curRow, curCol, pendingWrap,
    scrollTop, scrollBottom, scrollbackLen,
    savedRow, savedCol, savedScrollback, dirtyCount
>>

Min(a, b) == IF a < b THEN a ELSE b

Init ==
    /\ cols = 2
    /\ rows = 2
    /\ activeScreen = "Normal"
    /\ curRow = 0
    /\ curCol = 0
    /\ pendingWrap = FALSE
    /\ scrollTop = 0
    /\ scrollBottom = 1
    /\ scrollbackLen = 0
    /\ savedRow = 0
    /\ savedCol = 0
    /\ savedScrollback = 0
    /\ dirtyCount = 0

PrintChar ==
    LET startRow == IF pendingWrap THEN curRow ELSE curRow
    IN
    IF pendingWrap THEN
        IF curRow = scrollBottom THEN
            /\ scrollbackLen' = IF activeScreen = "Normal" /\ scrollTop = 0 /\ scrollbackLen < MaxScrollback
                                THEN scrollbackLen + 1
                                ELSE scrollbackLen
            /\ curRow' = curRow
            /\ curCol' = IF cols > 1 THEN 1 ELSE 0
            /\ pendingWrap' = (cols = 1)
            /\ dirtyCount' = rows
            /\ UNCHANGED <<cols, rows, activeScreen, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback>>
        ELSE
            /\ curRow' = Min(curRow + 1, rows - 1)
            /\ curCol' = IF cols > 1 THEN 1 ELSE 0
            /\ pendingWrap' = (cols = 1)
            /\ dirtyCount' = rows
            /\ UNCHANGED <<cols, rows, activeScreen, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback>>
    ELSE
        IF curCol + 1 < cols THEN
            /\ curCol' = curCol + 1
            /\ pendingWrap' = FALSE
            /\ dirtyCount' = Min(dirtyCount + 1, rows)
            /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback>>
        ELSE
            /\ curCol' = cols - 1
            /\ pendingWrap' = TRUE
            /\ dirtyCount' = Min(dirtyCount + 1, rows)
            /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback>>

LineFeed ==
    /\ pendingWrap' = FALSE
    /\ IF curRow = scrollBottom THEN
           /\ scrollbackLen' = IF activeScreen = "Normal" /\ scrollTop = 0 /\ scrollbackLen < MaxScrollback
                               THEN scrollbackLen + 1
                               ELSE scrollbackLen
           /\ dirtyCount' = rows
           /\ UNCHANGED curRow
       ELSE
           /\ curRow' = Min(curRow + 1, rows - 1)
           /\ UNCHANGED <<scrollbackLen, dirtyCount>>
    /\ UNCHANGED <<cols, rows, activeScreen, curCol, scrollTop, scrollBottom, savedRow, savedCol, savedScrollback>>

CarriageReturn ==
    /\ curCol' = 0
    /\ pendingWrap' = FALSE
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback, dirtyCount>>

SetScrollRegion ==
    \E t \in 0..(rows - 1), b \in 0..(rows - 1) :
        /\ t < b
        /\ scrollTop' = t
        /\ scrollBottom' = b
        /\ curRow' = 0
        /\ curCol' = 0
        /\ pendingWrap' = FALSE
        /\ UNCHANGED <<cols, rows, activeScreen, scrollbackLen, savedRow, savedCol, savedScrollback, dirtyCount>>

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
    /\ UNCHANGED <<cols, rows, scrollbackLen>>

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
    /\ UNCHANGED <<cols, rows, savedRow, savedCol, savedScrollback>>

Resize ==
    \E nc \in 1..MaxCols, nr \in 2..MaxRows :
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
        /\ UNCHANGED <<activeScreen, savedScrollback>>

RenderFlush ==
    /\ dirtyCount > 0
    /\ dirtyCount' = 0
    /\ UNCHANGED <<cols, rows, activeScreen, curRow, curCol, pendingWrap, scrollTop, scrollBottom, scrollbackLen, savedRow, savedCol, savedScrollback>>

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
    /\ UNCHANGED <<cols, rows>>

Next ==
    \/ PrintChar
    \/ LineFeed
    \/ CarriageReturn
    \/ SetScrollRegion
    \/ EnterAltScreen
    \/ ExitAltScreen
    \/ Resize
    \/ RenderFlush
    \/ Reset

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ cols \in 1..MaxCols
    /\ rows \in 2..MaxRows
    /\ activeScreen \in {"Normal", "Alt"}
    /\ pendingWrap \in BOOLEAN
    /\ dirtyCount \in 0..rows

DimensionsPositive ==
    cols >= 1 /\ rows >= 2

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

=========================================================================
