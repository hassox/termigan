#include <stddef.h>
#include <stdint.h>
#include "targets/wasm32/roc_abi.h"

extern unsigned char __heap_base;

#define BLOCK_FREE_BIT 1u
#define MIN_SPLIT_PAYLOAD 16u

typedef struct BlockHeader {
    uint32_t size_and_flags;
    struct BlockHeader *next;
    struct BlockHeader *prev;
    struct BlockHeader *back;
} BlockHeader;

typedef struct FreeLinks {
    BlockHeader *free_next;
    BlockHeader *free_prev;
} FreeLinks;

_Static_assert(sizeof(BlockHeader) == 16u, "BlockHeader size must be 16 bytes");
_Static_assert((sizeof(BlockHeader) & 15u) == 0u, "BlockHeader size must be 16-byte aligned");
_Static_assert(sizeof(FreeLinks) <= MIN_SPLIT_PAYLOAD, "FreeLinks must fit inside minimum free block payload");

#define NUM_BINS 27u
#define SAME_BIN_SCAN_LIMIT 16u

static BlockHeader *heap_head = NULL;
static BlockHeader *heap_tail = NULL;
static BlockHeader *free_bins[NUM_BINS];
static uint32_t free_bitmap = 0u;
static uint32_t live_bytes = 0u;

static uint32_t block_size(const BlockHeader *blk) {
    return blk->size_and_flags & ~BLOCK_FREE_BIT;
}

static uint32_t block_is_free(const BlockHeader *blk) {
    return (blk->size_and_flags & BLOCK_FREE_BIT) != 0u;
}

static void block_set_size(BlockHeader *blk, uint32_t size, uint32_t is_free) {
    blk->size_and_flags = (size & ~BLOCK_FREE_BIT) | (is_free ? BLOCK_FREE_BIT : 0u);
}

static FreeLinks *block_links(BlockHeader *blk) {
    return (FreeLinks *)((uint8_t *)blk + sizeof(BlockHeader));
}

static uint32_t checked_add_u32(uint32_t a, uint32_t b) {
    if (a > UINT32_MAX - b) {
        __builtin_trap();
    }
    return a + b;
}

static uint32_t checked_mul_u32(uint32_t a, uint32_t b) {
    if (b != 0u && a > UINT32_MAX / b) {
        __builtin_trap();
    }
    return a * b;
}

static uint32_t size_to_bin(uint32_t size) {
    if (size < 64u) {
        return 0u;
    }
    uint32_t msb = 31u - (uint32_t)__builtin_clz(size);
    return msb - 5u;
}

static void free_insert(BlockHeader *blk) {
    uint32_t bin = size_to_bin(block_size(blk));
    BlockHeader *head = free_bins[bin];
    FreeLinks *links = block_links(blk);
    links->free_prev = NULL;
    links->free_next = head;
    if (head != NULL) {
        block_links(head)->free_prev = blk;
    }
    free_bins[bin] = blk;
    free_bitmap |= (1u << bin);
}

static void free_remove(BlockHeader *blk) {
    uint32_t bin = size_to_bin(block_size(blk));
    FreeLinks *links = block_links(blk);
    if (links->free_prev != NULL) {
        block_links(links->free_prev)->free_next = links->free_next;
    } else {
        free_bins[bin] = links->free_next;
        if (links->free_next == NULL) {
            free_bitmap &= ~(1u << bin);
        }
    }
    if (links->free_next != NULL) {
        block_links(links->free_next)->free_prev = links->free_prev;
    }
    links->free_prev = NULL;
    links->free_next = NULL;
}

