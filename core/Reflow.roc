import Cell
import Color
import Cursor
import Row

is_default_blank : Cell -> Bool
is_default_blank = |cell|
	cell.cp == ' ' and cell.fg == Color.Default and cell.bg == Color.Default and cell.attrs == 0 and cell.width == 1

is_blank_row : Row -> Bool
is_blank_row = |row| row.cells.all(is_default_blank)

last_non_blank_len : List(Cell) -> U64
last_non_blank_len = |cells| {
	var $last = 0.U64
	var $index = 0.U64
	for cell in cells {
		if !is_default_blank(cell) {
			$last = $index + 1
		}
		$index = $index + 1
	}
	$last
}

pad_row : { cells : List(Cell), next_cols : U32, wrapped : Bool } -> Row
pad_row = |{ cells, next_cols, wrapped }| {
	target = next_cols.to_u64()
	var $out = cells
	while $out.len() < target {
		$out = $out.append(Cell.blank)
	}
	Row.{ cells: $out, wrapped, dirty: True }
}

Reflow :: [].{
	reflow_normal : {
		scrollback : List(Row),
		grid : List(Row),
		next_cols : U32,
		next_rows : U32,
		scrollback_cap : U32,
		cursor : Cursor,
	} -> { scrollback : List(Row), grid : List(Row), cursor : Cursor }
	reflow_normal = |{ scrollback, grid, next_cols, next_rows, scrollback_cap, cursor }| {
		cursor_abs_row = scrollback.len() + cursor.row.to_u64()
		cursor_abs_col = cursor.col.to_u64()
		all_rows = List.join([scrollback, grid])

		var $effective_len = all_rows.len()
		while $effective_len > cursor_abs_row + 1 {
			row = all_rows.get($effective_len - 1) ?? crash "Reflow.reflow_normal: trailing trim index out of bounds"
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
			var $has_cur = False
			var $cur_offset = 0.U64
			var $keep_collecting = True
			while $keep_collecting and $idx < $effective_len {
				row = all_rows.get($idx) ?? crash "Reflow.reflow_normal: collect index out of bounds"
				if $idx == cursor_abs_row {
					$has_cur = True
					$cur_offset = $logical_cells.len() + cursor_abs_col
				}
				if row.wrapped and $idx + 1 < $effective_len {
					for cell in row.cells {
						$logical_cells = $logical_cells.append(cell)
					}
					$idx = $idx + 1
				} else {
					trimmed = last_non_blank_len(row.cells)
					for cell_idx in 0..<trimmed {
						cell = row.cells.get(cell_idx) ?? crash "Reflow.reflow_normal: trimmed cell index out of bounds"
						$logical_cells = $logical_cells.append(cell)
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
				var $cur_row_cells = List.with_capacity(next_cols.to_u64())
				var $col = 0.U32
				var $placed_cur = False
				var $cell_idx = 0.U64
				for cell in $logical_cells {
					if cell.width > 0 {
						width = if (cell.width == 2 and next_cols >= 2) 2.U32 else 1.U32
						if $col + width > next_cols and $col > 0 {
							$out_rows = $out_rows.append(pad_row({ cells: $cur_row_cells, next_cols, wrapped: True }))
							$cur_row_cells = List.with_capacity(next_cols.to_u64())
							$col = 0
						}
						if $has_cur and !$placed_cur and $cell_idx >= $cur_offset {
							$new_cur_row = $out_rows.len()
							$new_cur_col = $col.to_u64()
							$placed_cur = True
							$found_cursor = True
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
				$out_rows = $out_rows.append(pad_row({ cells: $cur_row_cells, next_cols, wrapped: False }))
			}
		}

		if !$found_cursor and $out_rows.len() > 0 {
			$new_cur_row = $out_rows.len() - 1
			$new_cur_col = 0
		}

		rows64 = next_rows.to_u64()
		raw_grid_start = if ($out_rows.len() > rows64) $out_rows.len() - rows64 else 0
		grid_start = U64.min($new_cur_row, raw_grid_start)

		var $next_sb = $out_rows.take_first(grid_start)
		cap64 = scrollback_cap.to_u64()
		if $next_sb.len() > cap64 {
			$next_sb = $next_sb.drop_first($next_sb.len() - cap64)
		}
		clean_sb = $next_sb.map(|row| { ..row, dirty: False })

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
			scrollback: clean_sb,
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
					Row.{ cells: $cells, wrapped: False, dirty: True }
				}
				Err(OutOfBounds) => Row.blank(cols)
			}
			$out = $out.append(row)
		}
		$out
	}
}
