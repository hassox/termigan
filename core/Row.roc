import Cell
import Color

Row := {
	cells : List(Cell),
	wrapped : Bool,
	wrap_pad : Row.WrapPad,
	dirty : Bool,
}.{
	is_eq : _

	WrapPad := [
		NoPad,
		WideCharPad,
	].{
		is_eq : _
	}

	blank : U32 -> Row
	blank = |cols| Row.{
		cells: List.repeat(Cell.blank, cols.to_u64()),
		wrapped: False,
		wrap_pad: Row.WrapPad.NoPad,
		dirty: True,
	}

	blank_with_bg : U32, Color -> Row
	blank_with_bg = |cols, bg| Row.{
		cells: List.repeat(Cell.blank_with_bg(bg), cols.to_u64()),
		wrapped: False,
		wrap_pad: Row.WrapPad.NoPad,
		dirty: True,
	}
}
