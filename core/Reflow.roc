import Cell
import Color
import Cursor
import Row

is_default_blank : Cell -> Bool
is_default_blank = |c| {
    c.cp == 32 and c.fg == Color.Default and c.bg == Color.Default and c.attrs == 0 and c.width == 1
}

row_is_blank : Row -> Bool
row_is_blank = |row| {
    var $all_blank = True
    for c in row.cells {
        if !is_default_blank(c) {
            $all_blank = False
            break
        }
    }
    $all_blank
}

last_non_blank_len : List(Cell) -> U64
last_non_blank_len = |cells| {
    var $last = 0.U64
    var $i = 0.U64
    for c in cells {
        if !is_default_blank(c) {
            $last = $i + 1
        }
        $i = $i + 1
    }
    $last
}

pad_row : List(Cell), U32, Bool -> Row
pad_row = |cells, next_cols, wrapped| {
    target = next_cols.to_u64()
    var $out = cells
    while $out.len() < target {
        $out = $out.append(Cell.blank())
    }
    Row.{ cells: $out, wrapped, dirty: True }
}

Reflow :: [].{
    reflow_normal : List(Row), List(Row), U32, U32, U32, Cursor -> { scrollback : List(Row), grid : List(Row), cursor : Cursor }
    reflow_normal = |scrollback, grid, next_cols, next_rows, scrollback_cap, cursor| {
        all_rows = scrollback.concat(grid)
        cursor_abs_row = scrollback.len() + cursor.row.to_u64()
        cursor_abs_col = cursor.col.to_u64()

        var $effective_len = all_rows.len()
        while $effective_len > cursor_abs_row + 1 {
            r = all_rows.get($effective_len - 1) ?? Row.blank(next_cols)
            if !r.wrapped and row_is_blank(r) {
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
            var $logical_cells = []
            var $has_cur = False
            var $cur_offset = 0.U64
            var $keep_collecting = True
            while $keep_collecting and $idx < $effective_len {
                r = all_rows.get($idx) ?? Row.blank(next_cols)
                if $idx == cursor_abs_row {
                    $has_cur = True
                    $cur_offset = $logical_cells.len() + cursor_abs_col
                }
                if r.wrapped and $idx + 1 < $effective_len {
                    $logical_cells = $logical_cells.concat(r.cells)
                    $idx = $idx + 1
                } else {
                    trimmed = last_non_blank_len(r.cells)
                    var $k = 0.U64
                    while $k < trimmed {
                        cell = r.cells.get($k) ?? Cell.blank()
                        $logical_cells = $logical_cells.append(cell)
                        $k = $k + 1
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
                var $ci = 0.U64
                var $placed_cur = False
                while $ci < $logical_cells.len() {
                    cell = $logical_cells.get($ci) ?? Cell.blank()
                    if cell.width == 0 {
                        $ci = $ci + 1
                    } else {
                        w = if (cell.width == 2 and next_cols >= 2) 2.U32 else 1.U32
                        if $col + w > next_cols and $col > 0 {
                            $out_rows = $out_rows.append(pad_row($cur_row_cells, next_cols, True))
                            $cur_row_cells = List.with_capacity(next_cols.to_u64())
                            $col = 0
                        }
                        if $has_cur and !$placed_cur and $ci >= $cur_offset {
                            $new_cur_row = $out_rows.len()
                            $new_cur_col = $col.to_u64()
                            $placed_cur = True
                            $found_cursor = True
                        }
                        if w == 2 {
                            $cur_row_cells = $cur_row_cells
                                .append(cell)
                                .append(Cell.{ cp: 0, fg: cell.fg, bg: cell.bg, attrs: cell.attrs, width: 0 })
                            $col = $col + 2
                        } else {
                            adj_cell = if (cell.width == 2) { ..cell, width: 1 } else cell
                            $cur_row_cells = $cur_row_cells.append(adj_cell)
                            $col = $col + 1
                        }
                        $ci = $ci + 1
                    }
                }
                if $has_cur and !$placed_cur {
                    $new_cur_row = $out_rows.len()
                    end_col = if ($col < next_cols) $col else next_cols - 1
                    $new_cur_col = end_col.to_u64()
                    $found_cursor = True
                }
                $out_rows = $out_rows.append(pad_row($cur_row_cells, next_cols, False))
            }
        }

        if !$found_cursor and $out_rows.len() > 0 {
            $new_cur_row = $out_rows.len() - 1
            $new_cur_col = 0
        }

        rows64 = next_rows.to_u64()
        raw_grid_start = if ($out_rows.len() > rows64) $out_rows.len() - rows64 else 0
        grid_start = if ($new_cur_row < raw_grid_start) $new_cur_row else raw_grid_start

        var $next_sb = $out_rows.take_first(grid_start)
        cap64 = scrollback_cap.to_u64()
        if $next_sb.len() > cap64 {
            $next_sb = $next_sb.drop_first($next_sb.len() - cap64)
        }
        var $clean_sb = List.with_capacity($next_sb.len())
        for sr in $next_sb {
            $clean_sb = $clean_sb.append({ ..sr, dirty: False })
        }

        var $next_grid = List.with_capacity(rows64)
        var $gr = 0.U64
        while $gr < rows64 {
            src_i = grid_start + $gr
            row = if src_i < $out_rows.len() {
                $out_rows.get(src_i) ?? Row.blank(next_cols)
            } else {
                Row.blank(next_cols)
            }
            $next_grid = $next_grid.append({ ..row, dirty: True })
            $gr = $gr + 1
        }

        rel_row = if ($new_cur_row >= grid_start) ($new_cur_row - grid_start).to_u32_wrap() else 0
        clamped_row = if (rel_row < next_rows) rel_row else next_rows - 1
        clamped_col = if ($new_cur_col.to_u32_wrap() < next_cols) $new_cur_col.to_u32_wrap() else next_cols - 1

        {
            scrollback: $clean_sb,
            grid: $next_grid,
            cursor: Cursor.{ row: clamped_row, col: clamped_col, pending_wrap: False },
        }
    }

    resize_alt : List(Row), U32, U32 -> List(Row)
    resize_alt = |grid, next_cols, next_rows| {
        var $out = List.with_capacity(next_rows.to_u64())
        var $r = 0.U32
        while $r < next_rows {
            src = grid.get($r.to_u64()) ?? Row.blank(next_cols)
            var $cells = List.with_capacity(next_cols.to_u64())
            var $c = 0.U32
            while $c < next_cols {
                cell = src.cells.get($c.to_u64()) ?? Cell.blank()
                fixed = if cell.width == 2 and $c + 1 >= next_cols {
                    Cell.blank()
                } else {
                    cell
                }
                $cells = $cells.append(fixed)
                $c = $c + 1
            }
            $out = $out.append(Row.{ cells: $cells, wrapped: False, dirty: True })
            $r = $r + 1
        }
        $out
    }
}
