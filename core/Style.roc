import Color

Style := {
	fg : Color,
	bg : Color,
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

	default : Style
	default = Style.{
		fg: Color.Default,
		bg: Color.Default,
		attrs: 0,
	}

	with_attr : Style, U16 -> Style
	with_attr = |self, bit| { ..self, attrs: U16.bitwise_or(self.attrs, bit) }

	without_attr : Style, U16 -> Style
	without_attr = |self, bit| { ..self, attrs: U16.bitwise_and(self.attrs, U16.bitwise_not(bit)) }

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
							$style = $style.with_attr(Style.underline_bit)
						}
						Ok(values) =>
							match values.get(0) {
								Ok(0) => {
									$style = $style.without_attr(Style.underline_bit)
								}
								Ok(1) | Ok(2) | Ok(3) | Ok(4) | Ok(5) => {
									$style = $style.with_attr(Style.underline_bit)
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
				22 => {
					$style = $style.without_attr(Style.bold_bit).without_attr(Style.dim_bit)
				}
				23 => {
					$style = $style.without_attr(Style.italic_bit)
				}
				24 => {
					$style = $style.without_attr(Style.underline_bit)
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
				38 | 48 => {
					is_fg = param == 38
					match subparams_for(subparams, $index) {
						Ok(values) =>
							match decode_colon_color(values) {
								Ok(color) => {
									$style = if (is_fg) { ..$style, fg: color } else { ..$style, bg: color }
								}
								Err(InvalidColor) => {}
							}
						Err(NoSubparams) =>
							match effective.get($index + 1) {
								Ok(5) =>
									if $index + 2 < effective.len() {
										idx = (effective.get($index + 2) ?? crash "Style.apply_sgr: indexed color out of bounds").to_u8_wrap()
										color = Color.Indexed(idx)
										$style = if (is_fg) { ..$style, fg: color } else { ..$style, bg: color }
										$index = $index + 2
									} else {
										$index = effective.len()
									}
								Ok(2) =>
									if $index + 4 < effective.len() {
										r = (effective.get($index + 2) ?? crash "Style.apply_sgr: rgb r out of bounds").to_u8_wrap()
										g = (effective.get($index + 3) ?? crash "Style.apply_sgr: rgb g out of bounds").to_u8_wrap()
										b = (effective.get($index + 4) ?? crash "Style.apply_sgr: rgb b out of bounds").to_u8_wrap()
										color = Color.Rgb(r, g, b)
										$style = if (is_fg) { ..$style, fg: color } else { ..$style, bg: color }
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

## Style.apply_sgr sets attributes, clears them with 22..29, and resets on empty params.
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

## Style.apply_sgr ignores truncated extended color sequences without applying stray attributes.
expect Style.default.apply_sgr({ params: [38, 2, 10, 20], subparams: [] }) == Style.default
	and Style.default.apply_sgr({ params: [38, 5], subparams: [] }) == Style.default

## Style.apply_sgr decodes colon RGB with or without colorspace and colon 256-color for fg and bg.
expect {
	fg_cs = Style.default.apply_sgr({ params: [38], subparams: [{ param_index: 0, values: [2, 0, 255, 0, 128] }] })
	fg_short = Style.default.apply_sgr({ params: [38], subparams: [{ param_index: 0, values: [2, 255, 0, 128] }] })
	bg_cs = Style.default.apply_sgr({ params: [48], subparams: [{ param_index: 0, values: [2, 1, 10, 20, 30, 0, 5] }] })
	bg_short = Style.default.apply_sgr({ params: [48], subparams: [{ param_index: 0, values: [2, 40, 50, 60] }] })
	idx = Style.default.apply_sgr({
		params: [38, 48],
		subparams: [
			{ param_index: 0, values: [5, 196] },
			{ param_index: 1, values: [5, 27] },
		],
	})
	fg_cs.fg == Color.Rgb(255, 0, 128)
		and fg_short.fg == Color.Rgb(255, 0, 128)
		and bg_cs.bg == Color.Rgb(10, 20, 30)
		and bg_short.bg == Color.Rgb(40, 50, 60)
		and idx.fg == Color.Indexed(196)
		and idx.bg == Color.Indexed(27)
}

## Style.apply_sgr toggles underline for 4:0 and 4:1..4:5 and ignores values above 5.
expect {
	on_all = [1.U32, 2, 3, 4, 5].all(|v|
		Style.default.apply_sgr({ params: [4], subparams: [{ param_index: 0, values: [v] }] }).attrs == Style.underline_bit)
	underlined = Style.default.with_attr(Style.underline_bit)
	off = underlined.apply_sgr({ params: [4], subparams: [{ param_index: 0, values: [0] }] })
	ignored_on = Style.default.apply_sgr({ params: [4], subparams: [{ param_index: 0, values: [6] }] })
	ignored_off = underlined.apply_sgr({ params: [4], subparams: [{ param_index: 0, values: [6] }] })
	on_all and off.attrs == 0 and ignored_on.attrs == 0 and ignored_off.attrs == Style.underline_bit
}

## Style.apply_sgr mixes colon and semicolon params and isolates truncated colon color entries.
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
	unsupported = Style.default.apply_sgr({
		params: [38, 58, 1],
		subparams: [
			{ param_index: 0, values: [3, 0, 10, 20, 30] },
			{ param_index: 1, values: [2, 0, 255, 0, 0] },
		],
	})
	mixed.attrs == 9
		and mixed.fg == Color.Rgb(255, 100, 0)
		and mixed.bg == Color.Indexed(200)
		and trunc_rgb.fg == Color.Default
		and trunc_rgb.attrs == Style.bold_bit
		and trunc_rgb3.fg == Color.Default
		and trunc_rgb3.attrs == Style.italic_bit
		and trunc_idx.bg == Color.Default
		and trunc_idx.attrs == Style.inverse_bit
		and unsupported.fg == Color.Default
		and unsupported.attrs == Style.bold_bit
}
