import Cell
import Color
import Cursor
import Modes
import Row

push_u16 : List(U8), U16 -> List(U8)
push_u16 = |buf, v| {
    b0 = (v % 256).to_u8_wrap()
    b1 = (v // 256).to_u8_wrap()
    buf.append(b0).append(b1)
}

push_u32 : List(U8), U32 -> List(U8)
push_u32 = |buf, v| {
    b0 = (v % 256).to_u8_wrap()
    b1 = ((v // 256) % 256).to_u8_wrap()
    b2 = ((v // 65536) % 256).to_u8_wrap()
    b3 = (v // 16777216).to_u8_wrap()
    buf.append(b0).append(b1).append(b2).append(b3)
}

push_color : List(U8), Color -> List(U8)
push_color = |buf, color| {
    match color {
        Default => buf.append(0).append(0).append(0).append(0)
        Indexed(idx) => buf.append(1).append(idx).append(0).append(0)
        Rgb(r, g, b) => buf.append(2).append(r).append(g).append(b)
    }
}

push_cell : List(U8), Cell -> List(U8)
push_cell = |buf, cell| {
    b1 = push_u32(buf, cell.cp)
    b2 = push_color(b1, cell.fg)
    b3 = push_color(b2, cell.bg)
    b4 = push_u16(b3, cell.attrs)
    b4.append(cell.width).append(0)
}

mode_flags : Modes -> U8
mode_flags = |m| {
    f0 = if (m.cursor_visible) 1.U8 else 0.U8
    f1 = if (m.alt_screen) 2.U8 else 0.U8
    f2 = if (m.app_cursor_keys) 4.U8 else 0.U8
    f3 = if (m.bracketed_paste) 8.U8 else 0.U8
    f4 = if (m.mouse_mode > 0) 16.U8 else 0.U8
    f5 = if (m.sgr_mouse) 32.U8 else 0.U8
    f0 + f1 + f2 + f3 + f4 + f5
}

FrameCodec :: [].{
    encode_frame : U32, U32, Cursor, Modes, List(Row), U32, U32, U32, Bool -> List(U8)
    encode_frame = |cols, rows, cursor, modes, visible, scrollback_len, offset, title_seq, force_full| {
        var $dirty_count = 0.U32
        for r in visible {
            if force_full or r.dirty {
                $dirty_count = $dirty_count + 1
            }
        }
        row_stride = 5 + cols.to_u64() * 16
        cap = 36 + $dirty_count.to_u64() * row_stride
        var $buf = List.with_capacity(cap)
        $buf = push_u32($buf, cols)
        $buf = push_u32($buf, rows)
        $buf = push_u32($buf, cursor.row)
        $buf = push_u32($buf, cursor.col)
        $buf = push_u32($buf, scrollback_len)
        $buf = push_u32($buf, offset)
        $buf = push_u32($buf, $dirty_count)
        $buf = $buf.append(mode_flags(modes))
        $buf = $buf.append(modes.cursor_style)
        $buf = push_u16($buf, 0)
        $buf = push_u32($buf, title_seq)
        var $row_idx = 0.U32
        for r in visible {
            if force_full or r.dirty {
                $buf = push_u32($buf, $row_idx)
                row_flag = if (r.wrapped) 1.U8 else 0.U8
                $buf = $buf.append(row_flag)
                var $col_idx = 0.U32
                for cell in r.cells {
                    if $col_idx < cols {
                        $buf = push_cell($buf, cell)
                        $col_idx = $col_idx + 1
                    }
                }
                while $col_idx < cols {
                    $buf = push_cell($buf, Cell.blank())
                    $col_idx = $col_idx + 1
                }
            }
            $row_idx = $row_idx + 1
        }
        $buf
    }
}
