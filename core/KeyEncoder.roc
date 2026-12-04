import Modes

has_shift : U8 -> Bool
has_shift = |mods| U8.bitwise_and(mods, 1) != 0

has_alt : U8 -> Bool
has_alt = |mods| U8.bitwise_and(mods, 2) != 0

has_ctrl : U8 -> Bool
has_ctrl = |mods| U8.bitwise_and(mods, 4) != 0

xterm_mod_param : U8 -> U8
xterm_mod_param = |mods| {
	shift_bit = if (has_shift(mods)) 1.U8 else 0.U8
	alt_bit = if (has_alt(mods)) 2.U8 else 0.U8
	ctrl_bit = if (has_ctrl(mods)) 4.U8 else 0.U8
	1 + shift_bit + alt_bit + ctrl_bit
}

csi_letter : { letter : U8, mods : U8, cursor_keys : Modes.CursorKeyMode } -> List(U8)
csi_letter = |{ letter, mods, cursor_keys }| {
	mod_param = xterm_mod_param(mods)
	if mod_param > 1 {
		"\u(001b)[1;${mod_param.to_str()}".to_utf8().append(letter)
	} else {
		match cursor_keys {
			Application => [0x1b, 'O', letter]
			Normal => [0x1b, '[', letter]
		}
	}
}

csi_tilde : { code : U32, mods : U8 } -> List(U8)
csi_tilde = |{ code, mods }| {
	mod_param = xterm_mod_param(mods)
	if mod_param > 1 {
		"\u(001b)[${code.to_str()};${mod_param.to_str()}~".to_utf8()
	} else {
		"\u(001b)[${code.to_str()}~".to_utf8()
	}
}

ss3_or_csi : { letter : U8, mods : U8 } -> List(U8)
ss3_or_csi = |{ letter, mods }| {
	mod_param = xterm_mod_param(mods)
	if mod_param > 1 {
		"\u(001b)[1;${mod_param.to_str()}".to_utf8().append(letter)
	} else {
		[0x1b, 'O', letter]
	}
}

ctrl_byte : U8 -> Try(U8, [NotCtrl])
ctrl_byte = |byte|
	if byte >= 'a' and byte <= 'z' {
		Ok(byte - 96)
	} else if byte >= 'A' and byte <= 'Z' {
		Ok(byte - 64)
	} else {
		match byte {
			' ' | '@' | '2' | '`' => Ok(0)
			'[' | '3' => Ok(27)
			'\\' | '4' => Ok(28)
			']' | '5' => Ok(29)
			'^' | '6' => Ok(30)
			'_' | '/' | '7' => Ok(31)
			'8' => Ok(127)
			_ => Err(NotCtrl)
		}
	}

is_single_multibyte_utf8 : List(U8) -> Bool
is_single_multibyte_utf8 = |bytes|
	match bytes {
		[first, ..] =>
			if first >= 0xc2 and first <= 0xdf {
				bytes.len() == 2
			} else if first >= 0xe0 and first <= 0xef {
				bytes.len() == 3
			} else if first >= 0xf0 and first <= 0xf4 {
				bytes.len() == 4
			} else {
				False
			}
		[] => False
	}

with_alt : { alt : Bool, seq : List(U8) } -> List(U8)
with_alt = |{ alt, seq }|
	if alt and seq.len() > 0 {
		List.join([[0x1b], seq])
	} else {
		seq
	}

encode_sgr_mouse : { button_code : U32, col : U32, row : U32, suffix : Str } -> List(U8)
encode_sgr_mouse = |{ button_code, col, row, suffix }|
	"\u(001b)[<${button_code.to_str()};${(col + 1).to_str()};${(row + 1).to_str()}${suffix}".to_utf8()

encode_legacy_mouse : { button_code : U32, col : U32, row : U32 } -> List(U8)
encode_legacy_mouse = |{ button_code, col, row }| {
	cb = (button_code + 32).to_u8_wrap()
	cx = U32.min(col + 33, 255).to_u8_wrap()
	cy = U32.min(row + 33, 255).to_u8_wrap()
	[0x1b, '[', 'M', cb, cx, cy]
}

