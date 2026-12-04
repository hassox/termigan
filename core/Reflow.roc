import Cell
import Color
import Cursor
import Row
import Scrollback

is_default_blank : Cell -> Bool
is_default_blank = |cell|
	cell.cp == ' '
		and cell.fg == Color.Default
		and cell.bg == Color.Default
		and cell.attrs == 0
		and cell.width == 1

is_blank_row : Row -> Bool
is_blank_row = |row| row.ul_colors.is_empty() and row.cells.all(is_default_blank)

last_non_blank_len : Row -> U64
last_non_blank_len = |row| {
	var $last = 0.U64
	var $index = 0.U64
	for cell in row.cells {
		if !is_default_blank(cell) {
			$last = $index + 1
		}
		$index = $index + 1
	}
	if !row.ul_colors.is_empty() {
		for e in row.ul_colors {
			end = e.col.to_u64() + 1
			if end > $last and end <= row.cells.len() {
				$last = end
			}
		}
	}
	$last
}

row_at : Scrollback, List(Row), U64 -> Row
row_at = |scrollback, grid, idx| {
	sb_len = scrollback.len()
	if idx < sb_len {
		scrollback.get(idx) ?? crash "Reflow.row_at: scrollback index out of bounds"
	} else {
		grid.get(idx - sb_len) ?? crash "Reflow.row_at: grid index out of bounds"
	}
}

pad_row : { cells : List(Cell), ul_colors : List(Row.UlColorEntry), next_cols : U32, wrapped : Bool, wrap_pad : Row.WrapPad } -> Row
pad_row = |{ cells, ul_colors, next_cols, wrapped, wrap_pad }| {
	target = next_cols.to_u64()
	var $out = cells
	while $out.len() < target {
		$out = $out.append(Cell.blank)
	}
	Row.{ cells: $out, ul_colors, wrapped, wrap_pad, dirty: True }
}