static void heap_init_if_needed(void) {
    if (heap_head != NULL) {
        return;
    }
    uint32_t start_u32 = checked_add_u32((uint32_t)(uintptr_t)&__heap_base, 15u) & ~15u;
    size_t mem_pages = __builtin_wasm_memory_size(0);
    if (mem_pages > UINT32_MAX / 65536u) {
        __builtin_trap();
    }
    uint32_t mem_bytes = checked_mul_u32((uint32_t)mem_pages, 65536u);
    uint32_t min_end = checked_add_u32(start_u32, (uint32_t)sizeof(BlockHeader) + 64u);
    if (mem_bytes <= min_end) {
        uint32_t target = checked_add_u32(start_u32, 65536u);
        uint32_t need = checked_add_u32(target - mem_bytes, 65535u) / 65536u;
        if (__builtin_wasm_memory_grow(0, need) == (size_t)-1) {
            __builtin_trap();
        }
        mem_pages = __builtin_wasm_memory_size(0);
        if (mem_pages > UINT32_MAX / 65536u) {
            __builtin_trap();
        }
        mem_bytes = checked_mul_u32((uint32_t)mem_pages, 65536u);
    }
    uint32_t hdr_end = checked_add_u32(start_u32, (uint32_t)sizeof(BlockHeader));
    if (mem_bytes <= hdr_end) {
        __builtin_trap();
    }
    BlockHeader *b = (BlockHeader *)(uintptr_t)start_u32;
    block_set_size(b, mem_bytes - hdr_end, 1u);
    b->next = NULL;
    b->prev = NULL;
    b->back = b;
    heap_head = b;
    heap_tail = b;
    free_insert(b);
}

static void heap_grow(uint32_t min_bytes) {
    uint32_t with_hdr = checked_add_u32(min_bytes, (uint32_t)sizeof(BlockHeader));
    uint32_t rounded = checked_add_u32(with_hdr, 65535u);
    uint32_t pages = rounded / 65536u;
    if (pages < 4u) {
        pages = 4u;
    }
    uint32_t added_bytes = checked_mul_u32(pages, 65536u);
    size_t cur_pages = __builtin_wasm_memory_size(0);
    if (cur_pages > UINT32_MAX / 65536u) {
        __builtin_trap();
    }
    uint32_t cur_bytes = checked_mul_u32((uint32_t)cur_pages, 65536u);
    (void)checked_add_u32(cur_bytes, added_bytes);
    size_t prev_pages = __builtin_wasm_memory_grow(0, pages);
    if (prev_pages == (size_t)-1 || prev_pages > UINT32_MAX / 65536u) {
        __builtin_trap();
    }
    uint32_t new_start_u32 = checked_mul_u32((uint32_t)prev_pages, 65536u);
    (void)checked_add_u32(new_start_u32, added_bytes);
    if (heap_tail != NULL && block_is_free(heap_tail)) {
        uint32_t merged_size = checked_add_u32(block_size(heap_tail), added_bytes);
        free_remove(heap_tail);
        block_set_size(heap_tail, merged_size, 1u);
        free_insert(heap_tail);
        return;
    }
    BlockHeader *b = (BlockHeader *)(uintptr_t)new_start_u32;
    block_set_size(b, added_bytes - (uint32_t)sizeof(BlockHeader), 1u);
    b->next = NULL;
    b->prev = heap_tail;
    b->back = b;
    if (heap_tail != NULL) {
        heap_tail->next = b;
    } else {
        heap_head = b;
    }
    heap_tail = b;
    free_insert(b);
}

static BlockHeader *find_free_block(uint32_t total_size) {
    uint32_t start_bin = size_to_bin(total_size);
    BlockHeader *cur = free_bins[start_bin];
    uint32_t steps = 0u;
    while (cur != NULL && steps < SAME_BIN_SCAN_LIMIT) {
        if (block_size(cur) >= total_size) {
            return cur;
        }
        cur = block_links(cur)->free_next;
        steps++;
    }
    if (start_bin + 1u < NUM_BINS) {
        uint32_t higher = free_bitmap & ((uint32_t)0xFFFFFFFFu << (start_bin + 1u));
        if (higher != 0u) {
            uint32_t bin = (uint32_t)__builtin_ctz(higher);
            return free_bins[bin];
        }
    }
    while (cur != NULL) {
        if (block_size(cur) >= total_size) {
            return cur;
        }
        cur = block_links(cur)->free_next;
    }
    return NULL;
}

