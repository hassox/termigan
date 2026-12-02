import Color
import Style

Cell := {
    cp : U32,
    fg : Color,
    bg : Color,
    attrs : U16,
    width : U8,
}.{
    is_eq : _

    blank : () -> Cell
    blank = || Cell.{
        cp: 32,
        fg: Color.Default,
        bg: Color.Default,
        attrs: 0,
        width: 1,
    }

    blank_with_bg : Color -> Cell
    blank_with_bg = |bg| Cell.{
        cp: 32,
        fg: Color.Default,
        bg,
        attrs: 0,
        width: 1,
    }

    from_style : U32, Style, U8 -> Cell
    from_style = |cp, style, width| Cell.{
        cp,
        fg: style.fg,
        bg: style.bg,
        attrs: style.attrs,
        width,
    }
}