repeat_bytes : List(U8), U32 -> List(U8)
repeat_bytes = |chunk, count| {
	var $out = List.with_capacity(chunk.len() * count.to_u64())
	for _ in 0..<count {
		for byte in chunk {
			$out = $out.append(byte)
		}
	}
	$out
}

KeyEncoder :: [].{
	MouseEventKind := [
		Press,
		Release,
		Motion,
	].{
		is_eq : _

		from_byte : U8 -> Try(MouseEventKind, [InvalidMouseEventKind])
		from_byte = |byte|
			match byte {
				0 => Ok(Press)
				1 => Ok(Release)
				2 => Ok(Motion)
				_ => Err(InvalidMouseEventKind)
			}
	}

	encode_key : { key : Str, mods : U8, modes : Modes } -> List(U8)
	encode_key = |{ key, mods, modes }| {
		ctrl = has_ctrl(mods)
		alt = has_alt(mods)
		shift = has_shift(mods)
		cursor_keys = modes.cursor_keys
		match key {
			"Enter" => with_alt({ alt, seq: [13] })
			"Tab" =>
				if shift {
					[0x1b, '[', 'Z']
				} else {
					with_alt({ alt, seq: [9] })
				}
			"Escape" => with_alt({ alt, seq: [27] })
			"Backspace" => {
				base = if (ctrl) [8.U8] else [127.U8]
				with_alt({ alt, seq: base })
			}
			"ArrowUp" => csi_letter({ letter: 'A', mods, cursor_keys })
			"ArrowDown" => csi_letter({ letter: 'B', mods, cursor_keys })
			"ArrowRight" => csi_letter({ letter: 'C', mods, cursor_keys })
			"ArrowLeft" => csi_letter({ letter: 'D', mods, cursor_keys })
			"Home" => csi_letter({ letter: 'H', mods, cursor_keys })
			"End" => csi_letter({ letter: 'F', mods, cursor_keys })
			"Insert" => csi_tilde({ code: 2, mods })
			"Delete" => csi_tilde({ code: 3, mods })
			"PageUp" => csi_tilde({ code: 5, mods })
			"PageDown" => csi_tilde({ code: 6, mods })
			"F1" => ss3_or_csi({ letter: 'P', mods })
			"F2" => ss3_or_csi({ letter: 'Q', mods })
			"F3" => ss3_or_csi({ letter: 'R', mods })
			"F4" => ss3_or_csi({ letter: 'S', mods })
			"F5" => csi_tilde({ code: 15, mods })
			"F6" => csi_tilde({ code: 17, mods })
			"F7" => csi_tilde({ code: 18, mods })
			"F8" => csi_tilde({ code: 19, mods })
			"F9" => csi_tilde({ code: 20, mods })
			"F10" => csi_tilde({ code: 21, mods })
			"F11" => csi_tilde({ code: 23, mods })
			"F12" => csi_tilde({ code: 24, mods })
			_ => {
				bytes = key.to_utf8()
				match bytes {
					[single] =>
						if ctrl {
							match ctrl_byte(single) {
								Ok(control) => with_alt({ alt, seq: [control] })
								Err(NotCtrl) => []
							}
						} else {
							with_alt({ alt, seq: bytes })
						}
					_ =>
						if is_single_multibyte_utf8(bytes) and !ctrl {
							with_alt({ alt, seq: bytes })
						} else {
							[]
						}
				}
			}
		}
	}

	encode_mouse : { button : U8, col : U32, row : U32, event_kind : KeyEncoder.MouseEventKind, mods : U8, modes : Modes } -> List(U8)
	encode_mouse = |{ button, col, row, event_kind, mods, modes }| {
		is_motion = event_kind == KeyEncoder.MouseEventKind.Motion
		if !modes.mouse_mode.is_active() or (is_motion and !modes.mouse_mode.tracks_motion()) {
			[]
		} else {
			mod_bits = (if (has_shift(mods)) 4.U32 else 0.U32)
				+ (if (has_alt(mods)) 8.U32 else 0.U32)
				+ (if (has_ctrl(mods)) 16.U32 else 0.U32)
			motion_bit = if (is_motion) 32.U32 else 0.U32
			is_release = event_kind == KeyEncoder.MouseEventKind.Release
			match modes.mouse_encoding {
				Sgr => {
					button_code = button.to_u32() + mod_bits + motion_bit
					suffix = if (is_release) "m" else "M"
					encode_sgr_mouse({ button_code, col, row, suffix })
				}
				Legacy => {
					base_btn = if (is_release) 3.U32 else button.to_u32()
					button_code = base_btn + mod_bits + motion_bit
					encode_legacy_mouse({ button_code, col, row })
				}
			}
		}
	}

	encode_paste : { bytes : List(U8), modes : Modes } -> List(U8)
	encode_paste = |{ bytes, modes }| {
		is_bracketed = match modes.paste_mode {
			Bracketed => True
			Raw => False
		}
		var $normalized = List.with_capacity(bytes.len())
		var $prev_cr = False
		for byte in bytes {
			if byte == 13 {
				$normalized = $normalized.append(13)
				$prev_cr = True
			} else if byte == 10 {
				if !$prev_cr {
					$normalized = $normalized.append(13)
				}
				$prev_cr = False
			} else if is_bracketed and byte == 0x1b {
				$prev_cr = False
			} else if is_bracketed and byte == 0x9b and $normalized.last() == Ok(0xc2) {
				$normalized = $normalized.drop_last(1)
				$prev_cr = False
			} else {
				$normalized = $normalized.append(byte)
				$prev_cr = False
			}
		}
		match modes.paste_mode {
			Bracketed => List.join(["\u(001b)[200~".to_utf8(), $normalized, "\u(001b)[201~".to_utf8()])
			Raw => $normalized
		}
	}

	encode_wheel : { delta : I32, col : U32, row : U32, modes : Modes } -> List(U8)
	encode_wheel = |{ delta, col, row, modes }|
		if delta == 0 {
			[]
		} else {
			is_up = delta < 0
			steps = if delta <= -10 {
				10.U32
			} else if is_up {
				(0 - delta).to_u32_wrap()
			} else if delta >= 10 {
				10.U32
			} else {
				delta.to_u32_wrap()
			}
			if modes.mouse_mode.is_active() {
				button_code = if (is_up) 64.U32 else 65.U32
				one = match modes.mouse_encoding {
					Sgr => encode_sgr_mouse({ button_code, col, row, suffix: "M" })
					Legacy => encode_legacy_mouse({ button_code, col, row })
				}
				repeat_bytes(one, steps)
			} else {
				match modes.screen {
					Alternate => {
						key = if (is_up) "ArrowUp" else "ArrowDown"
						one = KeyEncoder.encode_key({ key, mods: 0, modes })
						repeat_bytes(one, steps)
					}
					Normal => []
				}
			}
		}
}