void *roc_alloc(size_t size, unsigned int alignment) {
    if ((uint64_t)size > (uint64_t)UINT32_MAX) {
        __builtin_trap();
    }
    if (alignment == 0u || (alignment & (alignment - 1u)) != 0u) {
        __builtin_trap();
    }
    uint32_t req = size == 0u ? 1u : (uint32_t)size;
    uint32_t sum = alignment <= 16u
        ? checked_add_u32(req, 15u)
        : checked_add_u32(checked_add_u32(req, (uint32_t)alignment), 15u);
    uint32_t total = sum & ~15u;
    uint32_t split_min = checked_add_u32(total, (uint32_t)sizeof(BlockHeader) + MIN_SPLIT_PAYLOAD);
    heap_init_if_needed();
    BlockHeader *blk = find_free_block(total);
    if (blk == NULL) {
        heap_grow(total);
        blk = find_free_block(total);
        if (blk == NULL) {
            __builtin_trap();
        }
    }
    free_remove(blk);
    uint32_t cur_size = block_size(blk);
    if (cur_size >= split_min) {
        uintptr_t next_addr = (uintptr_t)blk + sizeof(BlockHeader) + total;
        BlockHeader *rem = (BlockHeader *)next_addr;
        block_set_size(rem, cur_size - total - (uint32_t)sizeof(BlockHeader), 1u);
        rem->next = blk->next;
        rem->prev = blk;
        rem->back = rem;
        if (blk->next != NULL) {
            blk->next->prev = rem;
        } else {
            heap_tail = rem;
        }
        cur_size = total;
        blk->next = rem;
        free_insert(rem);
    }
    block_set_size(blk, cur_size, 0u);
    live_bytes = checked_add_u32(live_bytes, cur_size);
    uintptr_t aligned;
    if (alignment <= 16u) {
        aligned = (uintptr_t)blk + sizeof(BlockHeader);
        blk->back = blk;
    } else {
        uintptr_t raw = (uintptr_t)blk + sizeof(BlockHeader) + sizeof(void *);
        aligned = (raw + (uintptr_t)(alignment - 1u)) & ~(uintptr_t)(alignment - 1u);
        ((BlockHeader **)aligned)[-1] = blk;
    }
    return (void *)aligned;
}

void roc_dealloc(void *ptr, unsigned int alignment) {
    (void)alignment;
    if (ptr == NULL) {
        return;
    }
    BlockHeader *blk = ((BlockHeader **)ptr)[-1];
    if (blk == NULL || block_is_free(blk)) {
        return;
    }
    uint32_t sz = block_size(blk);
    if (live_bytes >= sz) {
        live_bytes -= sz;
    } else {
        live_bytes = 0u;
    }
    if (blk->next != NULL && block_is_free(blk->next)) {
        BlockHeader *nxt = blk->next;
        free_remove(nxt);
        sz = checked_add_u32(sz, checked_add_u32((uint32_t)sizeof(BlockHeader), block_size(nxt)));
        blk->next = nxt->next;
        if (nxt->next != NULL) {
            nxt->next->prev = blk;
        } else {
            heap_tail = blk;
        }
    }
    block_set_size(blk, sz, 1u);
    if (blk->prev != NULL && block_is_free(blk->prev)) {
        BlockHeader *prv = blk->prev;
        free_remove(prv);
        uint32_t merged = checked_add_u32(block_size(prv), checked_add_u32((uint32_t)sizeof(BlockHeader), sz));
        block_set_size(prv, merged, 1u);
        prv->next = blk->next;
        if (blk->next != NULL) {
            blk->next->prev = prv;
        } else {
            heap_tail = prv;
        }
        blk = prv;
    }
    free_insert(blk);
}

