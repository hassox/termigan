import Color

ColorTarget := [Fg, Bg, Underline]

PendingColor := [
	None,
	NeedMode(ColorTarget),
	NeedIdx(ColorTarget),
	NeedR(ColorTarget),
	NeedG(ColorTarget, U8),
	NeedB(ColorTarget, U8, U8),
]

SubVec := {
	count : U8,
	s0 : U32,
	s1 : U32,
	s2 : U32,
	s3 : U32,
	s4 : U32,
}

empty_subs : SubVec
empty_subs = SubVec.{ count: 0, s0: 0, s1: 0, s2: 0, s3: 0, s4: 0 }

push_sub : SubVec, U32 -> Try(SubVec, [TooManySubs])
push_sub = |sv, val|
	match sv.count {
		0 => Ok({ ..sv, count: 1, s0: val })
		1 => Ok({ ..sv, count: 2, s1: val })
		2 => Ok({ ..sv, count: 3, s2: val })
		3 => Ok({ ..sv, count: 4, s3: val })
		4 => Ok({ ..sv, count: 5, s4: val })
		_ => Err(TooManySubs)
	}

subvec_from_list : List(U32) -> SubVec
subvec_from_list = |values| {
	n = values.len()
	c = if (n >= 5) 5.U8 else n.to_u8_wrap()
	SubVec.{
		count: c,
		s0: values.get(0) ?? 0,
		s1: values.get(1) ?? 0,
		s2: values.get(2) ?? 0,
		s3: values.get(3) ?? 0,
		s4: values.get(4) ?? 0,
	}
}

decode_subvec_color : SubVec -> Try(Color, [InvalidColor])
decode_subvec_color = |sv|
	if sv.count == 0 {
		Err(InvalidColor)
	} else if sv.s0 == 5 {
		if sv.count >= 2 {
			Ok(Color.Indexed(sv.s1.to_u8_wrap()))
		} else {
			Err(InvalidColor)
		}
	} else if sv.s0 == 2 {
		if sv.count >= 5 {
			Ok(Color.Rgb(sv.s2.to_u8_wrap(), sv.s3.to_u8_wrap(), sv.s4.to_u8_wrap()))
		} else if sv.count == 4 {
			Ok(Color.Rgb(sv.s1.to_u8_wrap(), sv.s2.to_u8_wrap(), sv.s3.to_u8_wrap()))
		} else {
			Err(InvalidColor)
		}
	} else {
		Err(InvalidColor)
	}

apply_base_param : Style, { param : U32, has_sub : Bool, subs : SubVec } -> { style : Style, pending : PendingColor }
apply_base_param = |style, { param, has_sub, subs }|
	match param {
		0 => { style: Style.default, pending: PendingColor.None }
		1 => { style: style.with_attr(Style.bold_bit), pending: PendingColor.None }
		2 => { style: style.with_attr(Style.dim_bit), pending: PendingColor.None }
		3 => { style: style.with_attr(Style.italic_bit), pending: PendingColor.None }
		4 =>
			if !has_sub {
				{ style: style.with_underline_style(1), pending: PendingColor.None }
			} else if subs.count >= 1 and subs.s0 <= 5 {
				{ style: style.with_underline_style(subs.s0.to_u16_wrap()), pending: PendingColor.None }
			} else {
				{ style, pending: PendingColor.None }
			}
		5 | 6 => { style: style.with_attr(Style.blink_bit), pending: PendingColor.None }
		7 => { style: style.with_attr(Style.inverse_bit), pending: PendingColor.None }
		8 => { style: style.with_attr(Style.invisible_bit), pending: PendingColor.None }
		9 => { style: style.with_attr(Style.strikethrough_bit), pending: PendingColor.None }
		21 => { style: style.with_underline_style(2), pending: PendingColor.None }
		22 => { style: style.without_attr(Style.bold_bit).without_attr(Style.dim_bit), pending: PendingColor.None }
		23 => { style: style.without_attr(Style.italic_bit), pending: PendingColor.None }
		24 => { style: style.with_underline_style(0), pending: PendingColor.None }
		25 => { style: style.without_attr(Style.blink_bit), pending: PendingColor.None }
		27 => { style: style.without_attr(Style.inverse_bit), pending: PendingColor.None }
		28 => { style: style.without_attr(Style.invisible_bit), pending: PendingColor.None }
		29 => { style: style.without_attr(Style.strikethrough_bit), pending: PendingColor.None }
		39 => { style: { ..style, fg: Color.Default }, pending: PendingColor.None }
		49 => { style: { ..style, bg: Color.Default }, pending: PendingColor.None }
		53 => { style: style.with_attr(Style.overline_bit), pending: PendingColor.None }
		55 => { style: style.without_attr(Style.overline_bit), pending: PendingColor.None }
		59 => { style: { ..style, ul_color: Color.Default }, pending: PendingColor.None }
		38 | 48 | 58 => {
			target = if param == 38 {
				ColorTarget.Fg
			} else if param == 48 {
				ColorTarget.Bg
			} else {
				ColorTarget.Underline
			}
			if has_sub {
				next_style = match decode_subvec_color(subs) {
					Ok(color) => apply_target_color(style, { target, color })
					Err(InvalidColor) => style
				}
				{ style: next_style, pending: PendingColor.None }
			} else {
				{ style, pending: PendingColor.NeedMode(target) }
			}
		}
		_ =>
			if param >= 30 and param <= 37 {
				{ style: { ..style, fg: Color.Indexed((param - 30).to_u8_wrap()) }, pending: PendingColor.None }
			} else if param >= 40 and param <= 47 {
				{ style: { ..style, bg: Color.Indexed((param - 40).to_u8_wrap()) }, pending: PendingColor.None }
			} else if param >= 90 and param <= 97 {
				{ style: { ..style, fg: Color.Indexed((param - 90 + 8).to_u8_wrap()) }, pending: PendingColor.None }
			} else if param >= 100 and param <= 107 {
				{ style: { ..style, bg: Color.Indexed((param - 100 + 8).to_u8_wrap()) }, pending: PendingColor.None }
			} else {
				{ style, pending: PendingColor.None }
			}
	}

