import KeyboardProtocol
import Modes

has_shift : U8 -> Bool
has_shift = |mods| U8.bitwise_and(mods, 1) != 0

has_alt : U8 -> Bool
has_alt = |mods| U8.bitwise_and(mods, 2) != 0

has_ctrl : U8 -> Bool
has_ctrl = |mods| U8.bitwise_and(mods, 4) != 0

has_meta : U8 -> Bool
has_meta = |mods| U8.bitwise_and(mods, 8) != 0

xterm_mod_param : U8 -> U8
xterm_mod_param = |mods| {
	shift_bit = if (has_shift(mods)) 1.U8 else 0.U8
	alt_bit = if (has_alt(mods)) 2.U8 else 0.U8
	ctrl_bit = if (has_ctrl(mods)) 4.U8 else 0.U8
	1 + shift_bit + alt_bit + ctrl_bit
}

enhanced_mod_param : U8 -> U8
enhanced_mod_param = |mods| {
	meta_bit = if (has_meta(mods)) 8.U8 else 0.U8
	xterm_mod_param(mods) + meta_bit
}

csi_u : { codepoint : U32, mod_param : U8 } -> List(U8)
csi_u = |{ codepoint, mod_param }|
	if mod_param > 1 {
		"\u(001b)[${codepoint.to_str()};${mod_param.to_str()}u".to_utf8()
	} else {
		"\u(001b)[${codepoint.to_str()}u".to_utf8()
	}

csi_modify_other : { mod_param : U8, codepoint : U32 } -> List(U8)
csi_modify_other = |{ mod_param, codepoint }|
	"\u(001b)[27;${mod_param.to_str()};${codepoint.to_str()}~".to_utf8()

csi_letter : { letter : U8, mod_param : U8, cursor_keys : Modes.CursorKeyMode } -> List(U8)
csi_letter = |{ letter, mod_param, cursor_keys }|
	if mod_param > 1 {
		"\u(001b)[1;${mod_param.to_str()}".to_utf8().append(letter)
	} else {
		match cursor_keys {
			Application => [0x1b, 'O', letter]
			Normal => [0x1b, '[', letter]
		}
	}

csi_tilde : { code : U32, mod_param : U8 } -> List(U8)
csi_tilde = |{ code, mod_param }|
	if mod_param > 1 {
		"\u(001b)[${code.to_str()};${mod_param.to_str()}~".to_utf8()
	} else {
		"\u(001b)[${code.to_str()}~".to_utf8()
	}

ss3_or_csi : { letter : U8, mod_param : U8 } -> List(U8)
ss3_or_csi = |{ letter, mod_param }|
	if mod_param > 1 {
		"\u(001b)[1;${mod_param.to_str()}".to_utf8().append(letter)
	} else {
		[0x1b, 'O', letter]
	}