void *roc_realloc(void *ptr, size_t new_size, unsigned int alignment) {
    if (ptr == NULL) {
        return roc_alloc(new_size, alignment);
    }
    if ((uint64_t)new_size > (uint64_t)UINT32_MAX) {
        __builtin_trap();
    }
    if (alignment == 0u || (alignment & (alignment - 1u)) != 0u) {
        __builtin_trap();
    }
    BlockHeader *blk = ((BlockHeader **)ptr)[-1];
    uintptr_t payload_end = (uintptr_t)blk + sizeof(BlockHeader) + block_size(blk);
    size_t old_avail = (size_t)(payload_end - (uintptr_t)ptr);
    if (new_size <= old_avail) {
        return ptr;
    }
    void *next_ptr = roc_alloc(new_size, alignment);
    size_t copy_len = old_avail < new_size ? old_avail : new_size;
    size_t i = 0u;
    if ((((uintptr_t)next_ptr | (uintptr_t)ptr) & 7u) == 0u) {
        uint64_t *d64 = (uint64_t *)next_ptr;
        const uint64_t *s64 = (const uint64_t *)ptr;
        size_t words = copy_len >> 3u;
        for (size_t w = 0u; w < words; w++) {
            d64[w] = s64[w];
        }
        i = words << 3u;
    }
    uint8_t *dst = (uint8_t *)next_ptr;
    const uint8_t *src = (const uint8_t *)ptr;
    for (; i < copy_len; i++) {
        dst[i] = src[i];
    }
    roc_dealloc(ptr, alignment);
    return next_ptr;
}

void roc_crashed(const char *msg, uint32_t len) {
    (void)msg;
    (void)len;
    __builtin_trap();
}

void roc_dbg(const char *msg, uint32_t len) {
    (void)msg;
    (void)len;
}

#define MAX_HANDLES 64u

static void *handles[MAX_HANDLES];
static RocList staged_in = { NULL, 0u, 0u };
static uint32_t has_staged_in = 0u;
static RocList staged_out = { NULL, 0u, 0u };
static uint32_t has_staged_out = 0u;

static void clear_out(void) {
    if (has_staged_out) {
        roc_free_bytes(&staged_out);
        staged_out.ptr = NULL;
        staged_out.len = 0u;
        staged_out.cap = 0u;
        has_staged_out = 0u;
    }
}

static void clear_in(void) {
    if (has_staged_in) {
        roc_free_bytes(&staged_in);
        staged_in.ptr = NULL;
        staged_in.len = 0u;
        staged_in.cap = 0u;
        has_staged_in = 0u;
    }
}

static uint32_t valid_handle(uint32_t h) {
    return h >= 1u && h <= MAX_HANDLES && handles[h - 1u] != NULL;
}

uint32_t term_create(uint32_t cols, uint32_t rows, uint32_t scrollback_cap) {
    for (uint32_t i = 0u; i < MAX_HANDLES; i++) {
        if (handles[i] == NULL) {
            handles[i] = roc_create(cols, rows, scrollback_cap);
            return i + 1u;
        }
    }
    return 0u;
}

void term_destroy(uint32_t handle) {
    if (!valid_handle(handle)) {
        return;
    }
    void *st = handles[handle - 1u];
    handles[handle - 1u] = NULL;
    roc_destroy(st);
    clear_out();
    clear_in();
}

void term_reset(uint32_t handle) {
    if (!valid_handle(handle)) {
        return;
    }
    handles[handle - 1u] = roc_reset(handles[handle - 1u]);
}

uint32_t term_alloc_in(uint32_t len) {
    clear_in();
    roc_alloc_bytes(&staged_in, len);
    has_staged_in = 1u;
    return (uint32_t)(uintptr_t)staged_in.ptr;
}

static RocList take_staged_in(uint32_t len) {
    if (!has_staged_in) {
        if (len != 0u) {
            __builtin_trap();
        }
        roc_alloc_bytes(&staged_in, 0u);
        has_staged_in = 1u;
    }
    if (len > staged_in.len) {
        __builtin_trap();
    }
    staged_in.len = len;
    RocList arg = staged_in;
    staged_in.ptr = NULL;
    staged_in.len = 0u;
    staged_in.cap = 0u;
    has_staged_in = 0u;
    return arg;
}

void term_write(uint32_t handle, uint32_t len) {
    if (!valid_handle(handle)) {
        clear_in();
        return;
    }
    RocList arg = take_staged_in(len);
    handles[handle - 1u] = roc_write(handles[handle - 1u], &arg);
}

