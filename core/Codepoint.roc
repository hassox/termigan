is_zero_width : U32 -> Bool
is_zero_width = |cp|
	cp == 0
		or (cp >= 0x0300 and cp <= 0x036f)
		or (cp >= 0x0483 and cp <= 0x0489)
		or (cp >= 0x0591 and cp <= 0x05bd)
		or cp == 0x05bf
		or (cp >= 0x05c1 and cp <= 0x05c2)
		or (cp >= 0x05c4 and cp <= 0x05c5)
		or cp == 0x05c7
		or (cp >= 0x0610 and cp <= 0x061a)
		or cp == 0x061c
		or (cp >= 0x064b and cp <= 0x065f)
		or cp == 0x0670
		or (cp >= 0x06d6 and cp <= 0x06dc)
		or (cp >= 0x06df and cp <= 0x06e4)
		or (cp >= 0x06e7 and cp <= 0x06e8)
		or (cp >= 0x06ea and cp <= 0x06ed)
		or cp == 0x0711
		or (cp >= 0x0730 and cp <= 0x074a)
		or (cp >= 0x07a6 and cp <= 0x07b0)
		or (cp >= 0x07eb and cp <= 0x07f3)
		or cp == 0x07fd
		or (cp >= 0x0816 and cp <= 0x0819)
		or (cp >= 0x081b and cp <= 0x0823)
		or (cp >= 0x0825 and cp <= 0x0827)
		or (cp >= 0x0829 and cp <= 0x082d)
		or (cp >= 0x0859 and cp <= 0x085b)
		or (cp >= 0x0898 and cp <= 0x089f)
		or (cp >= 0x08ca and cp <= 0x08e1)
		or (cp >= 0x08e3 and cp <= 0x0902)
		or cp == 0x093a
		or cp == 0x093c
		or (cp >= 0x0941 and cp <= 0x0948)
		or cp == 0x094d
		or (cp >= 0x0951 and cp <= 0x0957)
		or (cp >= 0x0962 and cp <= 0x0963)
		or cp == 0x0981
		or cp == 0x09bc
		or (cp >= 0x09c1 and cp <= 0x09c4)
		or cp == 0x09cd
		or (cp >= 0x09e2 and cp <= 0x09e3)
		or cp == 0x09fe
		or (cp >= 0x0a01 and cp <= 0x0a02)
		or cp == 0x0a3c
		or (cp >= 0x0a41 and cp <= 0x0a42)
		or (cp >= 0x0a47 and cp <= 0x0a48)
		or (cp >= 0x0a4b and cp <= 0x0a4d)
		or cp == 0x0a51
		or (cp >= 0x0a70 and cp <= 0x0a71)
		or cp == 0x0a75
		or (cp >= 0x0a81 and cp <= 0x0a82)
		or cp == 0x0abc
		or (cp >= 0x0ac1 and cp <= 0x0ac5)
		or (cp >= 0x0ac7 and cp <= 0x0ac8)
		or cp == 0x0acd
		or (cp >= 0x0ae2 and cp <= 0x0ae3)
		or (cp >= 0x0afa and cp <= 0x0aff)
		or cp == 0x0b01
		or cp == 0x0b3c
		or cp == 0x0b3f
		or (cp >= 0x0b41 and cp <= 0x0b44)
		or cp == 0x0b4d
		or (cp >= 0x0b55 and cp <= 0x0b56)
		or (cp >= 0x0b62 and cp <= 0x0b63)
		or cp == 0x0b82
		or cp == 0x0bc0
		or cp == 0x0bcd
		or cp == 0x0c00
		or cp == 0x0c04
		or cp == 0x0c3c
		or (cp >= 0x0c3e and cp <= 0x0c40)
		or (cp >= 0x0c46 and cp <= 0x0c48)
		or (cp >= 0x0c4a and cp <= 0x0c4d)
		or (cp >= 0x0c55 and cp <= 0x0c56)
		or (cp >= 0x0c62 and cp <= 0x0c63)
		or cp == 0x0c81
		or cp == 0x0cbc
		or cp == 0x0cbf
		or cp == 0x0cc6
		or (cp >= 0x0ccc and cp <= 0x0ccd)
		or (cp >= 0x0ce2 and cp <= 0x0ce3)
		or (cp >= 0x0d00 and cp <= 0x0d01)
		or (cp >= 0x0d3b and cp <= 0x0d3c)
		or (cp >= 0x0d41 and cp <= 0x0d44)
		or cp == 0x0d4d
		or (cp >= 0x0d62 and cp <= 0x0d63)
		or cp == 0x0d81
		or cp == 0x0dca
		or (cp >= 0x0dd2 and cp <= 0x0dd4)
		or cp == 0x0dd6
		or cp == 0x0e31
		or (cp >= 0x0e34 and cp <= 0x0e3a)
		or (cp >= 0x0e47 and cp <= 0x0e4e)
		or cp == 0x0eb1
		or (cp >= 0x0eb4 and cp <= 0x0ebc)
		or (cp >= 0x0ec8 and cp <= 0x0ece)
		or (cp >= 0x0f18 and cp <= 0x0f19)
		or cp == 0x0f35
		or cp == 0x0f37
		or cp == 0x0f39
		or (cp >= 0x0f71 and cp <= 0x0f7e)
		or (cp >= 0x0f80 and cp <= 0x0f84)
		or (cp >= 0x0f86 and cp <= 0x0f87)
		or (cp >= 0x0f8d and cp <= 0x0f97)
		or (cp >= 0x0f99 and cp <= 0x0fbc)
		or cp == 0x0fc6
		or (cp >= 0x102d and cp <= 0x1030)
		or (cp >= 0x1032 and cp <= 0x1037)
		or (cp >= 0x1039 and cp <= 0x103a)
		or (cp >= 0x103d and cp <= 0x103e)
		or (cp >= 0x1058 and cp <= 0x1059)
		or (cp >= 0x105e and cp <= 0x1060)
		or (cp >= 0x1071 and cp <= 0x1074)
		or cp == 0x1082
		or (cp >= 0x1085 and cp <= 0x1086)
		or cp == 0x108d
		or cp == 0x109d
		or (cp >= 0x1160 and cp <= 0x11ff)
		or (cp >= 0x1712 and cp <= 0x1714)
		or (cp >= 0x1732 and cp <= 0x1733)
		or (cp >= 0x1752 and cp <= 0x1753)
		or (cp >= 0x1772 and cp <= 0x1773)
		or (cp >= 0x17b4 and cp <= 0x17b5)
		or (cp >= 0x17b7 and cp <= 0x17bd)
		or cp == 0x17c6
		or (cp >= 0x17c9 and cp <= 0x17d3)
		or cp == 0x17dd
		or (cp >= 0x1ab0 and cp <= 0x1aff)
		or (cp >= 0x1dc0 and cp <= 0x1dff)
		or (cp >= 0x200b and cp <= 0x200f)
		or (cp >= 0x202a and cp <= 0x202e)
		or (cp >= 0x2060 and cp <= 0x206f)
		or (cp >= 0x20d0 and cp <= 0x20ff)
		or (cp >= 0x302a and cp <= 0x302d)
		or (cp >= 0x3099 and cp <= 0x309a)
		or (cp >= 0xd7b0 and cp <= 0xd7c6)
		or (cp >= 0xd7cb and cp <= 0xd7fb)
		or (cp >= 0xfe00 and cp <= 0xfe0f)
		or (cp >= 0xfe20 and cp <= 0xfe2f)
		or cp == 0xfeff
		or cp == 0xe0001
		or (cp >= 0xe0020 and cp <= 0xe007f)
		or (cp >= 0xe0100 and cp <= 0xe01ef)