step_sgr_param : { style : Style, pending : PendingColor, param : U32, has_sub : Bool, subs : SubVec } -> { style : Style, pending : PendingColor }
step_sgr_param = |{ style, pending, param, has_sub, subs }|
	match pending {
		None => apply_base_param(style, { param, has_sub, subs })
		NeedMode(target) =>
			if param == 5 {
				{ style, pending: PendingColor.NeedIdx(target) }
			} else if param == 2 {
				{ style, pending: PendingColor.NeedR(target) }
			} else {
				apply_base_param(style, { param, has_sub, subs })
			}
		NeedIdx(target) => {
			style: apply_target_color(style, { target, color: Color.Indexed(param.to_u8_wrap()) }),
			pending: PendingColor.None,
		}
		NeedR(target) => { style, pending: PendingColor.NeedG(target, param.to_u8_wrap()) }
		NeedG(target, r) => { style, pending: PendingColor.NeedB(target, r, param.to_u8_wrap()) }
		NeedB(target, r, g) => {
			style: apply_target_color(style, { target, color: Color.Rgb(r, g, param.to_u8_wrap()) }),
			pending: PendingColor.None,
		}
	}

apply_target_color : Style, { target : ColorTarget, color : Color } -> Style
apply_target_color = |style, { target, color }|
	match target {
		Fg => { ..style, fg: color }
		Bg => { ..style, bg: color }
		Underline => { ..style, ul_color: color }
	}

