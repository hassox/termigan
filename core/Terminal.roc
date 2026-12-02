import Cell
import Color
import Cursor
import FrameCodec
import KeyEncoder
import Modes
import Parser
import Reflow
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

clamp_u32 : U32, U32, U32 -> U32
clamp_u32 = |val, lo, hi| {
    if val < lo {
        lo
    } else if val > hi {
        hi
    } else {
        val
    }
}

param_or : List(U32), U64, U32 -> U32
param_or = |params, idx, fallback| {
    v = params.get(idx) ?? 0
    if (v == 0) fallback else v
}

param_raw : List(U32), U64, U32 -> U32
param_raw = |params, idx, fallback| {
    params.get(idx) ?? fallback
}

char_width : U32 -> U8
char_width = |cp| {
    if (cp >= 0x0300 and cp <= 0x036f) or (cp >= 0x1ab0 and cp <= 0x1aff) or (cp >= 0x200b and cp <= 0x200f) or (cp >= 0xfe00 and cp <= 0xfe0f) {
        0
    } else if (cp >= 0x1100 and cp <= 0x115f)
        or (cp >= 0x2e80 and cp <= 0xa4cf and cp != 0x303f)
        or (cp >= 0xac00 and cp <= 0xd7a3)
        or (cp >= 0xf900 and cp <= 0xfaff)
        or (cp >= 0xfe10 and cp <= 0xfe19)
        or (cp >= 0xfe30 and cp <= 0xfe6f)
        or (cp >= 0xff00 and cp <= 0xff60)
        or (cp >= 0xffe0 and cp <= 0xffe6)
        or (cp >= 0x1f300 and cp <= 0x1f9ff)
        or (cp >= 0x20000 and cp <= 0x3fffd) {
        2
    } else {
        1
    }
}

map_dec_graphics : U32 -> U32
map_dec_graphics = |cp| {
    match cp {
        96 => 0x25c6
        97 => 0x2592
        102 => 0x00b0
        103 => 0x00b1
        106 => 0x2518
        107 => 0x2510
        108 => 0x250c
        109 => 0x2514
        110 => 0x253c
        113 => 0x2500
        116 => 0x251c
        117 => 0x2524
        118 => 0x2534
        119 => 0x252c
        120 => 0x2502
        121 => 0x2264
        122 => 0x2265
        123 => 0x03c0
        124 => 0x2260
        125 => 0x00a3
        126 => 0x00b7
        _ => cp
    }
}