is_wide : U32 -> Bool
is_wide = |cp|
	(cp >= 0x1100 and cp <= 0x115f)
		or (cp >= 0x231a and cp <= 0x231b)
		or (cp >= 0x2329 and cp <= 0x232a)
		or (cp >= 0x23e9 and cp <= 0x23f3)
		or (cp >= 0x25fd and cp <= 0x25fe)
		or (cp >= 0x2614 and cp <= 0x2615)
		or (cp >= 0x2630 and cp <= 0x2637)
		or (cp >= 0x2648 and cp <= 0x2653)
		or cp == 0x267f
		or (cp >= 0x268a and cp <= 0x268f)
		or cp == 0x2693
		or cp == 0x26a1
		or (cp >= 0x26aa and cp <= 0x26ab)
		or (cp >= 0x26bd and cp <= 0x26be)
		or (cp >= 0x26c4 and cp <= 0x26c5)
		or cp == 0x26ce
		or cp == 0x26d4
		or cp == 0x26ea
		or (cp >= 0x26f2 and cp <= 0x26f3)
		or cp == 0x26f5
		or cp == 0x26fa
		or cp == 0x26fd
		or cp == 0x2705
		or (cp >= 0x270a and cp <= 0x270b)
		or cp == 0x2728
		or cp == 0x274c
		or cp == 0x274e
		or (cp >= 0x2753 and cp <= 0x2755)
		or cp == 0x2757
		or (cp >= 0x2795 and cp <= 0x2797)
		or cp == 0x27b0
		or cp == 0x27bf
		or (cp >= 0x2b1b and cp <= 0x2b1c)
		or cp == 0x2b50
		or cp == 0x2b55
		or (cp >= 0x2e80 and cp <= 0xa4cf and cp != 0x303f)
		or (cp >= 0xa960 and cp <= 0xa97c)
		or (cp >= 0xac00 and cp <= 0xd7a3)
		or (cp >= 0xf900 and cp <= 0xfaff)
		or (cp >= 0xfe10 and cp <= 0xfe19)
		or (cp >= 0xfe30 and cp <= 0xfe6f)
		or (cp >= 0xff00 and cp <= 0xff60)
		or (cp >= 0xffe0 and cp <= 0xffe6)
		or (cp >= 0x16fe0 and cp <= 0x16fe4)
		or (cp >= 0x16ff0 and cp <= 0x16ff1)
		or (cp >= 0x17000 and cp <= 0x187f7)
		or (cp >= 0x18800 and cp <= 0x18cd5)
		or (cp >= 0x18cff and cp <= 0x18d08)
		or (cp >= 0x1aff0 and cp <= 0x1b2fb)
		or cp == 0x1f004
		or cp == 0x1f0cf
		or (cp >= 0x1f170 and cp <= 0x1f251)
		or (cp >= 0x1f260 and cp <= 0x1f265)
		or (cp >= 0x1f300 and cp <= 0x1f9ff)
		or (cp >= 0x1fa00 and cp <= 0x1faff)
		or (cp >= 0x20000 and cp <= 0x3fffd)