void term_resize(uint32_t handle, uint32_t cols, uint32_t rows) {
    if (!valid_handle(handle)) {
        return;
    }
    handles[handle - 1u] = roc_resize(handles[handle - 1u], cols, rows);
}

void term_set_default_colors(
    uint32_t handle,
    uint32_t fg_r,
    uint32_t fg_g,
    uint32_t fg_b,
    uint32_t bg_r,
    uint32_t bg_g,
    uint32_t bg_b
) {
    if (!valid_handle(handle)) {
        return;
    }
    handles[handle - 1u] = roc_set_default_colors(
        handles[handle - 1u],
        (uint8_t)fg_r,
        (uint8_t)fg_g,
        (uint8_t)fg_b,
        (uint8_t)bg_r,
        (uint8_t)bg_g,
        (uint8_t)bg_b
    );
}

static uint32_t store_result(uint32_t handle, StateAndBytes *res) {
    handles[handle - 1u] = res->state;
    staged_out = res->out;
    has_staged_out = 1u;
    return staged_out.len;
}

typedef struct __attribute__((packed)) {
    uint64_t v;
} UnalignedU64;

typedef struct __attribute__((packed)) {
    uint32_t v;
} UnalignedU32;

static inline void store_u64_le(uint8_t *dst, uint64_t val) {
    ((UnalignedU64 *)dst)->v = val;
}

static inline void store_u32_le(uint8_t *dst, uint32_t val) {
    ((UnalignedU32 *)dst)->v = val;
}

uint32_t term_render(uint32_t handle, uint32_t scroll_offset, uint32_t force_full) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_render(&res, handles[handle - 1u], scroll_offset, force_full ? 1u : 0u);
    handles[handle - 1u] = res.state;
    uint32_t word_len = res.out.len;
    if (word_len < 6u || res.out.ptr == NULL) {
        roc_free_words(&res.out);
        __builtin_trap();
    }
    const uint64_t *words = (const uint64_t *)(const void *)res.out.ptr;
    uint32_t cols = (uint32_t)words[0];
    uint32_t dirty_count = (uint32_t)words[3];
    uint32_t evicted_count = (uint32_t)words[5];
    uint32_t tail_len = (uint32_t)(words[5] >> 32u);
    uint32_t row_stride = checked_add_u32(5u, checked_mul_u32(cols, 16u));
    uint32_t body_bytes = checked_mul_u32(dirty_count, row_stride);
    uint32_t total_bytes = checked_add_u32(checked_add_u32(44u, body_bytes), tail_len);

    roc_alloc_bytes(&staged_out, total_bytes);
    has_staged_out = 1u;
    uint8_t *dst = staged_out.ptr;
    store_u64_le(dst, words[0]);
    store_u64_le(dst + 8u, words[1]);
    store_u64_le(dst + 16u, words[2]);
    store_u64_le(dst + 24u, words[3]);
    store_u64_le(dst + 32u, words[4]);
    store_u32_le(dst + 40u, evicted_count);
    uint8_t *p = dst + 44u;
    uint32_t wi = 6u;
    for (uint32_t r = 0u; r < dirty_count; r++) {
        if (wi >= word_len) {
            roc_free_words(&res.out);
            clear_out();
            __builtin_trap();
        }
        uint64_t meta = words[wi++];
        uint32_t row_idx = (uint32_t)meta;
        uint8_t row_flag = (uint8_t)(meta >> 32u);
        uint32_t trimmed = (uint32_t)(meta >> 40u);
        uint32_t need_words = checked_mul_u32(trimmed, 2u);
        if (trimmed > cols || need_words > word_len - wi) {
            roc_free_words(&res.out);
            clear_out();
            __builtin_trap();
        }
        store_u32_le(p, row_idx);
        p[4] = row_flag;
        p += 5u;
        const uint64_t *src = words + wi;
        for (uint32_t k = 0u; k < need_words; k++) {
            store_u64_le(p, src[k]);
            p += 8u;
        }
        wi += need_words;
        for (uint32_t c = trimmed; c < cols; c++) {
            store_u64_le(p, 0x0000000000000020ULL);
            store_u64_le(p + 8u, 0x0001000000000000ULL);
            p += 16u;
        }
    }
    if (tail_len > 0u) {
        uint32_t tail_words = checked_add_u32(tail_len, 7u) >> 3u;
        if (tail_words > word_len - wi) {
            roc_free_words(&res.out);
            clear_out();
            __builtin_trap();
        }
        const uint8_t *tail_src = (const uint8_t *)(words + wi);
        for (uint32_t i = 0u; i < tail_len; i++) {
            p[i] = tail_src[i];
        }
    }
    roc_free_words(&res.out);
    return total_bytes;
}