encode_utf8_cp : List(U8), U32 -> List(U8)
encode_utf8_cp = |buf, cp| {
    if cp < 0x80 {
        buf.append(cp.to_u8_wrap())
    } else if cp < 0x800 {
        b0 = (0xc0 + (cp // 64)).to_u8_wrap()
        b1 = (0x80 + (cp % 64)).to_u8_wrap()
        buf.append(b0).append(b1)
    } else if cp < 0x10000 {
        b0 = (0xe0 + (cp // 4096)).to_u8_wrap()
        b1 = (0x80 + ((cp // 64) % 64)).to_u8_wrap()
        b2 = (0x80 + (cp % 64)).to_u8_wrap()
        buf.append(b0).append(b1).append(b2)
    } else if cp <= 0x10ffff {
        b0 = (0xf0 + (cp // 262144)).to_u8_wrap()
        b1 = (0x80 + ((cp // 4096) % 64)).to_u8_wrap()
        b2 = (0x80 + ((cp // 64) % 64)).to_u8_wrap()
        b3 = (0x80 + (cp % 64)).to_u8_wrap()
        buf.append(b0).append(b1).append(b2).append(b3)
    } else {
        buf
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

scroll_region_up_from : Terminal, U32, U32, U32 -> Terminal
scroll_region_up_from = |self, top, bottom, count| {
    if top > bottom or bottom >= self.rows {
        self
    } else {
        region_h = bottom - top + 1
        n = if (count > region_h) region_h else count
        if n == 0 {
            self
        } else {
            var $sb = self.scrollback
            if !self.modes.alt_screen and top == 0 and bottom == self.scroll_bottom and self.scroll_top == 0 and self.scrollback_cap > 0 {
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
}

scroll_region_down_from : Terminal, U32, U32, U32 -> Terminal
scroll_region_down_from = |self, top, bottom, count| {
    if top > bottom or bottom >= self.rows {
        self
    } else {
        region_h = bottom - top + 1
        n = if (count > region_h) region_h else count
        if n == 0 {
            self
        } else {
            var $new_grid = List.with_capacity(self.rows.to_u64())
            var $r = 0.U32
            while $r < self.rows {
                if $r < top or $r > bottom {
                    row = self.grid.get($r.to_u64()) ?? Row.blank(self.cols)
                    $new_grid = $new_grid.append(row)
                } else if $r < top + n {
                    $new_grid = $new_grid.append(Row.blank_with_bg(self.cols, self.style.bg))
                } else {
                    src = self.grid.get(($r - n).to_u64()) ?? Row.blank(self.cols)
                    $new_grid = $new_grid.append({ ..src, dirty: True })
                }
                $r = $r + 1
            }
            { ..self, grid: $new_grid }
        }
    }
}

line_feed : Terminal -> Terminal
line_feed = |self| {
    cleared = { ..self.cursor, pending_wrap: False }
    if cleared.row == self.scroll_bottom {
        scroll_region_up_from({ ..self, cursor: cleared }, self.scroll_top, self.scroll_bottom, 1)
    } else {
        next_row = if (cleared.row + 1 < self.rows) cleared.row + 1 else self.rows - 1
        { ..self, cursor: { ..cleared, row: next_row } }
    }
}

reverse_index : Terminal -> Terminal
reverse_index = |self| {
    cleared = { ..self.cursor, pending_wrap: False }
    if cleared.row == self.scroll_top {
        scroll_region_down_from({ ..self, cursor: cleared }, self.scroll_top, self.scroll_bottom, 1)
    } else if cleared.row > 0 {
        { ..self, cursor: { ..cleared, row: cleared.row - 1 } }
    } else {
        { ..self, cursor: cleared }
    }
}

clear_wide_overlap : List(Cell), U32, Color -> List(Cell)
clear_wide_overlap = |cells, col_idx, bg| {
    cur = cells.get(col_idx.to_u64()) ?? Cell.blank()
    if cur.width == 2 and col_idx + 1 < cells.len().to_u32_wrap() {
        c1 = cells.set(col_idx.to_u64(), Cell.blank_with_bg(bg)) ?? cells
        c1.set((col_idx + 1).to_u64(), Cell.blank_with_bg(bg)) ?? c1
    } else if cur.width == 0 and col_idx > 0 {
        c1 = cells.set((col_idx - 1).to_u64(), Cell.blank_with_bg(bg)) ?? cells
        c1.set(col_idx.to_u64(), Cell.blank_with_bg(bg)) ?? c1
    } else {
        cells
    }
}

insert_chars_in_row : Terminal, U32 -> Terminal
insert_chars_in_row = |self, count| {
    n = if (count > self.cols) self.cols else count
    r_idx = self.cursor.row
    c_idx = self.cursor.col
    row = self.grid.get(r_idx.to_u64()) ?? Row.blank(self.cols)
    var $next = List.with_capacity(self.cols.to_u64())
    var $c = 0.U32
    while $c < self.cols {
        cell = if $c < c_idx {
            row.cells.get($c.to_u64()) ?? Cell.blank()
        } else if $c < c_idx + n {
            Cell.blank_with_bg(self.style.bg)
        } else {
            row.cells.get(($c - n).to_u64()) ?? Cell.blank()
        }
        $next = $next.append(cell)
        $c = $c + 1
    }
    next_grid = self.grid.set(r_idx.to_u64(), Row.{ cells: $next, wrapped: False, dirty: True }) ?? self.grid
    { ..self, grid: next_grid, cursor: { ..self.cursor, pending_wrap: False } }
}

delete_chars_in_row : Terminal, U32 -> Terminal
delete_chars_in_row = |self, count| {
    n = if (count > self.cols) self.cols else count
    r_idx = self.cursor.row
    c_idx = self.cursor.col
    row = self.grid.get(r_idx.to_u64()) ?? Row.blank(self.cols)
    var $next = List.with_capacity(self.cols.to_u64())
    var $c = 0.U32
    while $c < self.cols {
        cell = if $c < c_idx {
            row.cells.get($c.to_u64()) ?? Cell.blank()
        } else if $c + n < self.cols {
            row.cells.get(($c + n).to_u64()) ?? Cell.blank()
        } else {
            Cell.blank_with_bg(self.style.bg)
        }
        $next = $next.append(cell)
        $c = $c + 1
    }
    next_grid = self.grid.set(r_idx.to_u64(), Row.{ cells: $next, wrapped: False, dirty: True }) ?? self.grid
    { ..self, grid: next_grid, cursor: { ..self.cursor, pending_wrap: False } }
}

erase_chars_in_row : Terminal, U32 -> Terminal
erase_chars_in_row = |self, count| {
    r_idx = self.cursor.row
    c_idx = self.cursor.col
    end_col = if (c_idx + count < self.cols) c_idx + count else self.cols
    row = self.grid.get(r_idx.to_u64()) ?? Row.blank(self.cols)
    var $cells = row.cells
    var $c = c_idx
    while $c < end_col {
        $cells = clear_wide_overlap($cells, $c, self.style.bg)
        $cells = $cells.set($c.to_u64(), Cell.blank_with_bg(self.style.bg)) ?? $cells
        $c = $c + 1
    }
    next_grid = self.grid.set(r_idx.to_u64(), { ..row, cells: $cells, dirty: True }) ?? self.grid
    { ..self, grid: next_grid, cursor: { ..self.cursor, pending_wrap: False } }
}

erase_line : Terminal, U32 -> Terminal
erase_line = |self, mode| {
    r_idx = self.cursor.row
    row = self.grid.get(r_idx.to_u64()) ?? Row.blank(self.cols)
    blank = Cell.blank_with_bg(self.style.bg)
    start_c = if (mode == 0) self.cursor.col else 0
    end_c = if (mode == 1) (if (self.cursor.col + 1 < self.cols) self.cursor.col + 1 else self.cols) else self.cols
    var $cells = row.cells
    var $c = start_c
    while $c < end_c {
        $cells = clear_wide_overlap($cells, $c, self.style.bg)
        $cells = $cells.set($c.to_u64(), blank) ?? $cells
        $c = $c + 1
    }
    next_wrapped = if (mode == 0 or mode == 2) False else row.wrapped
    next_grid = self.grid.set(r_idx.to_u64(), Row.{ cells: $cells, wrapped: next_wrapped, dirty: True }) ?? self.grid
    { ..self, grid: next_grid, cursor: { ..self.cursor, pending_wrap: False } }
}

erase_display : Terminal, U32 -> Terminal
erase_display = |self, mode| {
    if mode == 3 {
        if self.modes.alt_screen {
            self
        } else {
            { ..self, scrollback: [] }
        }
    } else if mode == 2 {
        cleared = List.repeat(Row.blank_with_bg(self.cols, self.style.bg), self.rows.to_u64())
        { ..self, grid: cleared, full_dirty: True, cursor: { ..self.cursor, pending_wrap: False } }
    } else if mode == 0 {
        t1 = erase_line(self, 0)
        var $g = t1.grid
        var $r = t1.cursor.row + 1
        while $r < t1.rows {
            $g = $g.set($r.to_u64(), Row.blank_with_bg(t1.cols, t1.style.bg)) ?? $g
            $r = $r + 1
        }
        { ..t1, grid: $g }
    } else if mode == 1 {
        t1 = erase_line(self, 1)
        var $g = t1.grid
        var $r = 0.U32
        while $r < t1.cursor.row {
            $g = $g.set($r.to_u64(), Row.blank_with_bg(t1.cols, t1.style.bg)) ?? $g
            $r = $r + 1
        }
        { ..t1, grid: $g }
    } else {
        self
    }
}

print_cp : Terminal, U32 -> Terminal
print_cp = |self, raw_cp| {
    cp = if (self.modes.dec_line_drawing) map_dec_graphics(raw_cp) else raw_cp
    w = char_width(cp)
    if w == 0 {
        self
    } else {
        eff_w = if (w == 2 and self.cols >= 2) 2.U32 else 1.U32
        need_wrap = (self.cursor.pending_wrap and self.modes.auto_wrap)
            or (eff_w == 2 and self.cursor.col + 1 >= self.cols and self.modes.auto_wrap)
        t0 = if need_wrap {
            r_idx = self.cursor.row
            cur_row = self.grid.get(r_idx.to_u64()) ?? Row.blank(self.cols)
            var $cells = cur_row.cells
            if !self.cursor.pending_wrap and eff_w == 2 and self.cursor.col < self.cols {
                $cells = $cells.set(self.cursor.col.to_u64(), Cell.blank_with_bg(self.style.bg)) ?? $cells
            }
            next_grid = self.grid.set(r_idx.to_u64(), Row.{ cells: $cells, wrapped: True, dirty: True }) ?? self.grid
            marked = { ..self, grid: next_grid }
            lf = line_feed(marked)
            { ..lf, cursor: Cursor.{ row: lf.cursor.row, col: 0, pending_wrap: False } }
        } else {
            self
        }

        t1 = if (t0.modes.insert_mode) insert_chars_in_row(t0, eff_w) else t0

        r_idx = t1.cursor.row
        c_idx = t1.cursor.col
        row = t1.grid.get(r_idx.to_u64()) ?? Row.blank(t1.cols)
        var $cells = clear_wide_overlap(row.cells, c_idx, t1.style.bg)
        if eff_w == 2 and c_idx + 1 < t1.cols {
            $cells = clear_wide_overlap($cells, c_idx + 1, t1.style.bg)
            lead = Cell.from_style(cp, t1.style, 2)
            cont = Cell.from_style(0, t1.style, 0)
            $cells = $cells.set(c_idx.to_u64(), lead) ?? $cells
            $cells = $cells.set((c_idx + 1).to_u64(), cont) ?? $cells
        } else {
            cell = Cell.from_style(cp, t1.style, 1)
            $cells = $cells.set(c_idx.to_u64(), cell) ?? $cells
        }
        next_grid = t1.grid.set(r_idx.to_u64(), Row.{ cells: $cells, wrapped: row.wrapped, dirty: True }) ?? t1.grid
        t2 = { ..t1, grid: next_grid, last_cp: cp }

        if c_idx + eff_w < t2.cols {
            { ..t2, cursor: Cursor.{ row: r_idx, col: c_idx + eff_w, pending_wrap: False } }
        } else {
            { ..t2, cursor: Cursor.{ row: r_idx, col: t2.cols - 1, pending_wrap: t2.modes.auto_wrap } }
        }
    }
}

enter_alt_screen : Terminal, Bool -> Terminal
enter_alt_screen = |self, save_cursor| {
    if self.modes.alt_screen {
        self
    } else {
        t_saved = if save_cursor {
            { ..self, saved_normal_cursor: self.cursor, saved_normal_style: self.style }
        } else {
            self
        }
        alt_grid = List.repeat(Row.blank(self.cols), self.rows.to_u64())
        {
            ..t_saved,
            saved_normal_grid: self.grid,
            grid: alt_grid,
            cursor: Cursor.origin(),
            scroll_top: 0,
            scroll_bottom: self.rows - 1,
            modes: { ..self.modes, alt_screen: True },
            full_dirty: True,
        }
    }
}

exit_alt_screen : Terminal, Bool -> Terminal
exit_alt_screen = |self, restore_cursor| {
    if !self.modes.alt_screen {
        self
    } else {
        restored_grid = if self.saved_normal_grid.len() == self.rows.to_u64() {
            var $marked = List.with_capacity(self.rows.to_u64())
            for r in self.saved_normal_grid {
                $marked = $marked.append({ ..r, dirty: True })
            }
            $marked
        } else {
            Reflow.resize_alt(self.saved_normal_grid, self.cols, self.rows)
        }
        next_cur = if restore_cursor {
            Cursor.{
                row: clamp_u32(self.saved_normal_cursor.row, 0, self.rows - 1),
                col: clamp_u32(self.saved_normal_cursor.col, 0, self.cols - 1),
                pending_wrap: False,
            }
        } else {
            Cursor.{
                row: clamp_u32(self.cursor.row, 0, self.rows - 1),
                col: clamp_u32(self.cursor.col, 0, self.cols - 1),
                pending_wrap: False,
            }
        }
        next_style = if (restore_cursor) self.saved_normal_style else self.style
        {
            ..self,
            grid: restored_grid,
            saved_normal_grid: [],
            cursor: next_cur,
            style: next_style,
            scroll_top: 0,
            scroll_bottom: self.rows - 1,
            modes: { ..self.modes, alt_screen: False },
            full_dirty: True,
        }
    }
}

apply_dec_private_mode : Terminal, U32, Bool -> Terminal
apply_dec_private_mode = |self, mode, enabled| {
    match mode {
        1 => { ..self, modes: { ..self.modes, app_cursor_keys: enabled } }
        6 => {
            next_row = if (enabled) self.scroll_top else 0
            {
                ..self,
                modes: { ..self.modes, origin_mode: enabled },
                cursor: Cursor.{ row: next_row, col: 0, pending_wrap: False },
            }
        }
        7 => { ..self, modes: { ..self.modes, auto_wrap: enabled } }
        25 => { ..self, modes: { ..self.modes, cursor_visible: enabled } }
        47 => if (enabled) enter_alt_screen(self, False) else exit_alt_screen(self, False)
        1000 => { ..self, modes: { ..self.modes, mouse_mode: if (enabled) 1000 else 0 } }
        1002 => { ..self, modes: { ..self.modes, mouse_mode: if (enabled) 1002 else 0 } }
        1003 => { ..self, modes: { ..self.modes, mouse_mode: if (enabled) 1003 else 0 } }
        1006 => { ..self, modes: { ..self.modes, sgr_mouse: enabled } }
        1047 => if (enabled) enter_alt_screen(self, False) else exit_alt_screen(self, False)
        1048 => {
            if enabled {
                { ..self, saved_cursor: self.cursor, saved_style: self.style }
            } else {
                {
                    ..self,
                    cursor: Cursor.{
                        row: clamp_u32(self.saved_cursor.row, 0, self.rows - 1),
                        col: clamp_u32(self.saved_cursor.col, 0, self.cols - 1),
                        pending_wrap: False,
                    },
                    style: self.saved_style,
                }
            }
        }
        1049 => if (enabled) enter_alt_screen(self, True) else exit_alt_screen(self, True)
        2004 => { ..self, modes: { ..self.modes, bracketed_paste: enabled } }
        _ => self
    }
}

apply_csi : Terminal, U8, U8, List(U32), U8 -> Terminal
apply_csi = |self, priv, inter, params, final_byte| {
    if priv == 0x3f {
        if final_byte == 104 or final_byte == 108 {
            enabled = final_byte == 104
            var $t = self
            for m in params {
                $t = apply_dec_private_mode($t, m, enabled)
            }
            $t
        } else {
            self
        }
    } else if priv == 0x3e {
        if final_byte == 99 {
            reply = "\u(001b)[>0;10;1c".to_utf8()
            { ..self, pending_replies: self.pending_replies.concat(reply) }
        } else {
            self
        }
    } else if priv != 0 {
        self
    } else if inter == 0x20 and final_byte == 113 {
        st = (param_raw(params, 0, 2)).to_u8_wrap()
        clamped = if (st > 6) 2 else st
        { ..self, modes: { ..self.modes, cursor_style: clamped } }
    } else if inter != 0 {
        self
    } else {
        match final_byte {
            65 => {
                n = param_or(params, 0, 1)
                top_lim = if (self.cursor.row >= self.scroll_top and self.cursor.row <= self.scroll_bottom) self.scroll_top else 0
                next_row = if (self.cursor.row > top_lim + n) self.cursor.row - n else top_lim
                { ..self, cursor: Cursor.{ row: next_row, col: self.cursor.col, pending_wrap: False } }
            }
            66 => {
                n = param_or(params, 0, 1)
                bot_lim = if (self.cursor.row >= self.scroll_top and self.cursor.row <= self.scroll_bottom) self.scroll_bottom else self.rows - 1
                next_row = if (self.cursor.row + n < bot_lim) self.cursor.row + n else bot_lim
                { ..self, cursor: Cursor.{ row: next_row, col: self.cursor.col, pending_wrap: False } }
            }
            67 => {
                n = param_or(params, 0, 1)
                next_col = if (self.cursor.col + n < self.cols - 1) self.cursor.col + n else self.cols - 1
                { ..self, cursor: Cursor.{ row: self.cursor.row, col: next_col, pending_wrap: False } }
            }
            68 => {
                n = param_or(params, 0, 1)
                next_col = if (self.cursor.col > n) self.cursor.col - n else 0
                { ..self, cursor: Cursor.{ row: self.cursor.row, col: next_col, pending_wrap: False } }
            }
            69 => {
                n = param_or(params, 0, 1)
                next_row = if (self.cursor.row + n < self.rows - 1) self.cursor.row + n else self.rows - 1
                { ..self, cursor: Cursor.{ row: next_row, col: 0, pending_wrap: False } }
            }
            70 => {
                n = param_or(params, 0, 1)
                next_row = if (self.cursor.row > n) self.cursor.row - n else 0
                { ..self, cursor: Cursor.{ row: next_row, col: 0, pending_wrap: False } }
            }
            71 | 96 => {
                col1 = param_or(params, 0, 1)
                next_col = clamp_u32(col1 - 1, 0, self.cols - 1)
                { ..self, cursor: Cursor.{ row: self.cursor.row, col: next_col, pending_wrap: False } }
            }
            72 | 102 => {
                row1 = param_or(params, 0, 1)
                col1 = param_or(params, 1, 1)
                base_row = if (self.modes.origin_mode) self.scroll_top else 0
                max_row = if (self.modes.origin_mode) self.scroll_bottom else self.rows - 1
                next_row = clamp_u32(base_row + row1 - 1, base_row, max_row)
                next_col = clamp_u32(col1 - 1, 0, self.cols - 1)
                { ..self, cursor: Cursor.{ row: next_row, col: next_col, pending_wrap: False } }
            }
            74 => erase_display(self, param_raw(params, 0, 0))
            75 => erase_line(self, param_raw(params, 0, 0))
            76 => {
                if self.cursor.row >= self.scroll_top and self.cursor.row <= self.scroll_bottom {
                    n = param_or(params, 0, 1)
                    scroll_region_down_from(self, self.cursor.row, self.scroll_bottom, n)
                } else {
                    self
                }
            }
            77 => {
                if self.cursor.row >= self.scroll_top and self.cursor.row <= self.scroll_bottom {
                    n = param_or(params, 0, 1)
                    scroll_region_up_from(self, self.cursor.row, self.scroll_bottom, n)
                } else {
                    self
                }
            }
            64 => insert_chars_in_row(self, param_or(params, 0, 1))
            80 => delete_chars_in_row(self, param_or(params, 0, 1))
            83 => scroll_region_up_from(self, self.scroll_top, self.scroll_bottom, param_or(params, 0, 1))
            84 => scroll_region_down_from(self, self.scroll_top, self.scroll_bottom, param_or(params, 0, 1))
            88 => erase_chars_in_row(self, param_or(params, 0, 1))
            98 => {
                n = clamp_u32(param_or(params, 0, 1), 1, self.cols * self.rows)
                var $t = self
                var $i = 0.U32
                while $i < n {
                    $t = print_cp($t, $t.last_cp)
                    $i = $i + 1
                }
                $t
            }
            99 => {
                if param_raw(params, 0, 0) == 0 {
                    reply = "\u(001b)[?62;22c".to_utf8()
                    { ..self, pending_replies: self.pending_replies.concat(reply) }
                } else {
                    self
                }
            }
            100 => {
                row1 = param_or(params, 0, 1)
                next_row = clamp_u32(row1 - 1, 0, self.rows - 1)
                { ..self, cursor: Cursor.{ row: next_row, col: self.cursor.col, pending_wrap: False } }
            }
            104 | 108 => {
                enabled = final_byte == 104
                var $t = self
                for m in params {
                    if m == 4 {
                        $t = { ..$t, modes: { ..$t.modes, insert_mode: enabled } }
                    }
                }
                $t
            }
            109 => { ..self, style: apply_sgr(self.style, params) }
            110 => {
                code = param_raw(params, 0, 0)
                if code == 5 {
                    { ..self, pending_replies: self.pending_replies.concat("\u(001b)[0n".to_utf8()) }
                } else if code == 6 {
                    r_str = (self.cursor.row + 1).to_str()
                    c_str = (self.cursor.col + 1).to_str()
                    reply = "\u(001b)[${r_str};${c_str}R".to_utf8()
                    { ..self, pending_replies: self.pending_replies.concat(reply) }
                } else {
                    self
                }
            }
            114 => {
                t1 = param_or(params, 0, 1)
                b1 = param_or(params, 1, self.rows)
                top = clamp_u32(t1 - 1, 0, self.rows - 1)
                bot = clamp_u32(b1 - 1, 0, self.rows - 1)
                if top < bot {
                    home_row = if (self.modes.origin_mode) top else 0
                    {
                        ..self,
                        scroll_top: top,
                        scroll_bottom: bot,
                        cursor: Cursor.{ row: home_row, col: 0, pending_wrap: False },
                    }
                } else {
                    self
                }
            }
            115 => { ..self, saved_cursor: self.cursor, saved_style: self.style }
            117 => {
                {
                    ..self,
                    cursor: Cursor.{
                        row: clamp_u32(self.saved_cursor.row, 0, self.rows - 1),
                        col: clamp_u32(self.saved_cursor.col, 0, self.cols - 1),
                        pending_wrap: False,
                    },
                    style: self.saved_style,
                }
            }
            _ => self
        }
    }
}

apply_esc : Terminal, U8, U8 -> Terminal
apply_esc = |self, inter, final_byte| {
    if inter == 0x28 {
        if final_byte == 0x30 {
            { ..self, modes: { ..self.modes, dec_line_drawing: True } }
        } else if final_byte == 0x42 {
            { ..self, modes: { ..self.modes, dec_line_drawing: False } }
        } else {
            self
        }
    } else if inter != 0 {
        self
    } else {
        match final_byte {
            55 => { ..self, saved_cursor: self.cursor, saved_style: self.style }
            56 => {
                {
                    ..self,
                    cursor: Cursor.{
                        row: clamp_u32(self.saved_cursor.row, 0, self.rows - 1),
                        col: clamp_u32(self.saved_cursor.col, 0, self.cols - 1),
                        pending_wrap: False,
                    },
                    style: self.saved_style,
                }
            }
            68 => line_feed(self)
            69 => line_feed({ ..self, cursor: { ..self.cursor, col: 0, pending_wrap: False } })
            77 => reverse_index(self)
            99 => Terminal.init(self.cols, self.rows, self.scrollback_cap)
            _ => self
        }
    }
}

apply_osc : Terminal, List(U8) -> Terminal
apply_osc = |self, payload| {
    var $semi = 0.U64
    var $found = False
    for b in payload {
        if b == 0x3b {
            $found = True
            break
        }
        $semi = $semi + 1
    }
    if !$found {
        self
    } else {
        cmd_bytes = payload.take_first($semi)
        cmd = Str.from_utf8(cmd_bytes) ?? ""
        if cmd == "0" or cmd == "2" {
            title_bytes = payload.drop_first($semi + 1)
            next_title = Str.from_utf8(title_bytes) ?? ""
            { ..self, title: next_title, title_seq: self.title_seq + 1 }
        } else {
            self
        }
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
        CsiDispatch(priv, inter, params, final_byte) => apply_csi(self, priv, inter, params, final_byte)
        EscDispatch(inter, final_byte) => apply_esc(self, inter, final_byte)
        OscDispatch(payload) => apply_osc(self, payload)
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

row_by_abs_index : Terminal, U64 -> Row
row_by_abs_index = |self, abs_row| {
    if self.modes.alt_screen {
        self.grid.get(abs_row) ?? Row.blank(self.cols)
    } else {
        sb_len = self.scrollback.len()
        if abs_row < sb_len {
            self.scrollback.get(abs_row) ?? Row.blank(self.cols)
        } else {
            self.grid.get(abs_row - sb_len) ?? Row.blank(self.cols)
        }
    }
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
    last_cp : U32,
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
            last_cp: 32,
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
        } else if self.modes.alt_screen {
            next_alt = Reflow.resize_alt(self.grid, next_cols, next_rows)
            saved_reflow = Reflow.reflow_normal(
                self.scrollback,
                self.saved_normal_grid,
                next_cols,
                next_rows,
                self.scrollback_cap,
                self.saved_normal_cursor,
            )
            clamped_row = clamp_u32(self.cursor.row, 0, next_rows - 1)
            clamped_col = clamp_u32(self.cursor.col, 0, next_cols - 1)
            {
                ..self,
                cols: next_cols,
                rows: next_rows,
                grid: next_alt,
                scrollback: saved_reflow.scrollback,
                saved_normal_grid: saved_reflow.grid,
                saved_normal_cursor: saved_reflow.cursor,
                saved_cursor: Cursor.{
                    row: clamp_u32(self.saved_cursor.row, 0, next_rows - 1),
                    col: clamp_u32(self.saved_cursor.col, 0, next_cols - 1),
                    pending_wrap: False,
                },
                cursor: Cursor.{ row: clamped_row, col: clamped_col, pending_wrap: False },
                scroll_top: 0,
                scroll_bottom: next_rows - 1,
                full_dirty: True,
            }
        } else {
            res = Reflow.reflow_normal(
                self.scrollback,
                self.grid,
                next_cols,
                next_rows,
                self.scrollback_cap,
                self.cursor,
            )
            {
                ..self,
                cols: next_cols,
                rows: next_rows,
                scrollback: res.scrollback,
                grid: res.grid,
                cursor: res.cursor,
                saved_cursor: Cursor.{
                    row: clamp_u32(self.saved_cursor.row, 0, next_rows - 1),
                    col: clamp_u32(self.saved_cursor.col, 0, next_cols - 1),
                    pending_wrap: False,
                },
                scroll_top: 0,
                scroll_bottom: next_rows - 1,
                full_dirty: True,
            }
        }
    }

    extract_text : Terminal, U32, U32, U32, U32 -> List(U8)
    extract_text = |self, raw_sr, raw_sc, raw_er, raw_ec| {
        total_rows = if (self.modes.alt_screen) self.rows.to_u64() else self.scrollback.len() + self.rows.to_u64()
        if total_rows == 0 {
            []
        } else {
            max_r = (total_rows - 1).to_u32_wrap()
            max_c = self.cols - 1
            sr0 = clamp_u32(raw_sr, 0, max_r)
            sc0 = clamp_u32(raw_sc, 0, max_c)
            er0 = clamp_u32(raw_er, 0, max_r)
            ec0 = clamp_u32(raw_ec, 0, max_c)
            swapped = sr0 > er0 or (sr0 == er0 and sc0 > ec0)
            sr = if (swapped) er0 else sr0
            sc = if (swapped) ec0 else sc0
            er = if (swapped) sr0 else er0
            ec = if (swapped) sc0 else ec0

            var $out = []
            var $r = sr
            while $r <= er {
                row = row_by_abs_index(self, $r.to_u64())
                col_start = if ($r == sr) sc else 0
                raw_col_end = if ($r == er) ec else max_c
                var $col_end = raw_col_end
                if !row.wrapped or $r == er {
                    var $trimmed = col_start
                    var $scan = col_start
                    while $scan <= raw_col_end {
                        cell = row.cells.get($scan.to_u64()) ?? Cell.blank()
                        if cell.cp != 32 or cell.width == 0 {
                            $trimmed = $scan + 1
                        }
                        $scan = $scan + 1
                    }
                    if $trimmed == col_start {
                        $col_end = 0
                    } else {
                        $col_end = $trimmed - 1
                    }
                    if $trimmed > col_start {
                        var $c = col_start
                        while $c <= $col_end {
                            cell = row.cells.get($c.to_u64()) ?? Cell.blank()
                            if cell.width > 0 {
                                $out = encode_utf8_cp($out, cell.cp)
                            }
                            $c = $c + 1
                        }
                    }
                } else {
                    var $c = col_start
                    while $c <= raw_col_end {
                        cell = row.cells.get($c.to_u64()) ?? Cell.blank()
                        if cell.width > 0 {
                            $out = encode_utf8_cp($out, cell.cp)
                        }
                        $c = $c + 1
                    }
                }
                if $r < er and !row.wrapped {
                    $out = $out.append(10)
                }
                $r = $r + 1
            }
            $out
        }
    }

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
