Codepoint :: [].{
	width : U32 -> U8
	width = |cp|
		if (cp >= 0x0300 and cp <= 0x036f)
			or (cp >= 0x1ab0 and cp <= 0x1aff)
			or (cp >= 0x200b and cp <= 0x200f)
			or (cp >= 0xfe00 and cp <= 0xfe0f) {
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

	dec_line_drawing : U32 -> U32
	dec_line_drawing = |cp|
		match cp {
			'`' => 0x25c6
			'a' => 0x2592
			'f' => 0x00b0
			'g' => 0x00b1
			'j' => 0x2518
			'k' => 0x2510
			'l' => 0x250c
			'm' => 0x2514
			'n' => 0x253c
			'q' => 0x2500
			't' => 0x251c
			'u' => 0x2524
			'v' => 0x2534
			'w' => 0x252c
			'x' => 0x2502
			'y' => 0x2264
			'z' => 0x2265
			'{' => 0x03c0
			'|' => 0x2260
			'}' => 0x00a3
			'~' => 0x00b7
			_ => cp
		}

	append_utf8 : List(U8), U32 -> List(U8)
	append_utf8 = |buf, cp|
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

## Codepoint.width classifies combining marks as 0, narrow ASCII as 1, and CJK/emoji as 2.
expect [
	(0x0301, 0),
	('A', 1),
	(20013, 2),
	(0x1f600, 2),
].all(|(cp, expected)| Codepoint.width(cp) == expected)

## Codepoint.dec_line_drawing translates box-drawing keys and leaves unmapped codepoints unchanged.
expect [
	('l', 0x250c),
	('q', 0x2500),
	('k', 0x2510),
	('A', 'A'),
].all(|(cp, expected)| Codepoint.dec_line_drawing(cp) == expected)

## Codepoint.append_utf8 encodes 1-, 2-, 3-, and 4-byte UTF-8 sequences accurately.
expect [
	('A', "A".to_utf8()),
	(0x00e9, "é".to_utf8()),
	(0x4e2d, "中".to_utf8()),
	(0x1f600, "😀".to_utf8()),
].all(|(cp, expected)| Codepoint.append_utf8([], cp) == expected)