## Standard keys, Ctrl chords, and modified function keys encode to VT sequences.
expect [
	("a", 0, [97]),
	("c", 4, [3]),
	("w", 4, [23]),
	(" ", 4, [0]),
	("Enter", 0, [13]),
	("F5", 4, "\u(001b)[15;5~".to_utf8()),
].all(|(key, mods, expected)| KeyEncoder.encode_key({ key, mods, modes: Modes.default }) == expected)

## Application cursor key mode encodes ArrowUp as SS3 A.
expect {
	modes = { ..Modes.default, cursor_keys: Modes.CursorKeyMode.Application }
	KeyEncoder.encode_key({ key: "ArrowUp", mods: 0, modes }) == [27, 'O', 'A']
}

## Bracketed paste normalizes LF to CR and wraps with CSI 200~/201~.
expect {
	modes = { ..Modes.default, paste_mode: Modes.PasteMode.Bracketed }
	KeyEncoder.encode_paste({ bytes: "a\nb".to_utf8(), modes }) == "\u(001b)[200~a\rb\u(001b)[201~".to_utf8()
}

## Bracketed paste strips ESC and UTF-8 C1 CSI sequences to prevent breakout.
expect {
	modes = { ..Modes.default, paste_mode: Modes.PasteMode.Bracketed }
	[
		("", ""),
		("\u(001b)", ""),
		("\u(009b)", ""),
		("hi\u(001b)[201~cmd\r", "hi[201~cmd\r"),
		("\u(001b)[200~nested\u(001b)[201~", "[200~nested[201~"),
		("\u(009b)201~cmd\r\n", "201~cmd\r"),
		("\u(001b)]52;c;YQ==\u(0007)ok", "]52;c;YQ==\u(0007)ok"),
		("a\r\u(001b)\nb", "a\r\rb"),
		("part1\u(001b)[20", "part1[20"),
		("1~cmd\r", "1~cmd\r"),
	].all(
		|(input, inner)|
			KeyEncoder.encode_paste({ bytes: input.to_utf8(), modes })
				== "\u(001b)[200~${inner}\u(001b)[201~".to_utf8(),
	)
}

