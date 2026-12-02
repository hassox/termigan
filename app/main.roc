app [
	create,
	encode_key,
	encode_mouse,
	encode_paste,
	encode_wheel,
	get_text,
	get_title,
	render,
	reset,
	resize,
	take_replies,
	write,
] {
	core: "../core/main.roc",
	pf: platform "../platform/main.roc",
}

import core.Terminal

create : U32, U32, U32 -> Terminal
create = |cols, rows, sb| Terminal.init(cols, rows, sb)

reset : Terminal -> Terminal
reset = |t| t.reset()

write : Terminal, List(U8) -> Terminal
write = |t, bytes| t.write(bytes)

resize : Terminal, U32, U32 -> Terminal
resize = |t, cols, rows| t.resize(cols, rows)

render : Terminal, U32, U8 -> (Terminal, List(U8))
render = |t, offset, force_full| t.render(offset, force_full != 0)

encode_key : Terminal, List(U8), U8 -> (Terminal, List(U8))
encode_key = |t, key_utf8, mods| {
	key = Str.from_utf8(key_utf8) ?? ""
	(t, t.encode_key(key, mods))
}

encode_paste : Terminal, List(U8) -> (Terminal, List(U8))
encode_paste = |t, bytes| (t, t.encode_paste(bytes))

encode_wheel : Terminal, I32, U32, U32 -> (Terminal, List(U8))
encode_wheel = |t, delta, col, row| (t, t.encode_wheel(delta, col, row))

encode_mouse : Terminal, U8, U32, U32, U8, U8 -> (Terminal, List(U8))
encode_mouse = |t, button, col, row, event_kind, mods| (t, t.encode_mouse(button, col, row, event_kind, mods))

take_replies : Terminal -> (Terminal, List(U8))
take_replies = |t| t.take_replies()

get_title : Terminal -> (Terminal, List(U8))
get_title = |t| (t, t.title_bytes())

get_text : Terminal, U32, U32, U32, U32 -> (Terminal, List(U8))
get_text = |t, sr, sc, er, ec| (t, t.extract_text(sr, sc, er, ec))
