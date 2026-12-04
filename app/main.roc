app [
	create,
	encode_key,
	encode_mouse,
	encode_paste,
	encode_wheel,
	find_text,
	get_hyperlink,
	get_prompt_marks,
	get_text,
	get_title,
	render,
	reset,
	resize,
	set_default_colors,
	take_osc52,
	take_prompt_marks,
	take_replies,
	write,
] {
	core: "../core/main.roc",
	pf: platform "../platform/main.roc",
	roc: "0.1.0",
}

import core.FrameCodec
import core.KeyEncoder
import core.Terminal

create : U32, U32, U32 -> Terminal
create = |cols, rows, scrollback_cap| Terminal.init({ cols, rows, scrollback_cap })

reset : Terminal -> Terminal
reset = |term| term.reset()

write : Terminal, List(U8) -> Terminal
write = |term, bytes| term.write(bytes)

resize : Terminal, U32, U32 -> Terminal
resize = |term, cols, rows| term.resize({ cols, rows })

set_default_colors : Terminal, U8, U8, U8, U8, U8, U8 -> Terminal
set_default_colors = |term, fg_r, fg_g, fg_b, bg_r, bg_g, bg_b|
	term.set_default_colors({ fg_r, fg_g, fg_b, bg_r, bg_g, bg_b })

render : Terminal, U32, U8 -> { terminal : Terminal, out : List(U64) }
render = |term, scroll_offset, force_full| {
	mode = if (force_full != 0) FrameCodec.RenderMode.FullFrame else FrameCodec.RenderMode.DirtyOnly
	rendered = term.render_words({ scroll_offset, mode })
	{ terminal: rendered.terminal, out: rendered.words }
}

encode_key : Terminal, List(U8), U8 -> { terminal : Terminal, out : List(U8) }
encode_key = |term, key_utf8, mods| {
	out = match Str.from_utf8(key_utf8) {
		Ok(key) => term.encode_key({ key, mods })
		Err(_) => []
	}
	{ terminal: term, out }
}

encode_paste : Terminal, List(U8) -> { terminal : Terminal, out : List(U8) }
encode_paste = |term, bytes| { terminal: term, out: term.encode_paste(bytes) }

encode_wheel : Terminal, I32, U32, U32 -> { terminal : Terminal, out : List(U8) }
encode_wheel = |term, delta, col, row| { terminal: term, out: term.encode_wheel({ delta, col, row }) }

encode_mouse : Terminal, U8, U32, U32, U8, U8 -> { terminal : Terminal, out : List(U8) }
encode_mouse = |term, button, col, row, event_kind_byte, mods| {
	out = match KeyEncoder.MouseEventKind.from_byte(event_kind_byte) {
		Ok(event_kind) => term.encode_mouse({ button, col, row, event_kind, mods })
		Err(InvalidMouseEventKind) => []
	}
	{ terminal: term, out }
}

take_replies : Terminal -> { terminal : Terminal, out : List(U8) }
take_replies = |term| {
	taken = term.take_replies()
	{ terminal: taken.terminal, out: taken.replies }
}

get_title : Terminal -> { terminal : Terminal, out : List(U8) }
get_title = |term| { terminal: term, out: term.title_bytes() }

get_text : Terminal, U32, U32, U32, U32 -> { terminal : Terminal, out : List(U8) }
get_text = |term, start_row, start_col, end_row, end_col| {
	terminal: term,
	out: term.extract_text({ start_row, start_col, end_row, end_col }),
}

get_hyperlink : Terminal, U32, U32 -> { terminal : Terminal, out : List(U8) }
get_hyperlink = |term, abs_row, col| {
	terminal: term,
	out: term.hyperlink_at({ abs_row, col }),
}

take_osc52 : Terminal -> { terminal : Terminal, out : List(U8) }
take_osc52 = |term| {
	taken = term.take_osc52()
	{ terminal: taken.terminal, out: taken.bytes }
}

get_prompt_marks : Terminal -> { terminal : Terminal, out : List(U8) }
get_prompt_marks = |term| {
	terminal: term,
	out: term.prompt_marks_bytes(),
}

take_prompt_marks : Terminal -> { terminal : Terminal, out : List(U8) }
take_prompt_marks = |term| {
	taken = term.take_prompt_marks()
	{ terminal: taken.terminal, out: taken.bytes }
}

find_text : Terminal, List(U8), U8, U32 -> { terminal : Terminal, out : List(U8) }
find_text = |term, query, flags, max_matches| {
	case_sensitive = U8.bitwise_and(flags, 1) != 0
	{
		terminal: term,
		out: term.find_text({ query, case_sensitive, max_matches }),
	}
}
