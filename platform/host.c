#include <stddef.h>
#include <stdint.h>

extern unsigned char __heap_base;

typedef struct BlockHeader {
    uint32_t size;
    uint32_t free;
    struct BlockHeader *next;
    struct BlockHeader *prev;
} BlockHeader;

typedef struct {
    uint8_t *ptr;
    uint32_t len;
    uint32_t cap;
} RocList;

typedef struct {
    RocList out;
    void *state;
} StateAndBytes;

static BlockHeader *heap_head = NULL;
static BlockHeader *heap_tail = NULL;
static uint32_t live_bytes = 0;

static void heap_init_if_needed(void) {
    if (heap_head != NULL) {
        return;
    }
    uintptr_t start = ((uintptr_t)&__heap_base + 15u) & ~(uintptr_t)15u;
    size_t mem_bytes = (size_t)__builtin_wasm_memory_size(0) * 65536u;
    if (mem_bytes <= start + sizeof(BlockHeader) + 64u) {
        size_t need = (start + 65536u - mem_bytes + 65535u) / 65536u;
        if (__builtin_wasm_memory_grow(0, need) == (size_t)-1) {
            __builtin_trap();
        }
        mem_bytes = (size_t)__builtin_wasm_memory_size(0) * 65536u;
    }
    BlockHeader *b = (BlockHeader *)start;
    b->size = (uint32_t)(mem_bytes - start - sizeof(BlockHeader));
    b->free = 1u;
    b->next = NULL;
    b->prev = NULL;
    heap_head = b;
    heap_tail = b;
}

static void heap_grow(uint32_t min_bytes) {
    uint32_t pages = (min_bytes + sizeof(BlockHeader) + 65535u) / 65536u;
    if (pages < 4u) {
        pages = 4u;
    }
    size_t prev_pages = __builtin_wasm_memory_grow(0, pages);
    if (prev_pages == (size_t)-1) {
        __builtin_trap();
    }
    uintptr_t new_start = prev_pages * 65536u;
    uint32_t added_bytes = pages * 65536u;
    if (heap_tail != NULL && heap_tail->free) {
        heap_tail->size += added_bytes;
        return;
    }
    BlockHeader *b = (BlockHeader *)new_start;
    b->size = added_bytes - (uint32_t)sizeof(BlockHeader);
    b->free = 1u;
    b->next = NULL;
    b->prev = heap_tail;
    if (heap_tail != NULL) {
        heap_tail->next = b;
    } else {
        heap_head = b;
    }
    heap_tail = b;
}

static BlockHeader *find_free_block(uint32_t total_size) {
    BlockHeader *cur = heap_head;
    while (cur != NULL) {
        if (cur->free && cur->size >= total_size) {
            return cur;
        }
        cur = cur->next;
    }
    return NULL;
}

void *roc_alloc(size_t size, unsigned int alignment) {
    heap_init_if_needed();
    uint32_t align = alignment < 16u ? 16u : alignment;
    uint32_t req = (uint32_t)(size == 0u ? 1u : size);
    uint32_t total = (req + align + (uint32_t)sizeof(void *) + 15u) & ~15u;
    BlockHeader *blk = find_free_block(total);
    if (blk == NULL) {
        heap_grow(total);
        blk = find_free_block(total);
        if (blk == NULL) {
            __builtin_trap();
        }
    }
    uint32_t split_min = total + (uint32_t)sizeof(BlockHeader) + 32u;
    if (blk->size >= split_min) {
        uintptr_t next_addr = (uintptr_t)blk + sizeof(BlockHeader) + total;
        BlockHeader *rem = (BlockHeader *)next_addr;
        rem->size = blk->size - total - (uint32_t)sizeof(BlockHeader);
        rem->free = 1u;
        rem->next = blk->next;
        rem->prev = blk;
        if (blk->next != NULL) {
            blk->next->prev = rem;
        } else {
            heap_tail = rem;
        }
        blk->size = total;
        blk->next = rem;
    }
    blk->free = 0u;
    live_bytes += blk->size;
    uintptr_t raw = (uintptr_t)blk + sizeof(BlockHeader) + sizeof(void *);
    uintptr_t aligned = (raw + (uintptr_t)(align - 1u)) & ~(uintptr_t)(align - 1u);
    ((BlockHeader **)aligned)[-1] = blk;
    return (void *)aligned;
}

void roc_dealloc(void *ptr, unsigned int alignment) {
    (void)alignment;
    if (ptr == NULL) {
        return;
    }
    BlockHeader *blk = ((BlockHeader **)ptr)[-1];
    if (blk == NULL || blk->free) {
        return;
    }
    blk->free = 1u;
    if (live_bytes >= blk->size) {
        live_bytes -= blk->size;
    } else {
        live_bytes = 0u;
    }
    if (blk->next != NULL && blk->next->free) {
        BlockHeader *nxt = blk->next;
        blk->size += (uint32_t)sizeof(BlockHeader) + nxt->size;
        blk->next = nxt->next;
        if (nxt->next != NULL) {
            nxt->next->prev = blk;
        } else {
            heap_tail = blk;
        }
    }
    if (blk->prev != NULL && blk->prev->free) {
        BlockHeader *prv = blk->prev;
        prv->size += (uint32_t)sizeof(BlockHeader) + blk->size;
        prv->next = blk->next;
        if (blk->next != NULL) {
            blk->next->prev = prv;
        } else {
            heap_tail = prv;
        }
    }
}

