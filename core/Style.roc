import Color

ColorTarget := [Fg, Bg, Underline]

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
	apply_sgr = |start_style, { params, subparams }| {
		effective = if (params.len() == 0) [0.U32] else params
		var $style = start_style
		var $index = 0.U64
		while $index < effective.len() {
			param = effective.get($index) ?? crash "Style.apply_sgr: parameter index out of bounds"
			match param {
				0 => {
					$style = Style.default
				}
				1 => {
					$style = $style.with_attr(Style.bold_bit)
				}
				2 => {
					$style = $style.with_attr(Style.dim_bit)
				}
				3 => {
					$style = $style.with_attr(Style.italic_bit)
				}
				4 =>
					match subparams_for(subparams, $index) {
						Err(NoSubparams) => {
							$style = $style.with_underline_style(1)
						}
						Ok(values) =>
							match values.get(0) {
								Ok(0) => {
									$style = $style.with_underline_style(0)
								}
								Ok(1) => {
									$style = $style.with_underline_style(1)
								}
								Ok(2) => {
									$style = $style.with_underline_style(2)
								}
								Ok(3) => {
									$style = $style.with_underline_style(3)
								}
								Ok(4) => {
									$style = $style.with_underline_style(4)
								}
								Ok(5) => {
									$style = $style.with_underline_style(5)
								}
								Ok(_) | Err(OutOfBounds) => {}
							}
					}
				5 | 6 => {
					$style = $style.with_attr(Style.blink_bit)
				}
				7 => {
					$style = $style.with_attr(Style.inverse_bit)
				}
				8 => {
					$style = $style.with_attr(Style.invisible_bit)
				}
				9 => {
					$style = $style.with_attr(Style.strikethrough_bit)
				}
				21 => {
					$style = $style.with_underline_style(2)
				}
				22 => {
					$style = $style.without_attr(Style.bold_bit).without_attr(Style.dim_bit)
				}
				23 => {
					$style = $style.without_attr(Style.italic_bit)
				}
				24 => {
					$style = $style.with_underline_style(0)
				}
				25 => {
					$style = $style.without_attr(Style.blink_bit)
				}
				27 => {
					$style = $style.without_attr(Style.inverse_bit)
				}
				28 => {
					$style = $style.without_attr(Style.invisible_bit)
				}
				29 => {
					$style = $style.without_attr(Style.strikethrough_bit)
				}
				39 => {
					$style = { ..$style, fg: Color.Default }
				}
				49 => {
					$style = { ..$style, bg: Color.Default }
				}
				53 => {
					$style = $style.with_attr(Style.overline_bit)
				}
				55 => {
					$style = $style.without_attr(Style.overline_bit)
				}
				59 => {
					$style = { ..$style, ul_color: Color.Default }
				}
				38 | 48 | 58 => {
					target = if param == 38 {
						ColorTarget.Fg
					} else if param == 48 {
						ColorTarget.Bg
					} else {
						ColorTarget.Underline
					}
					match subparams_for(subparams, $index) {
						Ok(values) =>
							match decode_colon_color(values) {
								Ok(color) => {
									$style = apply_target_color($style, { target, color })
								}
								Err(InvalidColor) => {}
							}
						Err(NoSubparams) =>
							match effective.get($index + 1) {
								Ok(5) =>
									if $index + 2 < effective.len() {
										idx = (effective.get($index + 2) ?? crash "Style.apply_sgr: indexed color out of bounds").to_u8_wrap()
										$style = apply_target_color($style, { target, color: Color.Indexed(idx) })
										$index = $index + 2
									} else {
										$index = effective.len()
									}
								Ok(2) =>
									if $index + 4 < effective.len() {
										r = (effective.get($index + 2) ?? crash "Style.apply_sgr: rgb r out of bounds").to_u8_wrap()
										g = (effective.get($index + 3) ?? crash "Style.apply_sgr: rgb g out of bounds").to_u8_wrap()
										b = (effective.get($index + 4) ?? crash "Style.apply_sgr: rgb b out of bounds").to_u8_wrap()
										$style = apply_target_color($style, { target, color: Color.Rgb(r, g, b) })
										$index = $index + 4
									} else {
										$index = effective.len()
									}
								Ok(_) | Err(OutOfBounds) => {}
							}
					}
				}
				_ =>
					if param >= 30 and param <= 37 {
						$style = { ..$style, fg: Color.Indexed((param - 30).to_u8_wrap()) }
					} else if param >= 40 and param <= 47 {
						$style = { ..$style, bg: Color.Indexed((param - 40).to_u8_wrap()) }
					} else if param >= 90 and param <= 97 {
						$style = { ..$style, fg: Color.Indexed((param - 90 + 8).to_u8_wrap()) }
					} else if param >= 100 and param <= 107 {
						$style = { ..$style, bg: Color.Indexed((param - 100 + 8).to_u8_wrap()) }
					}
			}
			$index = $index + 1
		}
		$style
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

decode_colon_color : List(U32) -> Try(Color, [InvalidColor])
decode_colon_color = |values|
	match values.get(0) {
		Ok(5) =>
			match values.get(1) {
				Ok(idx) => Ok(Color.Indexed(idx.to_u8_wrap()))
				Err(OutOfBounds) => Err(InvalidColor)
			}
		Ok(2) =>
			if values.len() >= 5 {
				r = (values.get(2) ?? crash "Style.decode_colon_color: rgb r out of bounds").to_u8_wrap()
				g = (values.get(3) ?? crash "Style.decode_colon_color: rgb g out of bounds").to_u8_wrap()
				b = (values.get(4) ?? crash "Style.decode_colon_color: rgb b out of bounds").to_u8_wrap()
				Ok(Color.Rgb(r, g, b))
			} else if values.len() == 4 {
				r = (values.get(1) ?? crash "Style.decode_colon_color: rgb r out of bounds").to_u8_wrap()
				g = (values.get(2) ?? crash "Style.decode_colon_color: rgb g out of bounds").to_u8_wrap()
				b = (values.get(3) ?? crash "Style.decode_colon_color: rgb b out of bounds").to_u8_wrap()
				Ok(Color.Rgb(r, g, b))
			} else {
				Err(InvalidColor)
			}
		Ok(_) | Err(OutOfBounds) => Err(InvalidColor)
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