uint32_t term_encode_key(uint32_t handle, uint32_t key_len, uint32_t mods) {
    clear_out();
    if (!valid_handle(handle)) {
        clear_in();
        return 0u;
    }
    RocList arg = take_staged_in(key_len);
    StateAndBytes res;
    roc_encode_key(&res, handles[handle - 1u], &arg, (uint8_t)mods);
    return store_result(handle, &res);
}

uint32_t term_encode_paste(uint32_t handle, uint32_t len) {
    clear_out();
    if (!valid_handle(handle)) {
        clear_in();
        return 0u;
    }
    RocList arg = take_staged_in(len);
    StateAndBytes res;
    roc_encode_paste(&res, handles[handle - 1u], &arg);
    return store_result(handle, &res);
}

uint32_t term_encode_wheel(uint32_t handle, int32_t delta, uint32_t col, uint32_t row) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_encode_wheel(&res, handles[handle - 1u], delta, col, row);
    return store_result(handle, &res);
}

uint32_t term_encode_mouse(uint32_t handle, uint32_t button, uint32_t col, uint32_t row, uint32_t event_kind, uint32_t mods) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_encode_mouse(&res, handles[handle - 1u], (uint8_t)button, col, row, (uint8_t)event_kind, (uint8_t)mods);
    return store_result(handle, &res);
}

uint32_t term_take_replies(uint32_t handle) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_take_replies(&res, handles[handle - 1u]);
    return store_result(handle, &res);
}

uint32_t term_get_title(uint32_t handle) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_get_title(&res, handles[handle - 1u]);
    return store_result(handle, &res);
}

uint32_t term_get_text(uint32_t handle, uint32_t sr, uint32_t sc, uint32_t er, uint32_t ec) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_get_text(&res, handles[handle - 1u], sr, sc, er, ec);
    return store_result(handle, &res);
}

uint32_t term_get_hyperlink(uint32_t handle, uint32_t abs_row, uint32_t col) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_get_hyperlink(&res, handles[handle - 1u], abs_row, col);
    return store_result(handle, &res);
}

uint32_t term_take_osc52(uint32_t handle) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_take_osc52(&res, handles[handle - 1u]);
    return store_result(handle, &res);
}

uint32_t term_get_prompt_marks(uint32_t handle) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_get_prompt_marks(&res, handles[handle - 1u]);
    return store_result(handle, &res);
}

uint32_t term_take_prompt_marks(uint32_t handle) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_take_prompt_marks(&res, handles[handle - 1u]);
    return store_result(handle, &res);
}

uint32_t term_find_text(uint32_t handle, uint32_t query_len, uint32_t flags, uint32_t max_matches) {
    clear_out();
    if (!valid_handle(handle)) {
        clear_in();
        return 0u;
    }
    RocList arg = take_staged_in(query_len);
    StateAndBytes res;
    roc_find_text(&res, handles[handle - 1u], &arg, (uint8_t)flags, max_matches);
    return store_result(handle, &res);
}

uint32_t term_out_ptr(void) {
    if (!has_staged_out) {
        return 0u;
    }
    return (uint32_t)(uintptr_t)staged_out.ptr;
}

void term_out_free(void) {
    clear_out();
}

uint32_t term_live_bytes(void) {
    return live_bytes;
}