void *roc_realloc(void *ptr, size_t new_size, unsigned int alignment) {
    if (ptr == NULL) {
        return roc_alloc(new_size, alignment);
    }
    BlockHeader *blk = ((BlockHeader **)ptr)[-1];
    uintptr_t payload_end = (uintptr_t)blk + sizeof(BlockHeader) + blk->size;
    size_t old_avail = (size_t)(payload_end - (uintptr_t)ptr);
    if (new_size <= old_avail) {
        return ptr;
    }
    void *next_ptr = roc_alloc(new_size, alignment);
    uint8_t *dst = (uint8_t *)next_ptr;
    const uint8_t *src = (const uint8_t *)ptr;
    size_t copy_len = old_avail < new_size ? old_avail : new_size;
    for (size_t i = 0u; i < copy_len; i++) {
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

extern void roc_alloc_bytes(RocList *out, uint32_t n);
extern uint32_t roc_free_bytes(RocList *b);
extern void *roc_create(uint32_t cols, uint32_t rows, uint32_t sb);
extern uint32_t roc_destroy(void *st);
extern void *roc_reset(void *st);
extern void *roc_write(void *st, RocList *bytes);
extern void *roc_resize(void *st, uint32_t cols, uint32_t rows);
extern void roc_render(StateAndBytes *res, void *st, uint32_t offset, uint8_t force_full);
extern void roc_encode_key(StateAndBytes *res, void *st, RocList *key_utf8, uint8_t mods);
extern void roc_encode_paste(StateAndBytes *res, void *st, RocList *bytes);
extern void roc_encode_wheel(StateAndBytes *res, void *st, int32_t delta, uint32_t col, uint32_t row);
extern void roc_encode_mouse(StateAndBytes *res, void *st, uint8_t button, uint32_t col, uint32_t row, uint8_t event_kind, uint8_t mods);
extern void roc_take_replies(StateAndBytes *res, void *st);
extern void roc_get_title(StateAndBytes *res, void *st);
extern void roc_get_text(StateAndBytes *res, void *st, uint32_t sr, uint32_t sc, uint32_t er, uint32_t ec);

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

void term_write(uint32_t handle, uint32_t len) {
    if (!valid_handle(handle)) {
        clear_in();
        return;
    }
    if (!has_staged_in) {
        roc_alloc_bytes(&staged_in, 0u);
        has_staged_in = 1u;
    }
    if (len <= staged_in.len) {
        staged_in.len = len;
    }
    RocList arg = staged_in;
    staged_in.ptr = NULL;
    staged_in.len = 0u;
    staged_in.cap = 0u;
    has_staged_in = 0u;
    handles[handle - 1u] = roc_write(handles[handle - 1u], &arg);
}

void term_resize(uint32_t handle, uint32_t cols, uint32_t rows) {
    if (!valid_handle(handle)) {
        return;
    }
    handles[handle - 1u] = roc_resize(handles[handle - 1u], cols, rows);
}

static uint32_t store_result(uint32_t handle, StateAndBytes *res) {
    handles[handle - 1u] = res->state;
    staged_out = res->out;
    has_staged_out = 1u;
    return staged_out.len;
}

uint32_t term_render(uint32_t handle, uint32_t scroll_offset, uint32_t force_full) {
    clear_out();
    if (!valid_handle(handle)) {
        return 0u;
    }
    StateAndBytes res;
    roc_render(&res, handles[handle - 1u], scroll_offset, force_full ? 1u : 0u);
    return store_result(handle, &res);
}

uint32_t term_encode_key(uint32_t handle, uint32_t key_len, uint32_t mods) {
    clear_out();
    if (!valid_handle(handle)) {
        clear_in();
        return 0u;
    }
    if (!has_staged_in) {
        roc_alloc_bytes(&staged_in, 0u);
        has_staged_in = 1u;
    }
    if (key_len <= staged_in.len) {
        staged_in.len = key_len;
    }
    RocList arg = staged_in;
    staged_in.ptr = NULL;
    staged_in.len = 0u;
    staged_in.cap = 0u;
    has_staged_in = 0u;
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
    if (!has_staged_in) {
        roc_alloc_bytes(&staged_in, 0u);
        has_staged_in = 1u;
    }
    if (len <= staged_in.len) {
        staged_in.len = len;
    }
    RocList arg = staged_in;
    staged_in.ptr = NULL;
    staged_in.len = 0u;
    staged_in.cap = 0u;
    has_staged_in = 0u;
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