Style := {
	fg : Color,
	bg : Color,
	ul_color : Color,
	attrs : U16,
}.{
	is_eq : _

	bold_bit : U16
	bold_bit = 1

	dim_bit : U16
	dim_bit = 2

	italic_bit : U16
	italic_bit = 4

	underline_bit : U16
	underline_bit = 8

	blink_bit : U16
	blink_bit = 16

	inverse_bit : U16
	inverse_bit = 32

	invisible_bit : U16
	invisible_bit = 64

	strikethrough_bit : U16
	strikethrough_bit = 128

	overline_bit : U16
	overline_bit = 256

	underline_style_mask : U16
	underline_style_mask = 0x0e00

	default : Style
	default = Style.{
		fg: Color.Default,
		bg: Color.Default,
		ul_color: Color.Default,
		attrs: 0,
	}

	with_attr : Style, U16 -> Style
	with_attr = |self, bit| { ..self, attrs: U16.bitwise_or(self.attrs, bit) }

	without_attr : Style, U16 -> Style
	without_attr = |self, bit| { ..self, attrs: U16.bitwise_and(self.attrs, U16.bitwise_not(bit)) }

	with_underline_style : Style, U16 -> Style
	with_underline_style = |self, style_code| {
		cleared_mask = U16.bitwise_or(Style.underline_bit, Style.underline_style_mask)
		base = U16.bitwise_and(self.attrs, U16.bitwise_not(cleared_mask))
		next_attrs = if style_code >= 1 and style_code <= 5 {
			U16.bitwise_or(base, U16.bitwise_or(Style.underline_bit, style_code * 512))
		} else {
			base
		}
		{ ..self, attrs: next_attrs }
	}

	apply_sgr : Style, { params : List(U32), subparams : List({ param_index : U8, values : List(U32) }) } -> Style
	apply_sgr = |start_style, { params, subparams }|
		if params.is_empty() {
			Style.default
		} else {
			has_any_sub = !subparams.is_empty()
			var $style = start_style
			var $pending = PendingColor.None
			var $index = 0.U64
			n = params.len()
			while $index < n {
				param = params.get($index) ?? crash "Style.apply_sgr: parameter index out of bounds"
				sub_info = if has_any_sub {
					match subparams_for(subparams, $index) {
						Ok(values) => { has_sub: True, subs: subvec_from_list(values) }
						Err(NoSubparams) => { has_sub: False, subs: empty_subs }
					}
				} else {
					{ has_sub: False, subs: empty_subs }
				}
				stepped = step_sgr_param({
					style: $style,
					pending: $pending,
					param,
					has_sub: sub_info.has_sub,
					subs: sub_info.subs,
				})
				$style = stepped.style
				$pending = stepped.pending
				$index = $index + 1
			}
			$style
		}

	try_parse_fast_sgr : { style : Style, bytes : List(U8), start : U64, len : U64 } -> Try({ style : Style, next_i : U64 }, [Fallback])
	try_parse_fast_sgr = |{ style: start_style, bytes, start, len }| {
		var $i = start
		var $style = start_style
		var $pending = PendingColor.None
		var $param_count = 0.U32
		var $cur_param = 0.U32
		var $has_param = False
		var $in_sub = False
		var $cur_sub = 0.U32
		var $subs = empty_subs
		while $i < len {
			b = bytes.get($i) ?? crash "Style.try_parse_fast_sgr: byte out of bounds"
			if b >= '0' and b <= '9' {
				digit = (b - '0').to_u32()
				if $in_sub {
					$cur_sub = if ($cur_sub < 100000) $cur_sub * 10 + digit else 999999
				} else {
					$cur_param = if ($cur_param < 100000) $cur_param * 10 + digit else 999999
					$has_param = True
				}
				$i = $i + 1
			} else if b == ';' {
				if $param_count >= 16 {
					return Err(Fallback)
				}
				committed_subs = if $in_sub {
					push_sub($subs, $cur_sub) ? |_| Fallback
				} else {
					empty_subs
				}
				stepped = step_sgr_param({
					style: $style,
					pending: $pending,
					param: $cur_param,
					has_sub: $in_sub,
					subs: committed_subs,
				})
				$style = stepped.style
				$pending = stepped.pending
				$param_count = $param_count + 1
				$cur_param = 0
				$has_param = False
				$in_sub = False
				$cur_sub = 0
				$subs = empty_subs
				$i = $i + 1
			} else if b == ':' {
				if $in_sub {
					$subs = push_sub($subs, $cur_sub) ? |_| Fallback
					$cur_sub = 0
				} else {
					$has_param = True
					$in_sub = True
					$cur_sub = 0
					$subs = empty_subs
				}
				$i = $i + 1
			} else if b == 'm' {
				if !$has_param and $param_count == 0 {
					return Ok({ style: Style.default, next_i: $i + 1 })
				} else if $param_count >= 16 {
					return Err(Fallback)
				} else {
					committed_subs = if $in_sub {
						push_sub($subs, $cur_sub) ? |_| Fallback
					} else {
						empty_subs
					}
					stepped = step_sgr_param({
						style: $style,
						pending: $pending,
						param: $cur_param,
						has_sub: $in_sub,
						subs: committed_subs,
					})
					return Ok({ style: stepped.style, next_i: $i + 1 })
				}
			} else {
				return Err(Fallback)
			}
		}
		Err(Fallback)
	}
}

