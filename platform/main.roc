platform ""
    requires {
        create : U32, U32, U32 -> Terminal,
        reset : Terminal -> Terminal,
        write : Terminal, List(U8) -> Terminal,
        resize : Terminal, U32, U32 -> Terminal,
        render : Terminal, U32, U8 -> (Terminal, List(U8)),
        encode_key : Terminal, List(U8), U8 -> (Terminal, List(U8)),
        encode_paste : Terminal, List(U8) -> (Terminal, List(U8)),
        encode_wheel : Terminal, I32, U32, U32 -> (Terminal, List(U8)),
        take_replies : Terminal -> (Terminal, List(U8)),
        get_title : Terminal -> (Terminal, List(U8)),
        get_text : Terminal, U32, U32, U32, U32 -> (Terminal, List(U8)),
    }
    exposes []
    packages {
        core: "../core/main.roc",
    }
    provides {
        "roc_alloc_bytes": alloc_bytes,
        "roc_free_bytes": free_bytes,
        "roc_create": create_host,
        "roc_destroy": destroy_host,
        "roc_reset": reset_host,
        "roc_write": write_host,
        "roc_resize": resize_host,
        "roc_render": render_host,
        "roc_encode_key": encode_key_host,
        "roc_encode_paste": encode_paste_host,
        "roc_encode_wheel": encode_wheel_host,
        "roc_take_replies": take_replies_host,
        "roc_get_title": get_title_host,
        "roc_get_text": get_text_host,
    }
    targets: {
        inputs_dir: "targets/",
        wasm32: {
            inputs: ["host.o", app],
            exports: [
                "term_create",
                "term_destroy",
                "term_reset",
                "term_alloc_in",
                "term_write",
                "term_resize",
                "term_render",
                "term_encode_key",
                "term_encode_paste",
                "term_encode_wheel",
                "term_take_replies",
                "term_get_title",
                "term_get_text",
                "term_out_ptr",
                "term_out_free",
                "term_live_bytes",
            ],
        },
    }

import core.Terminal

alloc_bytes : U32 -> List(U8)
alloc_bytes = |n| List.repeat(0.U8, n.to_u64())

free_bytes : List(U8) -> U32
free_bytes = |_b| 0

create_host : U32, U32, U32 -> Box(Terminal)
create_host = |cols, rows, sb| Box.box(create(cols, rows, sb))

destroy_host : Box(Terminal) -> U32
destroy_host = |_st| 0

reset_host : Box(Terminal) -> Box(Terminal)
reset_host = |st| Box.box(reset(st.unbox()))

write_host : Box(Terminal), List(U8) -> Box(Terminal)
write_host = |st, bytes| Box.box(write(st.unbox(), bytes))

resize_host : Box(Terminal), U32, U32 -> Box(Terminal)
resize_host = |st, cols, rows| Box.box(resize(st.unbox(), cols, rows))

render_host : Box(Terminal), U32, U8 -> { out : List(U8), state : Box(Terminal) }
render_host = |st, offset, force_full| {
    (next, out) = render(st.unbox(), offset, force_full)
    { out, state: Box.box(next) }
}

encode_key_host : Box(Terminal), List(U8), U8 -> { out : List(U8), state : Box(Terminal) }
encode_key_host = |st, key_utf8, mods| {
    (next, out) = encode_key(st.unbox(), key_utf8, mods)
    { out, state: Box.box(next) }
}

encode_paste_host : Box(Terminal), List(U8) -> { out : List(U8), state : Box(Terminal) }
encode_paste_host = |st, bytes| {
    (next, out) = encode_paste(st.unbox(), bytes)
    { out, state: Box.box(next) }
}

encode_wheel_host : Box(Terminal), I32, U32, U32 -> { out : List(U8), state : Box(Terminal) }
encode_wheel_host = |st, delta, col, row| {
    (next, out) = encode_wheel(st.unbox(), delta, col, row)
    { out, state: Box.box(next) }
}

take_replies_host : Box(Terminal) -> { out : List(U8), state : Box(Terminal) }
take_replies_host = |st| {
    (next, out) = take_replies(st.unbox())
    { out, state: Box.box(next) }
}

get_title_host : Box(Terminal) -> { out : List(U8), state : Box(Terminal) }
get_title_host = |st| {
    (next, out) = get_title(st.unbox())
    { out, state: Box.box(next) }
}

get_text_host : Box(Terminal), U32, U32, U32, U32 -> { out : List(U8), state : Box(Terminal) }
get_text_host = |st, sr, sc, er, ec| {
    (next, out) = get_text(st.unbox(), sr, sc, er, ec)
    { out, state: Box.box(next) }
}