## Bracketed paste blocks synthesized UTF-8 C1 CSI pairs across stripped bytes.
expect {
	modes = { ..Modes.default, paste_mode: Modes.PasteMode.Bracketed }
	open = "\u(001b)[200~".to_utf8()
	close = "\u(001b)[201~".to_utf8()
	[
		([0xc2, 0x1b, 0x9b], []),
		([0xc2, 0xc2, 0x9b, 0x9b], []),
		([0xc2, 0xc2, 0x9b], [0xc2]),
		([0xc2, 0x1b, 'a'], [0xc2, 'a']),
		([0xc2], [0xc2]),
		([0x9b], [0x9b]),
	].all(|(input, inner)|
		KeyEncoder.encode_paste({ bytes: input, modes }) == List.join([open, inner, close]))
}

## Bracketed paste preserves valid UTF-8 sequences containing 0x9b or 0xc2.
expect {
	modes = { ..Modes.default, paste_mode: Modes.PasteMode.Bracketed }
	open = "\u(001b)[200~".to_utf8()
	close = "\u(001b)[201~".to_utf8()
	[
		[0xc4, 0x9b],
		[0xc2, 0xa0],
		[0xc2, 0xa9],
		[0xe4, 0xb8, 0x9b],
		[0xf0, 0x9f, 0x98, 0x9b],
		"ě©丛😛".to_utf8(),
	].all(|utf8|
		KeyEncoder.encode_paste({ bytes: utf8, modes }) == List.join([open, utf8, close]))
}

## Raw paste normalizes newlines and preserves escape and UTF-8 bytes unchanged.
expect {
	modes = { ..Modes.default, paste_mode: Modes.PasteMode.Raw }
	input = "a\r\nb\nc\u(001b)[201~\u(009b)201~ě"
	expected = "a\rb\rc\u(001b)[201~\u(009b)201~ě"
	KeyEncoder.encode_paste({ bytes: input.to_utf8(), modes }) == expected.to_utf8()
}

## MouseEventKind decodes wire bytes 0..2 and rejects out-of-range values.
expect [
	(0, Ok(KeyEncoder.MouseEventKind.Press)),
	(1, Ok(KeyEncoder.MouseEventKind.Release)),
	(2, Ok(KeyEncoder.MouseEventKind.Motion)),
	(3, Err(InvalidMouseEventKind)),
].all(|(byte, expected)| KeyEncoder.MouseEventKind.from_byte(byte) == expected)

## Motion events are suppressed in Click mode and emitted in ButtonMotion mode.
expect {
	click_only = { ..Modes.default, mouse_mode: Modes.MouseMode.Click, mouse_encoding: Modes.MouseEncoding.Sgr }
	motion_modes = { ..Modes.default, mouse_mode: Modes.MouseMode.ButtonMotion, mouse_encoding: Modes.MouseEncoding.Sgr }
	no_motion = KeyEncoder.encode_mouse({ button: 0, col: 4, row: 2, event_kind: Motion, mods: 0, modes: click_only })
	with_motion = KeyEncoder.encode_mouse({ button: 0, col: 4, row: 2, event_kind: Motion, mods: 0, modes: motion_modes })
	no_motion == [] and with_motion == "\u(001b)[<32;5;3M".to_utf8()
}

## Wheel encoding clamps I32.min without signed negation overflow.
expect {
	alt_modes = { ..Modes.default, screen: Modes.ScreenBuffer.Alternate }
	res = KeyEncoder.encode_wheel({ delta: -2147483648, col: 0, row: 0, modes: alt_modes })
	res.len() == 30
}
