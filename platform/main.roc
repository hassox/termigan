platform ""
	requires {
		create : U32, U32, U32 -> Terminal,
		encode_key : Terminal, List(U8), U8 -> { terminal : Terminal, out : List(U8) },
		encode_mouse : Terminal, U8, U32, U32, U8, U8 -> { terminal : Terminal, out : List(U8) },
		encode_paste : Terminal, List(U8) -> { terminal : Terminal, out : List(U8) },
		encode_wheel : Terminal, I32, U32, U32 -> { terminal : Terminal, out : List(U8) },
		find_text : Terminal, List(U8), U8, U32 -> { terminal : Terminal, out : List(U8) },
		get_hyperlink : Terminal, U32, U32 -> { terminal : Terminal, out : List(U8) },
		get_prompt_marks : Terminal -> { terminal : Terminal, out : List(U8) },
		get_text : Terminal, U32, U32, U32, U32 -> { terminal : Terminal, out : List(U8) },
		get_title : Terminal -> { terminal : Terminal, out : List(U8) },
		render : Terminal, U32, U8 -> { terminal : Terminal, out : List(U64) },
		reset : Terminal -> Terminal,
		resize : Terminal, U32, U32 -> Terminal,
		set_default_colors : Terminal, U8, U8, U8, U8, U8, U8 -> Terminal,
		take_osc52 : Terminal -> { terminal : Terminal, out : List(U8) },
		take_prompt_marks : Terminal -> { terminal : Terminal, out : List(U8) },
		take_replies : Terminal -> { terminal : Terminal, out : List(U8) },
		write : Terminal, List(U8) -> Terminal
	}
	exposes []
	packages {
		core: "../core/main.roc",
	}
	provides {
		"roc_alloc_bytes": alloc_bytes,
		"roc_create": create_host,
		"roc_destroy": destroy_host,
		"roc_encode_key": encode_key_host,
		"roc_encode_mouse": encode_mouse_host,
		"roc_encode_paste": encode_paste_host,
		"roc_encode_wheel": encode_wheel_host,
		"roc_find_text": find_text_host,
		"roc_free_bytes": free_bytes,
		"roc_free_words": free_words,
		"roc_get_hyperlink": get_hyperlink_host,
		"roc_get_prompt_marks": get_prompt_marks_host,
		"roc_get_text": get_text_host,
		"roc_get_title": get_title_host,
		"roc_render": render_host,
		"roc_reset": reset_host,
		"roc_resize": resize_host,
		"roc_set_default_colors": set_default_colors_host,
		"roc_take_osc52": take_osc52_host,
		"roc_take_prompt_marks": take_prompt_marks_host,
		"roc_take_replies": take_replies_host,
		"roc_write": write_host,
	}
	targets: {
		inputs_dir: "targets/",
		wasm32: {
			inputs: ["host.o", app],
			exports: ["term_create", "term_destroy", "term_reset", "term_alloc_in", "term_write", "term_resize", "term_set_default_colors", "term_render", "term_encode_key", "term_encode_mouse", "term_encode_paste", "term_encode_wheel", "term_take_replies", "term_get_title", "term_get_text", "term_get_hyperlink", "term_take_osc52", "term_get_prompt_marks", "term_take_prompt_marks", "term_find_text", "term_out_ptr", "term_out_free", "term_live_bytes"],
		},
	}

import core.Terminal

alloc_bytes : U32 -> List(U8)
alloc_bytes = |n| List.repeat(0.U8, n.to_u64())

free_bytes : List(U8) -> U32
free_bytes = |_bytes| 0

free_words : List(U64) -> U32
free_words = |_words| 0

create_host : U32, U32, U32 -> Box(Terminal)
create_host = |cols, rows, scrollback_cap| Box.box(create(cols, rows, scrollback_cap))

destroy_host : Box(Terminal) -> U32
destroy_host = |_state| 0

reset_host : Box(Terminal) -> Box(Terminal)
reset_host = |state| Box.box(reset(state.unbox()))

write_host : Box(Terminal), List(U8) -> Box(Terminal)
write_host = |state, bytes| Box.box(write(state.unbox(), bytes))

