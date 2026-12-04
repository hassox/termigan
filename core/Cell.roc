import Color
import Style

Cell := {
	cp : U32,
	fg : Color,
	bg : Color,
	ul_color : Color,
	attrs : U16,
	width : U8,
	grapheme_id : U32,
}.{
	is_eq : _

	blank : Cell
	blank = Cell.{
		cp: ' ',
		fg: Color.Default,
		bg: Color.Default,
		ul_color: Color.Default,
		attrs: 0,
		width: 1,
		grapheme_id: 0,
	}

	blank_with_bg : Color -> Cell
	blank_with_bg = |bg| Cell.{
		cp: ' ',
		fg: Color.Default,
		bg,
		ul_color: Color.Default,
		attrs: 0,
		width: 1,
		grapheme_id: 0,
	}

	from_style : { cp : U32, style : Style, width : U8 } -> Cell
	from_style = |{ cp, style, width }| Cell.{
		cp,
		fg: style.fg,
		bg: style.bg,
		ul_color: style.ul_color,
		attrs: style.attrs,
		width,
		grapheme_id: 0,
	}
}
