import Modes

has_shift : U8 -> Bool
has_shift = |m| (m % 2) == 1

has_alt : U8 -> Bool
has_alt = |m| ((m // 2) % 2) == 1

has_ctrl : U8 -> Bool
has_ctrl = |m| ((m // 4) % 2) == 1

xterm_mod_param : U8 -> U8
xterm_mod_param = |mods| {
    s = if (has_shift(mods)) 1.U8 else 0.U8
    a = if (has_alt(mods)) 2.U8 else 0.U8
    c = if (has_ctrl(mods)) 4.U8 else 0.U8
    1 + s + a + c
}

u32_to_ascii : U32 -> List(U8)
u32_to_ascii = |n| n.to_str().to_utf8()

csi_letter : U8, U8, Bool -> List(U8)
csi_letter = |letter, mods, app_mode| {
    mod_p = xterm_mod_param(mods)
    if mod_p > 1 {
        [0x1b, 0x5b, 0x31, 0x3b].concat(u32_to_ascii(mod_p.to_u32())).append(letter)
    } else if app_mode {
        [0x1b, 0x4f, letter]
    } else {
        [0x1b, 0x5b, letter]
    }
}

csi_tilde : U32, U8 -> List(U8)
csi_tilde = |code, mods| {
    mod_p = xterm_mod_param(mods)
    if mod_p > 1 {
        [0x1b, 0x5b].concat(u32_to_ascii(code)).append(0x3b).concat(u32_to_ascii(mod_p.to_u32())).append(0x7e)
    } else {
        [0x1b, 0x5b].concat(u32_to_ascii(code)).append(0x7e)
    }
}

ss3_or_csi : U8, U8 -> List(U8)
ss3_or_csi = |letter, mods| {
    mod_p = xterm_mod_param(mods)
    if mod_p > 1 {
        [0x1b, 0x5b, 0x31, 0x3b].concat(u32_to_ascii(mod_p.to_u32())).append(letter)
    } else {
        [0x1b, 0x4f, letter]
    }
}

ctrl_byte : U8 -> Try(U8, [NotCtrl])
ctrl_byte = |b| {
    if b >= 97 and b <= 122 {
        Ok(b - 96)
    } else if b >= 65 and b <= 90 {
        Ok(b - 64)
    } else if b == 32 or b == 64 or b == 50 {
        Ok(0)
    } else if b == 91 or b == 51 {
        Ok(27)
    } else if b == 92 or b == 52 {
        Ok(28)
    } else if b == 93 or b == 53 {
        Ok(29)
    } else if b == 94 or b == 54 {
        Ok(30)
    } else if b == 95 or b == 47 or b == 55 {
        Ok(31)
    } else if b == 56 {
        Ok(127)
    } else {
        Err(NotCtrl)
    }
}

with_alt : Bool, List(U8) -> List(U8)
with_alt = |alt, seq| {
    if alt and seq.len() > 0 {
        [0x1b].concat(seq)
    } else {
        seq
    }
}

KeyEncoder :: [].{
    encode_key : Str, U8, Modes -> List(U8)
    encode_key = |key, mods, modes| {
        ctrl = has_ctrl(mods)
        alt = has_alt(mods)
        shift = has_shift(mods)
        match key {
            "Enter" => with_alt(alt, [13])
            "Tab" => {
                if shift {
                    [0x1b, 0x5b, 0x5a]
                } else {
                    with_alt(alt, [9])
                }
            }
            "Escape" => with_alt(alt, [27])
            "Backspace" => {
                base = if (ctrl) [8.U8] else [127.U8]
                with_alt(alt, base)
            }
            "ArrowUp" => csi_letter(65, mods, modes.app_cursor_keys)
            "ArrowDown" => csi_letter(66, mods, modes.app_cursor_keys)
            "ArrowRight" => csi_letter(67, mods, modes.app_cursor_keys)
            "ArrowLeft" => csi_letter(68, mods, modes.app_cursor_keys)
            "Home" => csi_letter(72, mods, modes.app_cursor_keys)
            "End" => csi_letter(70, mods, modes.app_cursor_keys)
            "Insert" => csi_tilde(2, mods)
            "Delete" => csi_tilde(3, mods)
            "PageUp" => csi_tilde(5, mods)
            "PageDown" => csi_tilde(6, mods)
            "F1" => ss3_or_csi(80, mods)
            "F2" => ss3_or_csi(81, mods)
            "F3" => ss3_or_csi(82, mods)
            "F4" => ss3_or_csi(83, mods)
            "F5" => csi_tilde(15, mods)
            "F6" => csi_tilde(17, mods)
            "F7" => csi_tilde(18, mods)
            "F8" => csi_tilde(19, mods)
            "F9" => csi_tilde(20, mods)
            "F10" => csi_tilde(21, mods)
            "F11" => csi_tilde(23, mods)
            "F12" => csi_tilde(24, mods)
            _ => {
                bytes = key.to_utf8()
                if bytes.len() == 1 {
                    b = bytes.get(0) ?? 0
                    if ctrl {
                        match ctrl_byte(b) {
                            Ok(cb) => with_alt(alt, [cb])
                            Err(_) => []
                        }
                    } else {
                        with_alt(alt, bytes)
                    }
                } else if bytes.len() > 1 and !ctrl {
                    with_alt(alt, bytes)
                } else {
                    []
                }
            }
        }
    }

    encode_paste : List(U8), Modes -> List(U8)
    encode_paste = |bytes, modes| {
        var $normalized = List.with_capacity(bytes.len())
        var $prev_cr = False
        for b in bytes {
            if b == 13 {
                $normalized = $normalized.append(13)
                $prev_cr = True
            } else if b == 10 {
                if !$prev_cr {
                    $normalized = $normalized.append(13)
                }
                $prev_cr = False
            } else {
                $normalized = $normalized.append(b)
                $prev_cr = False
            }
        }
        if modes.bracketed_paste {
            [0x1b, 0x5b, 0x32, 0x30, 0x30, 0x7e]
                .concat($normalized)
                .concat([0x1b, 0x5b, 0x32, 0x30, 0x31, 0x7e])
        } else {
            $normalized
        }
    }

    encode_wheel : I32, U32, U32, Modes -> List(U8)
    encode_wheel = |delta, col, row, modes| {
        if delta == 0 {
            []
        } else {
            up = delta < 0
            steps_i = if (up) 0 - delta else delta
            steps = if (steps_i > 10) 10 else steps_i
            if modes.mouse_mode > 0 {
                btn = if (up) 64.U32 else 65.U32
                var $out = []
                var $i = 0.I32
                while $i < steps {
                    if modes.sgr_mouse {
                        seq = [0x1b, 0x5b, 0x3c]
                            .concat(u32_to_ascii(btn))
                            .append(0x3b)
                            .concat(u32_to_ascii(col + 1))
                            .append(0x3b)
                            .concat(u32_to_ascii(row + 1))
                            .append(0x4d)
                        $out = $out.concat(seq)
                    } else {
                        cb = (btn + 32).to_u8_wrap()
                        cx = (if (col + 33 > 255) 255 else col + 33).to_u8_wrap()
                        cy = (if (row + 33 > 255) 255 else row + 33).to_u8_wrap()
                        $out = $out.concat([0x1b, 0x5b, 0x4d, cb, cx, cy])
                    }
                    $i = $i + 1
                }
                $out
            } else if modes.alt_screen {
                key = if (up) "ArrowUp" else "ArrowDown"
                one = KeyEncoder.encode_key(key, 0, modes)
                var $out = []
                var $i = 0.I32
                while $i < steps {
                    $out = $out.concat(one)
                    $i = $i + 1
                }
                $out
            } else {
                []
            }
        }
    }
}

expect {
    m = Modes.default()
    KeyEncoder.encode_key("a", 0, m) == [97]
}

expect {
    m = Modes.default()
    KeyEncoder.encode_key("c", 4, m) == [3]
}

expect {
    m = Modes.default()
    KeyEncoder.encode_key("w", 4, m) == [23]
}

expect {
    m = Modes.default()
    KeyEncoder.encode_key(" ", 4, m) == [0]
}

expect {
    m = Modes.default()
    KeyEncoder.encode_key("Enter", 0, m) == [13]
}

expect {
    m = { ..Modes.default(), app_cursor_keys: True }
    KeyEncoder.encode_key("ArrowUp", 0, m) == [27, 79, 65]
}

expect {
    m = { ..Modes.default(), bracketed_paste: True }
    KeyEncoder.encode_paste("a\nb".to_utf8(), m) == "\u(001b)[200~a\rb\u(001b)[201~".to_utf8()
}
