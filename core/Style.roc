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

	apply_sgr : Style, List(U32) -> Style
	apply_sgr = |start_style, params| {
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
				4 => {
					$style = $style.with_attr(Style.underline_bit)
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

## Style.apply_sgr sets attributes, clears them with 22..29, and resets on empty params.
expect {
	styled = Style.default.apply_sgr([1, 3, 38, 2, 10, 20, 30, 48, 5, 196])
	cleared = styled.apply_sgr([22, 39])
	reset = cleared.apply_sgr([])
	styled.attrs == 5
		and styled.fg == Color.Rgb(10, 20, 30)
		and styled.bg == Color.Indexed(196)
		and cleared.attrs == 4
		and cleared.fg == Color.Default
		and reset == Style.default
}

## Style.apply_sgr ignores truncated extended color sequences without applying stray attributes.
expect Style.default.apply_sgr([38, 2, 10, 20]) == Style.default and Style.default.apply_sgr([38, 5]) == Style.default