Codepoint :: [].{
	width : U32 -> U8
	width = |cp|
		if cp >= 0x20 and cp < 0x7f {
			1
		} else if is_zero_width(cp) {
			0
		} else if is_wide(cp) {
			2
		} else {
			1
		}

	is_skin_tone_modifier : U32 -> Bool
	is_skin_tone_modifier = |cp| cp >= 0x1f3fb and cp <= 0x1f3ff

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

expect [
	(0x0000, 0),
	(0x00ad, 1),
	(0x0301, 0),
	(0x05b0, 0),
	(0x064e, 0),
	(0x094d, 0),
	(0x0e34, 0),
	(0x1161, 0),
	(0x1dc0, 0),
	(0x200d, 0),
	(0x2060, 0),
	(0x20d0, 0),
	(0x302a, 0),
	(0x3099, 0),
	(0xfe0f, 0),
	(0xfe20, 0),
	(0xfeff, 0),
	(0xe0100, 0),
	('A', 1),
	(0x2500, 1),
	(0x2588, 1),
	(0x303f, 1),
	(0x231a, 2),
	(0x23e9, 2),
	(0x23f3, 2),
	(0x26a1, 2),
	(0x2705, 2),
	(0x274c, 2),
	(0x2b50, 2),
	(20013, 2),
	(0x1f004, 2),
	(0x1f0cf, 2),
	(0x1f170, 2),
	(0x1f1fa, 2),
	(0x1f600, 2),
	(0x1fa70, 2),
	(0x1faf8, 2),
	(0x20000, 2),
].all(|(cp, expected)| Codepoint.width(cp) == expected)

expect [
	('l', 0x250c),
	('q', 0x2500),
	('k', 0x2510),
	('A', 'A'),
].all(|(cp, expected)| Codepoint.dec_line_drawing(cp) == expected)

expect [
	('A', "A".to_utf8()),
	(0x00e9, "é".to_utf8()),
	(0x4e2d, "中".to_utf8()),
	(0x1f600, "😀".to_utf8()),
].all(|(cp, expected)| Codepoint.append_utf8([], cp) == expected)
