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

    default : () -> Style
    default = || Style.{
        fg: Color.Default,
        bg: Color.Default,
        attrs: 0,
    }
}