Reflow :: [].{
	reflow_normal : {
		scrollback : Scrollback,
		grid : List(Row),
		next_cols : U32,
		next_rows : U32,
		scrollback_cap : U32,
		cursor : Cursor,
	} -> { scrollback : Scrollback, grid : List(Row), cursor : Cursor }
	reflow_normal = |{ scrollback, grid, next_cols, next_rows, scrollback_cap, cursor }| {
		sb_len = scrollback.len()
		prev_evicted = scrollback.evicted()
		cursor_abs_row = sb_len + cursor.row.to_u64()
		cursor_abs_col = cursor.col.to_u64()
		total_rows = sb_len + grid.len()

		var $effective_len = total_rows
		while $effective_len > cursor_abs_row + 1 {
			row = row_at(scrollback, grid, $effective_len - 1)
			if !row.wrapped and is_blank_row(row) {
				$effective_len = $effective_len - 1
			} else {
				break
			}
		}

		var $out_rows = List.with_capacity($effective_len)
		var $new_cur_row = 0.U64
		var $new_cur_col = 0.U64
		var $found_cursor = False

		var $idx = 0.U64
		while $idx < $effective_len {
			var $logical_cells = List.with_capacity(next_cols.to_u64())
			var $logical_uls = []
			var $has_cur = False
			var $cur_offset = 0.U64
			var $keep_collecting = True
			while $keep_collecting and $idx < $effective_len {
				row = row_at(scrollback, grid, $idx)
				base_off = $logical_cells.len()
				if row.wrapped and $idx + 1 < $effective_len {
					collect_len = if row.wrap_pad == Row.WrapPad.WideCharPad and row.cells.len() > 0 {
						row.cells.len() - 1
					} else {
						row.cells.len()
					}
					if $idx == cursor_abs_row {
						$has_cur = True
						$cur_offset = base_off + U64.min(cursor_abs_col, collect_len)
					}
					for cell_idx in 0..<collect_len {
						cell = row.cells.get(cell_idx) ?? crash "Reflow.reflow_normal: wrapped cell index out of bounds"
						$logical_cells = $logical_cells.append(cell)
					}
					if !row.ul_colors.is_empty() {
						for e in row.ul_colors {
							if e.col.to_u64() < collect_len {
								$logical_uls = $logical_uls.append(
									Row.UlColorEntry.{
										col: (base_off + e.col.to_u64()).to_u32_wrap(),
										color: e.color,
									},
								)
							}
						}
					}
					$idx = $idx + 1
				} else {
					if $idx == cursor_abs_row {
						$has_cur = True
						$cur_offset = base_off + cursor_abs_col
					}
					raw_trimmed = last_non_blank_len(row)
					trimmed = if row.wrapped and row.wrap_pad == Row.WrapPad.WideCharPad and row.cells.len() > 0 {
						U64.min(raw_trimmed, row.cells.len() - 1)
					} else {
						raw_trimmed
					}
					for cell_idx in 0..<trimmed {
						cell = row.cells.get(cell_idx) ?? crash "Reflow.reflow_normal: trimmed cell index out of bounds"
						$logical_cells = $logical_cells.append(cell)
					}
					if !row.ul_colors.is_empty() {
						for e in row.ul_colors {
							if e.col.to_u64() < trimmed {
								$logical_uls = $logical_uls.append(
									Row.UlColorEntry.{
										col: (base_off + e.col.to_u64()).to_u32_wrap(),
										color: e.color,
									},
								)
							}
						}
					}
					$idx = $idx + 1
					$keep_collecting = False
				}
			}

			if $logical_cells.len() == 0 {
				if $has_cur {
					$new_cur_row = $out_rows.len()
					$new_cur_col = 0
					$found_cursor = True
				}
				$out_rows = $out_rows.append(Row.blank(next_cols))
			} else {
				has_uls = !$logical_uls.is_empty()
				var $cur_row_cells = List.with_capacity(next_cols.to_u64())
				var $cur_row_uls = []
				var $col = 0.U32
				var $placed_cur = False
				var $cell_idx = 0.U64
				for cell in $logical_cells {
					if cell.width > 0 {
						width = if (cell.width == 2 and next_cols >= 2) 2.U32 else 1.U32
						if $col + width > next_cols and $col > 0 {
							wrap_pad = if ($col + 1 == next_cols and width == 2) Row.WrapPad.WideCharPad else Row.WrapPad.NoPad
							$out_rows = $out_rows.append(pad_row({ cells: $cur_row_cells, ul_colors: $cur_row_uls, next_cols, wrapped: True, wrap_pad }))
							$cur_row_cells = List.with_capacity(next_cols.to_u64())
							$cur_row_uls = []
							$col = 0
						}
						if $has_cur and !$placed_cur and $cell_idx >= $cur_offset {
							$new_cur_row = $out_rows.len()
							$new_cur_col = $col.to_u64()
							$placed_cur = True
							$found_cursor = True
						}
						if has_uls {
							uc = Row.ul_color_at($logical_uls, $cell_idx.to_u32_wrap())
							if uc != Color.Default {
								$cur_row_uls = $cur_row_uls.append(Row.UlColorEntry.{ col: $col, color: uc })
							}
						}
						if width == 2 {
							$cur_row_cells = $cur_row_cells
								.append(cell)
								.append(Cell.{ cp: 0, fg: cell.fg, bg: cell.bg, attrs: cell.attrs, width: 0 })
							$col = $col + 2
						} else {
							adj_cell = if (cell.width == 2) { ..cell, width: 1 } else cell
							$cur_row_cells = $cur_row_cells.append(adj_cell)
							$col = $col + 1
						}
					}
					$cell_idx = $cell_idx + 1
				}
				if $has_cur and !$placed_cur {
					$new_cur_row = $out_rows.len()
					end_col = if ($col < next_cols) $col else next_cols - 1
					$new_cur_col = end_col.to_u64()
					$found_cursor = True
				}
				$out_rows = $out_rows.append(pad_row({ cells: $cur_row_cells, ul_colors: $cur_row_uls, next_cols, wrapped: False, wrap_pad: Row.WrapPad.NoPad }))
			}
		}

		if !$found_cursor and $out_rows.len() > 0 {
			$new_cur_row = $out_rows.len() - 1
			$new_cur_col = 0
		}

		rows64 = next_rows.to_u64()
		raw_grid_start = if ($out_rows.len() > rows64) $out_rows.len() - rows64 else 0
		grid_start = U64.min($new_cur_row, raw_grid_start)

		cap64 = scrollback_cap.to_u64()
		next_sb = if cap64 == 0 {
			scrollback
		} else {
			sb_start = if (grid_start > cap64) grid_start - cap64 else 0
			var $clean_sb = List.with_capacity(grid_start - sb_start)
			for i in sb_start..<grid_start {
				row = $out_rows.get(i) ?? crash "Reflow.reflow_normal: scrollback slice index out of bounds"
				$clean_sb = $clean_sb.append({ ..row, dirty: False })
			}
			Scrollback.from_list({ rows: $clean_sb, cap: cap64, prev_evicted: prev_evicted + sb_start })
		}

		var $next_grid = List.with_capacity(rows64)
		for gr in 0..<rows64 {
			src_idx = grid_start + gr
			row = if src_idx < $out_rows.len() {
				$out_rows.get(src_idx) ?? crash "Reflow.reflow_normal: grid slice index out of bounds"
			} else {
				Row.blank(next_cols)
			}
			$next_grid = $next_grid.append({ ..row, dirty: True })
		}

		rel_row = if ($new_cur_row >= grid_start) ($new_cur_row - grid_start).to_u32_wrap() else 0
		clamped_row = U32.min(rel_row, next_rows - 1)
		clamped_col = U32.min($new_cur_col.to_u32_wrap(), next_cols - 1)

		{
			scrollback: next_sb,
			grid: $next_grid,
			cursor: Cursor.{ row: clamped_row, col: clamped_col, pending_wrap: False },
		}
	}

	resize_alt : List(Row), { cols : U32, rows : U32 } -> List(Row)
	resize_alt = |grid, { cols, rows }| {
		var $out = List.with_capacity(rows.to_u64())
		for row_idx in 0..<rows {
			row = match grid.get(row_idx.to_u64()) {
				Ok(src) => {
					var $cells = List.with_capacity(cols.to_u64())
					for col_idx in 0..<cols {
						cell = match src.cells.get(col_idx.to_u64()) {
							Ok(existing) =>
								if existing.width == 2 and col_idx + 1 >= cols {
									Cell.blank
								} else {
									existing
								}
							Err(OutOfBounds) => Cell.blank
						}
						$cells = $cells.append(cell)
					}
					next_uls = Row.clip_ul(src.ul_colors, cols)
					Row.{ cells: $cells, ul_colors: next_uls, wrapped: False, wrap_pad: Row.WrapPad.NoPad, dirty: True }
				}
				Err(OutOfBounds) => Row.blank(cols)
			}
			$out = $out.append(row)
		}
		$out
	}
}
