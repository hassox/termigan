import Color
import Style

grapheme_flag_bit : U32
grapheme_flag_bit = 0x8000_0000

grapheme_id_mask : U32
grapheme_id_mask = 0x7fff_ffff

Cell := {
	cp : U32,
	fg : Color,
	bg : Color,
	attrs : U16,
	width : U8,
}.{
	is_eq : _

	blank : Cell
	blank = Cell.{
		cp: ' ',
		fg: Color.Default,
		bg: Color.Default,
		attrs: 0,
		width: 1,
	}

	blank_with_bg : Color -> Cell
	blank_with_bg = |bg| Cell.{
		cp: ' ',
		fg: Color.Default,
		bg,
		attrs: 0,
		width: 1,
	}

	from_style : { cp : U32, style : Style, width : U8 } -> Cell
	from_style = |{ cp, style, width }| Cell.{
		cp,
		fg: style.fg,
		bg: style.bg,
		attrs: style.attrs,
		width,
	}

	is_grapheme : Cell -> Bool
	is_grapheme = |self| U32.bitwise_and(self.cp, grapheme_flag_bit) != 0

	grapheme_id : Cell -> U32
	grapheme_id = |self|
		if U32.bitwise_and(self.cp, grapheme_flag_bit) != 0 {
			U32.bitwise_and(self.cp, grapheme_id_mask)
		} else {
			0
		}

	with_grapheme_id : Cell, U32 -> Cell
	with_grapheme_id = |self, id| {
		..self,
		cp: U32.bitwise_or(grapheme_flag_bit, id),
	}

	is_default_blank : Cell -> Bool
	is_default_blank = |self|
		self.cp == ' '
			and self.fg == Color.Default
			and self.bg == Color.Default
			and self.attrs == 0
			and self.width == 1
}
