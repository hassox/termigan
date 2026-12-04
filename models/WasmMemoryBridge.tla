------------------------ MODULE WasmMemoryBridge ------------------------
EXTENDS Naturals, Sequences

CONSTANTS Instances, MaxHeapUnits

VARIABLES
    lifecycle,
    liveBox,
    outBufState,
    opCount,
    blocks,
    freeBins,
    freeBitmap,
    liveBytes,
    heapUnits

vars == <<
    lifecycle, liveBox, outBufState, opCount,
    blocks, freeBins, freeBitmap, liveBytes, heapUnits
>>

bridgeVars == <<lifecycle, liveBox, outBufState, opCount>>
allocVars == <<blocks, freeBins, freeBitmap, liveBytes, heapUnits>>

Bins == 0..2

BinOf(s) ==
    IF s <= 1 THEN 0
    ELSE IF s <= 3 THEN 1
    ELSE 2

RemoveIdx(bins, b, idx) ==
    [bins EXCEPT ![b] = @ \ {idx}]

InsertIdx(bins, b, idx) ==
    [bins EXCEPT ![b] = @ \cup {idx}]

ShiftUpAfter(bins, pivot) ==
    [b \in Bins |-> {IF k > pivot THEN k + 1 ELSE k : k \in bins[b]}]

ShiftDownAfter(bins, pivot) ==
    [b \in Bins |-> {IF k > pivot THEN k - 1 ELSE k : k \in bins[b]}]

UpdateBitmapRemove(bm, binsAfter, b) ==
    IF binsAfter[b] = {} THEN bm \ {b} ELSE bm

UpdateBitmapInsert(bm, b) ==
    bm \cup {b}

BlockSizeAt(seq, k) ==
    IF k <= Len(seq) THEN seq[k].size ELSE 0

AllocSizeAt(seq, k) ==
    IF k <= Len(seq) /\ ~seq[k].free THEN seq[k].size ELSE 0

SumAll(seq) ==
    BlockSizeAt(seq, 1) + BlockSizeAt(seq, 2) + BlockSizeAt(seq, 3) + BlockSizeAt(seq, 4)

SumAllocated(seq) ==
    AllocSizeAt(seq, 1) + AllocSizeAt(seq, 2) + AllocSizeAt(seq, 3) + AllocSizeAt(seq, 4)

Init ==
    /\ lifecycle = [i \in Instances |-> "Alive"]
    /\ liveBox = [i \in Instances |-> 1]
    /\ outBufState = [i \in Instances |-> "Empty"]
    /\ opCount = [i \in Instances |-> 0]
    /\ blocks = <<[size |-> 2, free |-> TRUE]>>
    /\ freeBins = [b \in Bins |-> IF b = BinOf(2) THEN {1} ELSE {}]
    /\ freeBitmap = {BinOf(2)}
    /\ liveBytes = 0
    /\ heapUnits = 2

WriteOrResize(i) ==
    /\ lifecycle[i] = "Alive"
    /\ outBufState[i] = "Empty"
    /\ opCount' = [opCount EXCEPT ![i] = IF @ < 3 THEN @ + 1 ELSE 3]
    /\ UNCHANGED <<lifecycle, liveBox, outBufState>>
    /\ UNCHANGED allocVars

ProduceOutput(i) ==
    /\ lifecycle[i] = "Alive"
    /\ outBufState[i] = "Empty"
    /\ outBufState' = [outBufState EXCEPT ![i] = "PendingRead"]
    /\ UNCHANGED <<lifecycle, liveBox, opCount>>
    /\ UNCHANGED allocVars

ReleaseOutput(i) ==
    /\ lifecycle[i] = "Alive"
    /\ outBufState[i] = "PendingRead"
    /\ outBufState' = [outBufState EXCEPT ![i] = "Empty"]
    /\ UNCHANGED <<lifecycle, liveBox, opCount>>
    /\ UNCHANGED allocVars

Dispose(i) ==
    /\ lifecycle[i] = "Alive"
    /\ lifecycle' = [lifecycle EXCEPT ![i] = "Disposed"]
    /\ liveBox' = [liveBox EXCEPT ![i] = 0]
    /\ outBufState' = [outBufState EXCEPT ![i] = "Empty"]
    /\ UNCHANGED opCount
    /\ UNCHANGED allocVars

CallAfterDispose(i) ==
    /\ lifecycle[i] = "Disposed"
    /\ UNCHANGED vars

