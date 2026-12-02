import Cell
import Color
import Cursor
import FrameCodec
import KeyEncoder
import Modes
import Parser
import Row
import Style

set_bit : U16, U16 -> U16
set_bit = |flags, bit| {
    if ((flags // bit) % 2) == 1 {
        flags
    } else {
        flags + bit
    }
}

clear_bit : U16, U16 -> U16
clear_bit = |flags, bit| {
    if ((flags // bit) % 2) == 1 {
        flags - bit
    } else {
        flags
    }
}

apply_sgr : Style, List(U32) -> Style
apply_sgr = |start_style, params| {
    effective = if (params.len() == 0) [0.U32] else params
    var $st = start_style
    var $i = 0.U64
    while $i < effective.len() {
        p = effective.get($i) ?? 0
        if p == 0 {
            $st = Style.default()
        } else if p == 1 {
            $st = { ..$st, attrs: set_bit($st.attrs, Style.bold_bit) }
        } else if p == 2 {
            $st = { ..$st, attrs: set_bit($st.attrs, Style.dim_bit) }
        } else if p == 3 {
            $st = { ..$st, attrs: set_bit($st.attrs, Style.italic_bit) }
        } else if p == 4 {
            $st = { ..$st, attrs: set_bit($st.attrs, Style.underline_bit) }
        } else if p == 5 or p == 6 {
            $st = { ..$st, attrs: set_bit($st.attrs, Style.blink_bit) }
        } else if p == 7 {
            $st = { ..$st, attrs: set_bit($st.attrs, Style.inverse_bit) }
        } else if p == 8 {
            $st = { ..$st, attrs: set_bit($st.attrs, Style.invisible_bit) }
        } else if p == 9 {
            $st = { ..$st, attrs: set_bit($st.attrs, Style.strikethrough_bit) }
        } else if p == 22 {
            a1 = clear_bit($st.attrs, Style.bold_bit)
            $st = { ..$st, attrs: clear_bit(a1, Style.dim_bit) }
        } else if p == 23 {
            $st = { ..$st, attrs: clear_bit($st.attrs, Style.italic_bit) }
        } else if p == 24 {
            $st = { ..$st, attrs: clear_bit($st.attrs, Style.underline_bit) }
        } else if p == 25 {
            $st = { ..$st, attrs: clear_bit($st.attrs, Style.blink_bit) }
        } else if p == 27 {
            $st = { ..$st, attrs: clear_bit($st.attrs, Style.inverse_bit) }
        } else if p == 28 {
            $st = { ..$st, attrs: clear_bit($st.attrs, Style.invisible_bit) }
        } else if p == 29 {
            $st = { ..$st, attrs: clear_bit($st.attrs, Style.strikethrough_bit) }
        } else if p >= 30 and p <= 37 {
            $st = { ..$st, fg: Color.Indexed((p - 30).to_u8_wrap()) }
        } else if p == 39 {
            $st = { ..$st, fg: Color.Default }
        } else if p >= 40 and p <= 47 {
            $st = { ..$st, bg: Color.Indexed((p - 40).to_u8_wrap()) }
        } else if p == 49 {
            $st = { ..$st, bg: Color.Default }
        } else if p >= 90 and p <= 97 {
            $st = { ..$st, fg: Color.Indexed((p - 90 + 8).to_u8_wrap()) }
        } else if p >= 100 and p <= 107 {
            $st = { ..$st, bg: Color.Indexed((p - 100 + 8).to_u8_wrap()) }
        } else if p == 38 or p == 48 {
            is_fg = p == 38
            mode = effective.get($i + 1) ?? 0
            if mode == 5 and $i + 2 < effective.len() {
                idx = (effective.get($i + 2) ?? 0).to_u8_wrap()
                c = Color.Indexed(idx)
                $st = if (is_fg) { ..$st, fg: c } else { ..$st, bg: c }
                $i = $i + 2
            } else if mode == 2 and $i + 4 < effective.len() {
                r = (effective.get($i + 2) ?? 0).to_u8_wrap()
                g = (effective.get($i + 3) ?? 0).to_u8_wrap()
                b = (effective.get($i + 4) ?? 0).to_u8_wrap()
                c = Color.Rgb(r, g, b)
                $st = if (is_fg) { ..$st, fg: c } else { ..$st, bg: c }
                $i = $i + 4
            }
        }
        $i = $i + 1
    }
    $st
}

scroll_region_up : Terminal, U32 -> Terminal
scroll_region_up = |self, count| {
    top = self.scroll_top
    bottom = self.scroll_bottom
    region_h = bottom - top + 1
    n = if (count > region_h) region_h else count
    if n == 0 {
        self
    } else {
        var $sb = self.scrollback
        if !self.modes.alt_screen and top == 0 and self.scrollback_cap > 0 {
            var $k = 0.U32
            while $k < n {
                match self.grid.get($k.to_u64()) {
                    Ok(evicted) => {
                        $sb = $sb.append({ ..evicted, dirty: False })
                    }
                    Err(_) => {}
                }
                $k = $k + 1
            }
            cap64 = self.scrollback_cap.to_u64()
            if $sb.len() > cap64 {
                $sb = $sb.drop_first($sb.len() - cap64)
            }
        }
        var $new_grid = List.with_capacity(self.rows.to_u64())
        var $r = 0.U32
        while $r < self.rows {
            if $r < top or $r > bottom {
                row = self.grid.get($r.to_u64()) ?? Row.blank(self.cols)
                $new_grid = $new_grid.append(row)
            } else if $r + n <= bottom {
                src = self.grid.get(($r + n).to_u64()) ?? Row.blank(self.cols)
                $new_grid = $new_grid.append({ ..src, dirty: True })
            } else {
                $new_grid = $new_grid.append(Row.blank_with_bg(self.cols, self.style.bg))
            }
            $r = $r + 1
        }
        { ..self, grid: $new_grid, scrollback: $sb }
    }
}

line_feed : Terminal -> Terminal
line_feed = |self| {
    cleared = { ..self.cursor, pending_wrap: False }
    if cleared.row == self.scroll_bottom {
        t1 = scroll_region_up({ ..self, cursor: cleared }, 1)
        t1
    } else {
        next_row = if (cleared.row + 1 < self.rows) cleared.row + 1 else self.rows - 1
        { ..self, cursor: { ..cleared, row: next_row } }
    }
}

put_cell : Terminal, U32, U32, Cell, Bool -> Terminal
put_cell = |self, row_idx, col_idx, cell, mark_wrapped| {
    row = self.grid.get(row_idx.to_u64()) ?? Row.blank(self.cols)
    new_cells = row.cells.set(col_idx.to_u64(), cell) ?? row.cells
    next_wrapped = if (mark_wrapped) True else row.wrapped
    new_row = Row.{ cells: new_cells, wrapped: next_wrapped, dirty: True }
    next_grid = self.grid.set(row_idx.to_u64(), new_row) ?? self.grid
    { ..self, grid: next_grid }
}

print_cp : Terminal, U32 -> Terminal
print_cp = |self, cp| {
    t0 = if self.cursor.pending_wrap and self.modes.auto_wrap {
        r_idx = self.cursor.row
        cur_row = self.grid.get(r_idx.to_u64()) ?? Row.blank(self.cols)
        next_grid = self.grid.set(r_idx.to_u64(), { ..cur_row, wrapped: True, dirty: True }) ?? self.grid
        marked = { ..self, grid: next_grid }
        lf = line_feed(marked)
        { ..lf, cursor: Cursor.{ row: lf.cursor.row, col: 0, pending_wrap: False } }
    } else {
        self
    }
    cell = Cell.from_style(cp, t0.style, 1)
    t1 = put_cell(t0, t0.cursor.row, t0.cursor.col, cell, False)
    if t1.cursor.col + 1 < t1.cols {
        { ..t1, cursor: Cursor.{ row: t1.cursor.row, col: t1.cursor.col + 1, pending_wrap: False } }
    } else {
        { ..t1, cursor: Cursor.{ row: t1.cursor.row, col: t1.cols - 1, pending_wrap: t1.modes.auto_wrap } }
    }
}

execute_c0 : Terminal, U8 -> Terminal
execute_c0 = |self, byte| {
    if byte == 13 {
        { ..self, cursor: { ..self.cursor, col: 0, pending_wrap: False } }
    } else if byte == 10 or byte == 11 or byte == 12 {
        line_feed(self)
    } else if byte == 8 {
        next_col = if (self.cursor.col > 0) self.cursor.col - 1 else 0
        { ..self, cursor: { ..self.cursor, col: next_col, pending_wrap: False } }
    } else if byte == 9 {
        next_stop = ((self.cursor.col // 8) + 1) * 8
        clamped = if (next_stop < self.cols) next_stop else self.cols - 1
        { ..self, cursor: { ..self.cursor, col: clamped, pending_wrap: False } }
    } else {
        self
    }
}

apply_action : Terminal, Parser.Action -> Terminal
apply_action = |self, action| {
    match action {
        Print(cp) => print_cp(self, cp)
        Execute(b) => execute_c0(self, b)
        CsiDispatch(priv, inter, params, final_byte) => {
            if priv == 0 and inter == 0 and final_byte == 109 {
                { ..self, style: apply_sgr(self.style, params) }
            } else {
                self
            }
        }
        EscDispatch(_inter, _final_byte) => self
        OscDispatch(_payload) => self
    }
}

visible_rows_for_offset : Terminal, U32 -> (List(Row), U32)
visible_rows_for_offset = |self, requested_offset| {
    if self.modes.alt_screen {
        (self.grid, 0)
    } else {
        sb_len = self.scrollback.len().to_u32_wrap()
        eff = if (requested_offset > sb_len) sb_len else requested_offset
        if eff == 0 {
            (self.grid, 0)
        } else {
            total_sb = self.scrollback.len()
            start_idx = total_sb - eff.to_u64()
            var $out = List.with_capacity(self.rows.to_u64())
            var $i = 0.U64
            rows64 = self.rows.to_u64()
            while $i < rows64 {
                abs_idx = start_idx + $i
                row = if abs_idx < total_sb {
                    self.scrollback.get(abs_idx) ?? Row.blank(self.cols)
                } else {
                    self.grid.get(abs_idx - total_sb) ?? Row.blank(self.cols)
                }
                $out = $out.append({ ..row, dirty: True })
                $i = $i + 1
            }
            ($out, eff)
        }
    }
}

clear_dirty_flags : List(Row) -> List(Row)
clear_dirty_flags = |rows_list| {
    var $out = List.with_capacity(rows_list.len())
    for r in rows_list {
        $out = $out.append({ ..r, dirty: False })
    }
    $out
}

Terminal := {
    cols : U32,
    rows : U32,
    scrollback_cap : U32,
    grid : List(Row),
    scrollback : List(Row),
    saved_normal_grid : List(Row),
    saved_normal_cursor : Cursor,
    saved_normal_style : Style,
    saved_cursor : Cursor,
    saved_style : Style,
    cursor : Cursor,
    style : Style,
    modes : Modes,
    scroll_top : U32,
    scroll_bottom : U32,
    parser : Parser,
    title : Str,
    title_seq : U32,
    pending_replies : List(U8),
    full_dirty : Bool,
}.{
    init : U32, U32, U32 -> Terminal
    init = |raw_cols, raw_rows, scrollback_cap| {
        cols = if (raw_cols < 1) 1 else raw_cols
        rows = if (raw_rows < 2) 2 else raw_rows
        Terminal.{
            cols,
            rows,
            scrollback_cap,
            grid: List.repeat(Row.blank(cols), rows.to_u64()),
            scrollback: [],
            saved_normal_grid: [],
            saved_normal_cursor: Cursor.origin(),
            saved_normal_style: Style.default(),
            saved_cursor: Cursor.origin(),
            saved_style: Style.default(),
            cursor: Cursor.origin(),
            style: Style.default(),
            modes: Modes.default(),
            scroll_top: 0,
            scroll_bottom: rows - 1,
            parser: Parser.init(),
            title: "",
            title_seq: 0,
            pending_replies: [],
            full_dirty: True,
        }
    }

    reset : Terminal -> Terminal
    reset = |self| Terminal.init(self.cols, self.rows, self.scrollback_cap)

    write : Terminal, List(U8) -> Terminal
    write = |self, bytes| {
        (next_parser, actions) = self.parser.feed(bytes)
        var $t = { ..self, parser: next_parser }
        for a in actions {
            $t = apply_action($t, a)
        }
        $t
    }

    cell_at : Terminal, U32, U32 -> Cell
    cell_at = |self, row, col| {
        match self.grid.get(row.to_u64()) {
            Ok(r) => match r.cells.get(col.to_u64()) {
                Ok(c) => c
                Err(_) => Cell.blank()
            }
            Err(_) => Cell.blank()
        }
    }

    encode_key : Terminal, Str, U8 -> List(U8)
    encode_key = |self, key, mods| KeyEncoder.encode_key(key, mods, self.modes)

    encode_paste : Terminal, List(U8) -> List(U8)
    encode_paste = |self, bytes| KeyEncoder.encode_paste(bytes, self.modes)

    encode_wheel : Terminal, I32, U32, U32 -> List(U8)
    encode_wheel = |self, delta, col, row| KeyEncoder.encode_wheel(delta, col, row, self.modes)

    take_replies : Terminal -> (Terminal, List(U8))
    take_replies = |self| ({ ..self, pending_replies: [] }, self.pending_replies)

    title_bytes : Terminal -> List(U8)
    title_bytes = |self| self.title.to_utf8()

    resize : Terminal, U32, U32 -> Terminal
    resize = |self, raw_cols, raw_rows| {
        next_cols = if (raw_cols < 1) 1 else raw_cols
        next_rows = if (raw_rows < 2) 2 else raw_rows
        if next_cols == self.cols and next_rows == self.rows {
            self
        } else {
            var $next_grid = List.with_capacity(next_rows.to_u64())
            var $r = 0.U32
            while $r < next_rows {
                src_row = self.grid.get($r.to_u64()) ?? Row.blank(next_cols)
                var $cells = List.with_capacity(next_cols.to_u64())
                var $c = 0.U32
                while $c < next_cols {
                    cell = src_row.cells.get($c.to_u64()) ?? Cell.blank()
                    $cells = $cells.append(cell)
                    $c = $c + 1
                }
                $next_grid = $next_grid.append(Row.{ cells: $cells, wrapped: False, dirty: True })
                $r = $r + 1
            }
            clamped_row = if (self.cursor.row < next_rows) self.cursor.row else next_rows - 1
            clamped_col = if (self.cursor.col < next_cols) self.cursor.col else next_cols - 1
            {
                ..self,
                cols: next_cols,
                rows: next_rows,
                grid: $next_grid,
                cursor: Cursor.{ row: clamped_row, col: clamped_col, pending_wrap: False },
                scroll_top: 0,
                scroll_bottom: next_rows - 1,
                full_dirty: True,
            }
        }
    }

    extract_text : Terminal, U32, U32, U32, U32 -> List(U8)
    extract_text = |_self, _sr, _sc, _er, _ec| []

    render : Terminal, U32, Bool -> (Terminal, List(U8))
    render = |self, scroll_offset, force_full| {
        (visible, eff_offset) = visible_rows_for_offset(self, scroll_offset)
        emit_all = force_full or self.full_dirty or eff_offset > 0
        frame = FrameCodec.encode_frame(
            self.cols,
            self.rows,
            self.cursor,
            self.modes,
            visible,
            self.scrollback.len().to_u32_wrap(),
            eff_offset,
            self.title_seq,
            emit_all,
        )
        next_t = if eff_offset == 0 {
            { ..self, grid: clear_dirty_flags(self.grid), full_dirty: False }
        } else {
            self
        }
        (next_t, frame)
    }
}

expect {
    t = Terminal.init(10, 4, 100).write("Hi\r\nOK".to_utf8())
    t.cell_at(0, 0).cp == 72 and
    t.cell_at(0, 1).cp == 105 and
    t.cell_at(1, 0).cp == 79 and
    t.cell_at(1, 1).cp == 75 and
    t.cursor.row == 1 and
    t.cursor.col == 2
}

expect {
    t = Terminal.init(10, 4, 100).write("\u(001b)[31;44mA".to_utf8())
    c = t.cell_at(0, 0)
    c.cp == 65 and c.fg == Color.Indexed(1) and c.bg == Color.Indexed(4)
}

expect {
    t = Terminal.init(10, 4, 100).write("é".to_utf8())
    t.cell_at(0, 0).cp == 233 and t.cursor.col == 1
}

expect {
    t = Terminal.init(10, 4, 100).write("A".to_utf8())
    (_, frame) = t.render(0, True)
    frame.len() > 36
}
