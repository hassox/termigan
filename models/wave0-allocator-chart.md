# State chart: Gateway G3 Allocator (Wave 0 / T10)

## Block states

Each physical block in WASM linear memory is in one of two states:

- `Free`: `blk->free == 1`, linked in `free_bins[size_to_bin(blk->size)]`, with bit `size_to_bin(blk->size)` set in `free_bitmap`. Neither `blk->prev` nor `blk->next` is `Free`.
- `Allocated`: `blk->free == 0`, absent from every list in `free_bins` (`free_prev == NULL`, `free_next == NULL`). Its `size` is included in `live_bytes`.
- `Absorbed`: transiently removed when merged into an adjacent `Free` block during `roc_dealloc`. It is unlinked from both `free_bins` and the physical `prev`/`next` list.

## State diagram

```mermaid
stateDiagram-v2
    [*] --> Free : heap_init_if_needed or heap_grow (new block)
    Free --> Free : heap_grow extends free tail (remove old bin, grow size, insert new bin)
    Free --> Allocated : roc_alloc (remove from bin, optional split inserts remainder into Free)
    Allocated --> Free : roc_dealloc with no free neighbors (insert into bin)
    Allocated --> Free : roc_dealloc merges with free prev and/or next (remove neighbor bins, merge, insert merged block)
    Free --> Absorbed : neighbor roc_dealloc absorbs block (remove from bin and physical list)
    Absorbed --> [*]
```

## Overflow trap transitions

```text
roc_alloc(size, alignment):
  invalid size (> UINT32_MAX) or invalid alignment (0 or non-power-of-two) -> __builtin_trap() (no state change)
  checked_add_u32 overflow in req + align + sizeof(void *) + 15u           -> __builtin_trap() (no state change)
  checked_add_u32 overflow in total + sizeof(BlockHeader) + 32u            -> __builtin_trap() (no state change)

heap_grow(min_bytes):
  checked_add_u32 overflow in min_bytes + sizeof(BlockHeader) + 65535u     -> __builtin_trap() (no memory.grow)
  checked_mul_u32 overflow in pages * 65536u                               -> __builtin_trap() (no memory.grow)
  memory.grow returns -1 or address addition overflows uint32_t            -> __builtin_trap()
```

## Bin indexing (`NUM_BINS = 27`)

- Bin `0`: `size < 64`
- Bin `k` (`1 <= k <= 26`): `2^(k + 5) <= size < 2^(k + 6)` (`k = (31 - clz(size)) - 5`)
- For every `req` with `start_bin = size_to_bin(req)` and every `b > start_bin`, every block in `free_bins[b]` satisfies `block->size >= 2^(b + 5) >= 2^(start_bin + 6) > req`.

## Invariants checked in `models/WasmMemoryBridge.tla`

- `NoAdjacentFreeBlocks`: no two adjacent physical blocks are both free.
- `FreeBinsExact`: a block index belongs to `freeBins[b]` if and only if that block is free and `BinOf(block.size) = b`.
- `FreeBitmapMatchesBins`: `b \in freeBitmap` if and only if `freeBins[b]` is non-empty.
- `HigherBinGuaranteesFit`: every block in a non-empty bin `b > BinOf(req)` has `size >= req`.
- `HeapConservation`: the sum of all physical block sizes equals `heapUnits`.
- `LiveBytesMatchesAllocated`: `liveBytes` equals the sum of sizes of all allocated blocks.
- `AllFreeImpliesSingleBlockAndZeroLive`: when all blocks are free, `Len(blocks) = 1` and `liveBytes = 0`.