resize_host : Box(Terminal), U32, U32 -> Box(Terminal)
resize_host = |state, cols, rows| Box.box(resize(state.unbox(), cols, rows))

set_default_colors_host : Box(Terminal), U8, U8, U8, U8, U8, U8 -> Box(Terminal)
set_default_colors_host = |state, fg_r, fg_g, fg_b, bg_r, bg_g, bg_b|
	Box.box(set_default_colors(state.unbox(), fg_r, fg_g, fg_b, bg_r, bg_g, bg_b))

render_host : Box(Terminal), U32, U8 -> { out : List(U64), state : Box(Terminal) }
render_host = |state, offset, force_full| {
	res = render(state.unbox(), offset, force_full)
	{ out: res.out, state: Box.box(res.terminal) }
}

encode_key_host : Box(Terminal), List(U8), U8 -> { out : List(U8), state : Box(Terminal) }
encode_key_host = |state, key_utf8, mods| {
	res = encode_key(state.unbox(), key_utf8, mods)
	{ out: res.out, state: Box.box(res.terminal) }
}

encode_paste_host : Box(Terminal), List(U8) -> { out : List(U8), state : Box(Terminal) }
encode_paste_host = |state, bytes| {
	res = encode_paste(state.unbox(), bytes)
	{ out: res.out, state: Box.box(res.terminal) }
}

encode_wheel_host : Box(Terminal), I32, U32, U32 -> { out : List(U8), state : Box(Terminal) }
encode_wheel_host = |state, delta, col, row| {
	res = encode_wheel(state.unbox(), delta, col, row)
	{ out: res.out, state: Box.box(res.terminal) }
}

encode_mouse_host : Box(Terminal), U8, U32, U32, U8, U8 -> { out : List(U8), state : Box(Terminal) }
encode_mouse_host = |state, button, col, row, event_kind, mods| {
	res = encode_mouse(state.unbox(), button, col, row, event_kind, mods)
	{ out: res.out, state: Box.box(res.terminal) }
}

take_replies_host : Box(Terminal) -> { out : List(U8), state : Box(Terminal) }
take_replies_host = |state| {
	res = take_replies(state.unbox())
	{ out: res.out, state: Box.box(res.terminal) }
}

get_title_host : Box(Terminal) -> { out : List(U8), state : Box(Terminal) }
get_title_host = |state| {
	res = get_title(state.unbox())
	{ out: res.out, state: Box.box(res.terminal) }
}

get_text_host : Box(Terminal), U32, U32, U32, U32 -> { out : List(U8), state : Box(Terminal) }
get_text_host = |state, start_row, start_col, end_row, end_col| {
	res = get_text(state.unbox(), start_row, start_col, end_row, end_col)
	{ out: res.out, state: Box.box(res.terminal) }
}

get_hyperlink_host : Box(Terminal), U32, U32 -> { out : List(U8), state : Box(Terminal) }
get_hyperlink_host = |state, abs_row, col| {
	res = get_hyperlink(state.unbox(), abs_row, col)
	{ out: res.out, state: Box.box(res.terminal) }
}

take_osc52_host : Box(Terminal) -> { out : List(U8), state : Box(Terminal) }
take_osc52_host = |state| {
	res = take_osc52(state.unbox())
	{ out: res.out, state: Box.box(res.terminal) }
}

get_prompt_marks_host : Box(Terminal) -> { out : List(U8), state : Box(Terminal) }
get_prompt_marks_host = |state| {
	res = get_prompt_marks(state.unbox())
	{ out: res.out, state: Box.box(res.terminal) }
}

take_prompt_marks_host : Box(Terminal) -> { out : List(U8), state : Box(Terminal) }
take_prompt_marks_host = |state| {
	res = take_prompt_marks(state.unbox())
	{ out: res.out, state: Box.box(res.terminal) }
}

find_text_host : Box(Terminal), List(U8), U8, U32 -> { out : List(U8), state : Box(Terminal) }
find_text_host = |state, query, flags, max_matches| {
	res = find_text(state.unbox(), query, flags, max_matches)
	{ out: res.out, state: Box.box(res.terminal) }
}