subparams_for : List({ param_index : U8, values : List(U32) }), U64 -> Try(List(U32), [NoSubparams])
subparams_for = |subparams, target_index| {
	var $found = Err(NoSubparams)
	for entry in subparams {
		if entry.param_index.to_u64() == target_index {
			$found = Ok(entry.values)
		}
	}
	$found
}

expect {
	styled = Style.default.apply_sgr({ params: [1, 3, 38, 2, 10, 20, 30, 48, 5, 196], subparams: [] })
	cleared = styled.apply_sgr({ params: [22, 39], subparams: [] })
	reset = cleared.apply_sgr({ params: [], subparams: [] })
	styled.attrs == 5
		and styled.fg == Color.Rgb(10, 20, 30)
		and styled.bg == Color.Indexed(196)
		and cleared.attrs == 4
		and cleared.fg == Color.Default
		and reset == Style.default
}

expect Style.default.apply_sgr({ params: [38, 2, 10, 20], subparams: [] }) == Style.default
	and Style.default.apply_sgr({ params: [38, 5], subparams: [] }) == Style.default
	and Style.default.apply_sgr({ params: [58, 2, 10, 20], subparams: [] }) == Style.default
	and Style.default.apply_sgr({ params: [58, 5], subparams: [] }) == Style.default

expect {
	fg_cs = Style.default.apply_sgr({ params: [38], subparams: [{ param_index: 0, values: [2, 0, 255, 0, 128] }] })
	fg_short = Style.default.apply_sgr({ params: [38], subparams: [{ param_index: 0, values: [2, 255, 0, 128] }] })
	bg_cs = Style.default.apply_sgr({ params: [48], subparams: [{ param_index: 0, values: [2, 1, 10, 20, 30, 0, 5] }] })
	bg_short = Style.default.apply_sgr({ params: [48], subparams: [{ param_index: 0, values: [2, 40, 50, 60] }] })
	ul_cs = Style.default.apply_sgr({ params: [58], subparams: [{ param_index: 0, values: [2, 0, 12, 34, 56] }] })
	ul_short = Style.default.apply_sgr({ params: [58], subparams: [{ param_index: 0, values: [2, 70, 80, 90] }] })
	ul_semi = Style.default.apply_sgr({ params: [58, 5, 202], subparams: [] })
	ul_cleared = ul_semi.apply_sgr({ params: [59], subparams: [] })
	idx = Style.default.apply_sgr({
		params: [38, 48, 58],
		subparams: [
			{ param_index: 0, values: [5, 196] },
			{ param_index: 1, values: [5, 27] },
			{ param_index: 2, values: [5, 88] },
		],
	})
	fg_cs.fg == Color.Rgb(255, 0, 128)
		and fg_short.fg == Color.Rgb(255, 0, 128)
		and bg_cs.bg == Color.Rgb(10, 20, 30)
		and bg_short.bg == Color.Rgb(40, 50, 60)
		and ul_cs.ul_color == Color.Rgb(12, 34, 56)
		and ul_short.ul_color == Color.Rgb(70, 80, 90)
		and ul_semi.ul_color == Color.Indexed(202)
		and ul_cleared.ul_color == Color.Default
		and idx.fg == Color.Indexed(196)
		and idx.bg == Color.Indexed(27)
		and idx.ul_color == Color.Indexed(88)
}

expect {
	on_all = [1.U32, 2, 3, 4, 5].all(
		|v|
			Style.default.apply_sgr({ params: [4], subparams: [{ param_index: 0, values: [v] }] }).attrs
				== U16.bitwise_or(Style.underline_bit, v.to_u16_wrap() * 512),
	)
	single = Style.default.apply_sgr({ params: [4], subparams: [] })
	dbl = Style.default.apply_sgr({ params: [21], subparams: [] })
	off_colon = dbl.apply_sgr({ params: [4], subparams: [{ param_index: 0, values: [0] }] })
	off_24 = dbl.apply_sgr({ params: [24], subparams: [] })
	ignored_on = Style.default.apply_sgr({ params: [4], subparams: [{ param_index: 0, values: [6] }] })
	ignored_off = dbl.apply_sgr({ params: [4], subparams: [{ param_index: 0, values: [6] }] })
	over_on = Style.default.apply_sgr({ params: [53], subparams: [] })
	over_off = over_on.apply_sgr({ params: [55], subparams: [] })
	on_all
		and single.attrs == 520
		and dbl.attrs == 1032
		and off_colon.attrs == 0
		and off_24.attrs == 0
		and ignored_on.attrs == 0
		and ignored_off.attrs == 1032
		and over_on.attrs == 256
		and over_off.attrs == 0
}