TakeBlockWhole(req, chosenBin, idx) ==
    LET bins1 == RemoveIdx(freeBins, chosenBin, idx)
        bm1 == UpdateBitmapRemove(freeBitmap, bins1, chosenBin)
    IN /\ blocks[idx].size >= req
       /\ blocks' = [blocks EXCEPT ![idx].free = FALSE]
       /\ freeBins' = bins1
       /\ freeBitmap' = bm1
       /\ liveBytes' = liveBytes + blocks[idx].size
       /\ UNCHANGED heapUnits
       /\ UNCHANGED bridgeVars

TakeBlockSplit(req, chosenBin, idx) ==
    LET remSize == blocks[idx].size - req
        remBin == BinOf(remSize)
        bins1 == RemoveIdx(freeBins, chosenBin, idx)
        bm1 == UpdateBitmapRemove(freeBitmap, bins1, chosenBin)
        binsShifted == ShiftUpAfter(bins1, idx)
        bins2 == InsertIdx(binsShifted, remBin, idx + 1)
        bm2 == UpdateBitmapInsert(bm1, remBin)
    IN /\ blocks[idx].size > req
       /\ blocks' = SubSeq(blocks, 1, idx - 1)
            \o <<[size |-> req, free |-> FALSE], [size |-> remSize, free |-> TRUE]>>
            \o SubSeq(blocks, idx + 1, Len(blocks))
       /\ freeBins' = bins2
       /\ freeBitmap' = bm2
       /\ liveBytes' = liveBytes + req
       /\ UNCHANGED heapUnits
       /\ UNCHANGED bridgeVars

AllocSameBin(req) ==
    LET startBin == BinOf(req)
    IN \E idx \in freeBins[startBin] :
        /\ blocks[idx].size >= req
        /\ (TakeBlockWhole(req, startBin, idx) \/ TakeBlockSplit(req, startBin, idx))

AllocHigherBin(req) ==
    LET startBin == BinOf(req)
        higher == {b \in freeBitmap : b > startBin}
    IN /\ higher # {}
       /\ LET hb == CHOOSE b \in higher : \A c \in higher : b <= c
          IN \E idx \in freeBins[hb] :
                TakeBlockWhole(req, hb, idx) \/ TakeBlockSplit(req, hb, idx)

HeapGrow ==
    /\ heapUnits + 2 <= MaxHeapUnits
    /\ LET tail == Len(blocks)
       IN IF blocks[tail].free
          THEN LET oldBin == BinOf(blocks[tail].size)
                   newSize == blocks[tail].size + 2
                   newBin == BinOf(newSize)
                   bins1 == RemoveIdx(freeBins, oldBin, tail)
                   bm1 == UpdateBitmapRemove(freeBitmap, bins1, oldBin)
                   bins2 == InsertIdx(bins1, newBin, tail)
                   bm2 == UpdateBitmapInsert(bm1, newBin)
               IN /\ blocks' = [blocks EXCEPT ![tail].size = newSize]
                  /\ freeBins' = bins2
                  /\ freeBitmap' = bm2
          ELSE LET newBin == BinOf(2)
               IN /\ blocks' = Append(blocks, [size |-> 2, free |-> TRUE])
                  /\ freeBins' = InsertIdx(freeBins, newBin, tail + 1)
                  /\ freeBitmap' = UpdateBitmapInsert(freeBitmap, newBin)
    /\ heapUnits' = heapUnits + 2
    /\ UNCHANGED liveBytes
    /\ UNCHANGED bridgeVars