encode_nav_or_fn_key : { key : Str, mod_param : U8, cursor_keys : Modes.CursorKeyMode } -> Try(List(U8), [NotNavOrFn])
encode_nav_or_fn_key = |{ key, mod_param, cursor_keys }|
	match key {
		"ArrowUp" => Ok(csi_letter({ letter: 'A', mod_param, cursor_keys }))
		"ArrowDown" => Ok(csi_letter({ letter: 'B', mod_param, cursor_keys }))
		"ArrowRight" => Ok(csi_letter({ letter: 'C', mod_param, cursor_keys }))
		"ArrowLeft" => Ok(csi_letter({ letter: 'D', mod_param, cursor_keys }))
		"Home" => Ok(csi_letter({ letter: 'H', mod_param, cursor_keys }))
		"End" => Ok(csi_letter({ letter: 'F', mod_param, cursor_keys }))
		"Insert" => Ok(csi_tilde({ code: 2, mod_param }))
		"Delete" => Ok(csi_tilde({ code: 3, mod_param }))
		"PageUp" => Ok(csi_tilde({ code: 5, mod_param }))
		"PageDown" => Ok(csi_tilde({ code: 6, mod_param }))
		"F1" => Ok(ss3_or_csi({ letter: 'P', mod_param }))
		"F2" => Ok(ss3_or_csi({ letter: 'Q', mod_param }))
		"F3" => Ok(ss3_or_csi({ letter: 'R', mod_param }))
		"F4" => Ok(ss3_or_csi({ letter: 'S', mod_param }))
		"F5" => Ok(csi_tilde({ code: 15, mod_param }))
		"F6" => Ok(csi_tilde({ code: 17, mod_param }))
		"F7" => Ok(csi_tilde({ code: 18, mod_param }))
		"F8" => Ok(csi_tilde({ code: 19, mod_param }))
		"F9" => Ok(csi_tilde({ code: 20, mod_param }))
		"F10" => Ok(csi_tilde({ code: 21, mod_param }))
		"F11" => Ok(csi_tilde({ code: 23, mod_param }))
		"F12" => Ok(csi_tilde({ code: 24, mod_param }))
		_ => Err(NotNavOrFn)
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

is_utf8_cont : U8 -> Bool
is_utf8_cont = |byte| byte >= 0x80 and byte <= 0xbf

decode_single_scalar : List(U8) -> Try(U32, [NotSingleScalar])
decode_single_scalar = |bytes|
	match bytes {
		[b0] =>
			if b0 < 0x80 {
				Ok(b0.to_u32())
			} else {
				Err(NotSingleScalar)
			}
		[b0, b1] =>
			if b0 >= 0xc2 and b0 <= 0xdf and is_utf8_cont(b1) {
				Ok((b0 - 0xc0).to_u32() * 64 + (b1 - 0x80).to_u32())
			} else {
				Err(NotSingleScalar)
			}
		[b0, b1, b2] =>
			if b0 >= 0xe0 and b0 <= 0xef and is_utf8_cont(b1) and is_utf8_cont(b2) {
				Ok((b0 - 0xe0).to_u32() * 4096 + (b1 - 0x80).to_u32() * 64 + (b2 - 0x80).to_u32())
			} else {
				Err(NotSingleScalar)
			}
		[b0, b1, b2, b3] =>
			if b0 >= 0xf0 and b0 <= 0xf4 and is_utf8_cont(b1) and is_utf8_cont(b2) and is_utf8_cont(b3) {
				Ok(
					(b0 - 0xf0).to_u32() * 262144
						+ (b1 - 0x80).to_u32() * 4096
						+ (b2 - 0x80).to_u32() * 64
						+ (b3 - 0x80).to_u32(),
				)
			} else {
				Err(NotSingleScalar)
			}
		_ => Err(NotSingleScalar)
	}

kitty_base_cp : { cp : U32, mod_param : U8 } -> U32
kitty_base_cp = |{ cp, mod_param }|
	if mod_param > 1 and cp >= 'A' and cp <= 'Z' {
		cp + 32
	} else {
		cp
	}

encode_legacy_scalar : { bytes : List(U8), mods : U8 } -> List(U8)
encode_legacy_scalar = |{ bytes, mods }| {
	ctrl = has_ctrl(mods)
	alt = has_alt(mods)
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

encode_legacy_key : { key : Str, mods : U8, modes : Modes } -> List(U8)
encode_legacy_key = |{ key, mods, modes }| {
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
		_ =>
			match encode_nav_or_fn_key({ key, mod_param: xterm_mod_param(mods), cursor_keys }) {
				Ok(seq) => seq
				Err(NotNavOrFn) => encode_legacy_scalar({ bytes: key.to_utf8(), mods })
			}
	}
}

encode_kitty_key : { key : Str, mods : U8, modes : Modes, report_all : Bool } -> List(U8)
encode_kitty_key = |{ key, mods, modes, report_all }| {
	mod_param = enhanced_mod_param(mods)
	has_non_shift = has_ctrl(mods) or has_alt(mods) or has_meta(mods)
	match key {
		"Escape" => csi_u({ codepoint: 27, mod_param })
		"Enter" => if (mod_param > 1 or report_all) csi_u({ codepoint: 13, mod_param }) else [13]
		"Tab" => if (mod_param > 1 or report_all) csi_u({ codepoint: 9, mod_param }) else [9]
		"Backspace" => if (mod_param > 1 or report_all) csi_u({ codepoint: 127, mod_param }) else [127]
		_ =>
			match encode_nav_or_fn_key({ key, mod_param, cursor_keys: modes.cursor_keys }) {
				Ok(seq) => seq
				Err(NotNavOrFn) => {
					bytes = key.to_utf8()
					match decode_single_scalar(bytes) {
						Ok(cp) =>
							if has_non_shift or report_all {
								csi_u({ codepoint: kitty_base_cp({ cp, mod_param }), mod_param })
							} else {
								bytes
							}
						Err(NotSingleScalar) => []
					}
				}
			}
	}
}

encode_modify_other_key : { key : Str, mods : U8, modes : Modes, level : KeyboardProtocol.ModifyOtherKeys } -> List(U8)
encode_modify_other_key = |{ key, mods, modes, level }| {
	mod_param = enhanced_mod_param(mods)
	has_non_shift = has_ctrl(mods) or has_alt(mods) or has_meta(mods)
	shift = has_shift(mods)
	match key {
		"Enter" => if (mod_param > 1) csi_modify_other({ mod_param, codepoint: 13 }) else [13]
		"Tab" =>
			if has_non_shift {
				csi_modify_other({ mod_param, codepoint: 9 })
			} else if shift {
				[0x1b, '[', 'Z']
			} else {
				[9]
			}
		"Backspace" => if (mod_param > 1) csi_modify_other({ mod_param, codepoint: 127 }) else [127]
		"Escape" => if (mod_param > 1) csi_modify_other({ mod_param, codepoint: 27 }) else [27]
		_ =>
			match encode_nav_or_fn_key({ key, mod_param: xterm_mod_param(mods), cursor_keys: modes.cursor_keys }) {
				Ok(seq) => seq
				Err(NotNavOrFn) => {
					bytes = key.to_utf8()
					match bytes {
						[single] =>
							match level {
								AllModified =>
									if has_non_shift or (single == ' ' and shift) {
										csi_modify_other({ mod_param, codepoint: single.to_u32() })
									} else {
										bytes
									}
								ExceptionsOnly =>
									if has_ctrl(mods) {
										match ctrl_byte(single) {
											Ok(control) => with_alt({ alt: has_alt(mods), seq: [control] })
											Err(NotCtrl) => csi_modify_other({ mod_param, codepoint: single.to_u32() })
										}
									} else {
										with_alt({ alt: has_alt(mods), seq: bytes })
									}
								Off => encode_legacy_scalar({ bytes, mods })
							}
						_ => encode_legacy_scalar({ bytes, mods })
					}
				}
			}
	}
}

encode_sgr_mouse : { button_code : U32, col : U32, row : U32, suffix : Str } -> List(U8)
encode_sgr_mouse = |{ button_code, col, row, suffix }| {
	col1 = col.to_u64() + 1
	row1 = row.to_u64() + 1
	"\u(001b)[<${button_code.to_str()};${col1.to_str()};${row1.to_str()}${suffix}".to_utf8()
}

encode_legacy_mouse : { button_code : U32, col : U32, row : U32 } -> List(U8)
encode_legacy_mouse = |{ button_code, col, row }| {
	cb = (button_code + 32).to_u8_wrap()
	cx = (U32.min(col, 222) + 33).to_u8_wrap()
	cy = (U32.min(row, 222) + 33).to_u8_wrap()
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

	encode_key : { key : Str, mods : U8, modes : Modes, kb_proto : KeyboardProtocol } -> List(U8)
	encode_key = |{ key, mods, modes, kb_proto }| {
		flags = kb_proto.active_flags(modes.screen)
		disambiguate = KeyboardProtocol.has_disambiguate(flags)
		report_all = KeyboardProtocol.has_report_all(flags)
		if disambiguate or report_all {
			encode_kitty_key({ key, mods, modes, report_all })
		} else {
			match kb_proto.modify_other_keys_level() {
				Off => encode_legacy_key({ key, mods, modes })
				ExceptionsOnly => encode_modify_other_key({ key, mods, modes, level: ExceptionsOnly })
				AllModified => encode_modify_other_key({ key, mods, modes, level: AllModified })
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
						one = KeyEncoder.encode_key({ key, mods: 0, modes, kb_proto: KeyboardProtocol.default })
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
].all(|(key, mods, expected)| KeyEncoder.encode_key({ key, mods, modes: Modes.default, kb_proto: KeyboardProtocol.default }) == expected)

## Application cursor key mode encodes ArrowUp as SS3 A.
expect {
	modes = { ..Modes.default, cursor_keys: Modes.CursorKeyMode.Application }
	KeyEncoder.encode_key({ key: "ArrowUp", mods: 0, modes, kb_proto: KeyboardProtocol.default }) == [27, 'O', 'A']
}

expect {
	kp = KeyboardProtocol.default.push_flags({ screen: Normal, raw_flags: 1 })
	[
		("Escape", 0, "\u(001b)[27u".to_utf8()),
		("Escape", 1, "\u(001b)[27;2u".to_utf8()),
		("Enter", 0, [13]),
		("Enter", 1, "\u(001b)[13;2u".to_utf8()),
		("Enter", 4, "\u(001b)[13;5u".to_utf8()),
		("Tab", 0, [9]),
		("Tab", 1, "\u(001b)[9;2u".to_utf8()),
		("Tab", 4, "\u(001b)[9;5u".to_utf8()),
		("Backspace", 0, [127]),
		("Backspace", 1, "\u(001b)[127;2u".to_utf8()),
		("i", 4, "\u(001b)[105;5u".to_utf8()),
		("[", 4, "\u(001b)[91;5u".to_utf8()),
		("c", 4, "\u(001b)[99;5u".to_utf8()),
		("a", 2, "\u(001b)[97;3u".to_utf8()),
		("A", 5, "\u(001b)[97;6u".to_utf8()),
		("a", 8, "\u(001b)[97;9u".to_utf8()),
		("é", 4, "\u(001b)[233;5u".to_utf8()),
		("A", 1, "A".to_utf8()),
	].all(|(key, mods, expected)| KeyEncoder.encode_key({ key, mods, modes: Modes.default, kb_proto: kp }) == expected)
}

expect {
	kp_all = KeyboardProtocol.default.push_flags({ screen: Normal, raw_flags: 8 })
	[
		("Enter", 0, "\u(001b)[13u".to_utf8()),
		("Tab", 0, "\u(001b)[9u".to_utf8()),
		("Backspace", 0, "\u(001b)[127u".to_utf8()),
		("a", 0, "\u(001b)[97u".to_utf8()),
		("A", 1, "\u(001b)[97;2u".to_utf8()),
	].all(|(key, mods, expected)| KeyEncoder.encode_key({ key, mods, modes: Modes.default, kb_proto: kp_all }) == expected)
}

expect {
	mok1 = KeyboardProtocol.default.set_modify_other_keys(ExceptionsOnly)
	mok2 = KeyboardProtocol.default.set_modify_other_keys(AllModified)
	kitty_over_mok2 = mok2.push_flags({ screen: Normal, raw_flags: 1 })
	KeyEncoder.encode_key({ key: "Enter", mods: 1, modes: Modes.default, kb_proto: mok1 }) == "\u(001b)[27;2;13~".to_utf8()
		and KeyEncoder.encode_key({ key: "Tab", mods: 4, modes: Modes.default, kb_proto: mok1 }) == "\u(001b)[27;5;9~".to_utf8()
		and KeyEncoder.encode_key({ key: "Tab", mods: 1, modes: Modes.default, kb_proto: mok1 }) == "\u(001b)[Z".to_utf8()
		and KeyEncoder.encode_key({ key: "i", mods: 4, modes: Modes.default, kb_proto: mok1 }) == [9]
		and KeyEncoder.encode_key({ key: "1", mods: 4, modes: Modes.default, kb_proto: mok1 }) == "\u(001b)[27;5;49~".to_utf8()
		and KeyEncoder.encode_key({ key: "i", mods: 4, modes: Modes.default, kb_proto: mok2 }) == "\u(001b)[27;5;105~".to_utf8()
		and KeyEncoder.encode_key({ key: "[", mods: 4, modes: Modes.default, kb_proto: mok2 }) == "\u(001b)[27;5;91~".to_utf8()
		and KeyEncoder.encode_key({ key: "Enter", mods: 1, modes: Modes.default, kb_proto: kitty_over_mok2 }) == "\u(001b)[13;2u".to_utf8()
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
