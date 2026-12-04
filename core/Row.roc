import Cell
import Color

Row := {
	cells : List(Cell),
	ul_colors : List(Row.UlColorEntry),
	wrapped : Bool,
	wrap_pad : Row.WrapPad,
	dirty : Bool,
}.{
	is_eq : _

	UlColorEntry := {
		col : U32,
		color : Color,
	}.{
		is_eq : _
	}

	WrapPad := [
		NoPad,
		WideCharPad,
	].{
		is_eq : _
	}

	blank : U32 -> Row
	blank = |cols| Row.{
		cells: List.repeat(Cell.blank, cols.to_u64()),
		ul_colors: [],
		wrapped: False,
		wrap_pad: Row.WrapPad.NoPad,
		dirty: True,
	}

	blank_with_bg : U32, Color -> Row
	blank_with_bg = |cols, bg| Row.{
		cells: List.repeat(Cell.blank_with_bg(bg), cols.to_u64()),
		ul_colors: [],
		wrapped: False,
		wrap_pad: Row.WrapPad.NoPad,
		dirty: True,
	}

	ul_color_at : List(Row.UlColorEntry), U32 -> Color
	ul_color_at = |entries, col|
		if entries.is_empty() {
			Color.Default
		} else {
			for e in entries {
				if e.col == col {
					return e.color
				}
			}
			Color.Default
		}

	set_ul_color : List(Row.UlColorEntry), { col : U32, color : Color } -> List(Row.UlColorEntry)
	set_ul_color = |entries, { col, color }|
		if color == Color.Default {
			if entries.is_empty() {
				entries
			} else {
				var $found = False
				for e in entries {
					if e.col == col {
						$found = True
					}
				}
				if (!$found) entries else entries.drop_if(|e| e.col == col)
			}
		} else if entries.is_empty() {
			[Row.UlColorEntry.{ col, color }]
		} else {
			var $i = 0.U64
			len = entries.len()
			while $i < len {
				e = entries.get($i) ?? crash "Row.set_ul_color: index out of bounds"
				if e.col == col {
					return entries.set($i, Row.UlColorEntry.{ col, color }) ?? crash "Row.set_ul_color: set out of bounds"
				}
				$i = $i + 1
			}
			entries.append(Row.UlColorEntry.{ col, color })
		}

	clear_ul_range : List(Row.UlColorEntry), { start_col : U32, end_col : U32 } -> List(Row.UlColorEntry)
	clear_ul_range = |entries, { start_col, end_col }|
		if entries.is_empty() or start_col >= end_col {
			entries
		} else {
			var $hit = False
			for e in entries {
				if e.col >= start_col and e.col < end_col {
					$hit = True
				}
			}
			if (!$hit) entries else entries.drop_if(|e| e.col >= start_col and e.col < end_col)
		}

	shift_ul_right : List(Row.UlColorEntry), { col : U32, count : U32, cols : U32 } -> List(Row.UlColorEntry)
	shift_ul_right = |entries, { col, count, cols }|
		if entries.is_empty() or count == 0 {
			entries
		} else {
			var $out = List.with_capacity(entries.len())
			for e in entries {
				if e.col < col {
					$out = $out.append(e)
				} else if e.col.to_u64() + count.to_u64() < cols.to_u64() {
					$out = $out.append(Row.UlColorEntry.{ col: e.col + count, color: e.color })
				}
			}
			$out
		}

	shift_ul_left : List(Row.UlColorEntry), { col : U32, count : U32 } -> List(Row.UlColorEntry)
	shift_ul_left = |entries, { col, count }|
		if entries.is_empty() or count == 0 {
			entries
		} else {
			cut_end = col.to_u64() + count.to_u64()
			var $out = List.with_capacity(entries.len())
			for e in entries {
				if e.col < col {
					$out = $out.append(e)
				} else if e.col.to_u64() >= cut_end {
					$out = $out.append(Row.UlColorEntry.{ col: e.col - count, color: e.color })
				}
			}
			$out
		}

	clip_ul : List(Row.UlColorEntry), U32 -> List(Row.UlColorEntry)
	clip_ul = |entries, cols|
		if entries.is_empty() {
			entries
		} else {
			entries.keep_if(|e| e.col < cols)
		}

	trimmed_len : Row -> U64
	trimmed_len = |row| {
		n = row.cells.len()
		var $last = n
		while $last > 0 {
			cell = row.cells.get($last - 1) ?? crash "Row.trimmed_len: cell index out of bounds"
			if cell.is_default_blank() {
				$last = $last - 1
			} else {
				break
			}
		}
		if !row.ul_colors.is_empty() {
			for e in row.ul_colors {
				end = e.col.to_u64() + 1
				if end > $last and end <= n {
					$last = end
				}
			}
		}
		$last
	}

	slice_prefix : List(Cell), U64 -> List(Cell)
	slice_prefix = |cells, count| {
		var $out = List.with_capacity(count)
		var $i = 0.U64
		while $i < count {
			cell = cells.get($i) ?? crash "Row.slice_prefix: index out of bounds"
			$out = $out.append(cell)
			$i = $i + 1
		}
		$out
	}
}