Dealloc(idx) ==
    /\ idx \in 1..Len(blocks)
    /\ ~blocks[idx].free
    /\ LET hasNextFree == idx < Len(blocks) /\ blocks[idx + 1].free
           hasPrevFree == idx > 1 /\ blocks[idx - 1].free
           nxtBin == IF hasNextFree THEN BinOf(blocks[idx + 1].size) ELSE 0
           binsAfterNxt == IF hasNextFree
                           THEN ShiftDownAfter(RemoveIdx(freeBins, nxtBin, idx + 1), idx + 1)
                           ELSE freeBins
           bmAfterNxt == IF hasNextFree
                         THEN UpdateBitmapRemove(freeBitmap, RemoveIdx(freeBins, nxtBin, idx + 1), nxtBin)
                         ELSE freeBitmap
           sizeAfterNxt == IF hasNextFree
                           THEN blocks[idx].size + blocks[idx + 1].size
                           ELSE blocks[idx].size
           blocksAfterNxt == IF hasNextFree
                             THEN SubSeq(blocks, 1, idx - 1)
                                  \o <<[size |-> sizeAfterNxt, free |-> TRUE]>>
                                  \o SubSeq(blocks, idx + 2, Len(blocks))
                             ELSE [blocks EXCEPT ![idx].free = TRUE]
           prvBin == IF hasPrevFree THEN BinOf(blocksAfterNxt[idx - 1].size) ELSE 0
           binsAfterPrvRaw == IF hasPrevFree
                              THEN RemoveIdx(binsAfterNxt, prvBin, idx - 1)
                              ELSE binsAfterNxt
           binsAfterPrv == IF hasPrevFree
                           THEN ShiftDownAfter(binsAfterPrvRaw, idx)
                           ELSE binsAfterNxt
           bmAfterPrv == IF hasPrevFree
                         THEN UpdateBitmapRemove(bmAfterNxt, binsAfterPrvRaw, prvBin)
                         ELSE bmAfterNxt
           finalSize == IF hasPrevFree
                        THEN blocksAfterNxt[idx - 1].size + sizeAfterNxt
                        ELSE sizeAfterNxt
           finalIdx == IF hasPrevFree THEN idx - 1 ELSE idx
           finalBlocks == IF hasPrevFree
                          THEN SubSeq(blocksAfterNxt, 1, idx - 2)
                               \o <<[size |-> finalSize, free |-> TRUE]>>
                               \o SubSeq(blocksAfterNxt, idx + 1, Len(blocksAfterNxt))
                          ELSE blocksAfterNxt
           finalBin == BinOf(finalSize)
       IN /\ blocks' = finalBlocks
          /\ freeBins' = InsertIdx(binsAfterPrv, finalBin, finalIdx)
          /\ freeBitmap' = UpdateBitmapInsert(bmAfterPrv, finalBin)
          /\ liveBytes' = liveBytes - blocks[idx].size
          /\ UNCHANGED heapUnits
          /\ UNCHANGED bridgeVars

AllocOverflow ==
    UNCHANGED vars

Next ==
    \/ \E i \in Instances :
        \/ WriteOrResize(i)
        \/ ProduceOutput(i)
        \/ ReleaseOutput(i)
        \/ Dispose(i)
        \/ CallAfterDispose(i)
    \/ \E req \in 1..MaxHeapUnits :
        \/ AllocSameBin(req)
        \/ AllocHigherBin(req)
    \/ HeapGrow
    \/ \E idx \in 1..Len(blocks) : Dealloc(idx)
    \/ AllocOverflow

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ \A i \in Instances : lifecycle[i] \in {"Alive", "Disposed"}
    /\ \A i \in Instances : liveBox[i] \in {0, 1}
    /\ \A i \in Instances : outBufState[i] \in {"Empty", "PendingRead"}
    /\ \A i \in Instances : opCount[i] \in 0..3
    /\ Len(blocks) \in 1..MaxHeapUnits
    /\ \A k \in 1..Len(blocks) : blocks[k].size \in 1..MaxHeapUnits /\ blocks[k].free \in BOOLEAN
    /\ \A b \in Bins : freeBins[b] \subseteq (1..Len(blocks))
    /\ freeBitmap \subseteq Bins
    /\ liveBytes \in 0..MaxHeapUnits
    /\ heapUnits \in 1..MaxHeapUnits

LiveBoxCountMatchesLifecycle ==
    \A i \in Instances :
        (lifecycle[i] = "Alive" => liveBox[i] = 1) /\
        (lifecycle[i] = "Disposed" => liveBox[i] = 0)

NoLeakedOutputAfterDispose ==
    \A i \in Instances :
        (lifecycle[i] = "Disposed") => (outBufState[i] = "Empty")

NoAdjacentFreeBlocks ==
    \A k \in 1..(Len(blocks) - 1) : ~(blocks[k].free /\ blocks[k + 1].free)

FreeBinsExact ==
    /\ \A b \in Bins : \A k \in freeBins[b] :
        k \in 1..Len(blocks) /\ blocks[k].free /\ BinOf(blocks[k].size) = b
    /\ \A k \in 1..Len(blocks) :
        blocks[k].free => k \in freeBins[BinOf(blocks[k].size)]

FreeBitmapMatchesBins ==
    \A b \in Bins : (b \in freeBitmap) <=> (freeBins[b] # {})

HigherBinGuaranteesFit ==
    \A req \in 1..MaxHeapUnits :
        \A b \in freeBitmap :
            b > BinOf(req) => \A k \in freeBins[b] : blocks[k].size >= req

HeapConservation ==
    SumAll(blocks) = heapUnits

LiveBytesMatchesAllocated ==
    liveBytes = SumAllocated(blocks)

AllFreeImpliesSingleBlockAndZeroLive ==
    (\A k \in 1..Len(blocks) : blocks[k].free) => (Len(blocks) = 1 /\ liveBytes = 0)

=========================================================================