expect {
	mixed = Style.default.apply_sgr({
		params: [1, 4, 38, 48, 5, 200],
		subparams: [
			{ param_index: 1, values: [3] },
			{ param_index: 2, values: [2, 0, 255, 100, 0] },
		],
	})
	trunc_rgb = Style.default.apply_sgr({
		params: [38, 1],
		subparams: [{ param_index: 0, values: [2] }],
	})
	trunc_rgb3 = Style.default.apply_sgr({
		params: [38, 3],
		subparams: [{ param_index: 0, values: [2, 10, 20] }],
	})
	trunc_idx = Style.default.apply_sgr({
		params: [48, 7],
		subparams: [{ param_index: 0, values: [5] }],
	})
	with_ul = Style.default.apply_sgr({
		params: [38, 58, 1],
		subparams: [
			{ param_index: 0, values: [3, 0, 10, 20, 30] },
			{ param_index: 1, values: [2, 0, 255, 0, 0] },
		],
	})
	mixed.attrs == 1545
		and mixed.fg == Color.Rgb(255, 100, 0)
		and mixed.bg == Color.Indexed(200)
		and trunc_rgb.fg == Color.Default
		and trunc_rgb.attrs == Style.bold_bit
		and trunc_rgb3.fg == Color.Default
		and trunc_rgb3.attrs == Style.italic_bit
		and trunc_idx.bg == Color.Default
		and trunc_idx.attrs == Style.inverse_bit
		and with_ul.fg == Color.Default
		and with_ul.ul_color == Color.Rgb(255, 0, 0)
		and with_ul.attrs == Style.bold_bit
}

## Streaming fast SGR handles empty, semicolon, colon, re-dispatched, truncated, and fallback inputs.
expect {
	semi = "1;4;38;2;10;20;30;48;5;196mX".to_utf8()
	colon = "1;4:3;38:2::255:100:0;58:5:202m".to_utf8()
	empty = "m".to_utf8()
	redispatch = "38;9;1m".to_utf8()
	trail = "38;2;10;20;m".to_utf8()
	trunc = "38;2;10;20m".to_utf8()
	non_m = "1;2H".to_utf8()
	too_many_p = "1;2;3;4;5;6;7;8;9;10;11;12;13;14;15;16;17m".to_utf8()
	too_many_s = "38:2:1:10:20:30:0:5m".to_utf8()
	r_semi = Style.try_parse_fast_sgr({ style: Style.default, bytes: semi, start: 0, len: semi.len() })?
	r_colon = Style.try_parse_fast_sgr({ style: Style.default, bytes: colon, start: 0, len: colon.len() })?
	r_empty = Style.try_parse_fast_sgr({ style: r_semi.style, bytes: empty, start: 0, len: empty.len() })?
	r_re = Style.try_parse_fast_sgr({ style: Style.default, bytes: redispatch, start: 0, len: redispatch.len() })?
	r_trail = Style.try_parse_fast_sgr({ style: Style.default, bytes: trail, start: 0, len: trail.len() })?
	r_trunc = Style.try_parse_fast_sgr({ style: Style.default, bytes: trunc, start: 0, len: trunc.len() })?
	r_semi.next_i == semi.len() - 1
		and r_semi.style.fg == Color.Rgb(10, 20, 30)
		and r_semi.style.bg == Color.Indexed(196)
		and r_semi.style.attrs == 521
		and r_colon.next_i == colon.len()
		and r_colon.style.fg == Color.Rgb(255, 100, 0)
		and r_colon.style.ul_color == Color.Indexed(202)
		and r_colon.style.attrs == 1545
		and r_empty.style == Style.default
		and r_re.style.attrs == U16.bitwise_or(Style.strikethrough_bit, Style.bold_bit)
		and r_trail.style.fg == Color.Rgb(10, 20, 0)
		and r_trunc.style == Style.default
		and Style.try_parse_fast_sgr({ style: Style.default, bytes: non_m, start: 0, len: non_m.len() }) == Err(Fallback)
		and Style.try_parse_fast_sgr({ style: Style.default, bytes: too_many_p, start: 0, len: too_many_p.len() }) == Err(Fallback)
		and Style.try_parse_fast_sgr({ style: Style.default, bytes: too_many_s, start: 0, len: too_many_s.len() }) == Err(Fallback)
}
