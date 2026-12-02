Modes := {
    cursor_visible : Bool,
    alt_screen : Bool,
    app_cursor_keys : Bool,
    bracketed_paste : Bool,
    auto_wrap : Bool,
    origin_mode : Bool,
    insert_mode : Bool,
    dec_line_drawing : Bool,
    mouse_mode : U16,
    sgr_mouse : Bool,
    cursor_style : U8,
    modify_other_keys : U8,
}.{
    is_eq : _

    default : () -> Modes
    default = || Modes.{
        cursor_visible: True,
        alt_screen: False,
        app_cursor_keys: False,
        bracketed_paste: False,
        auto_wrap: True,
        origin_mode: False,
        insert_mode: False,
        dec_line_drawing: False,
        mouse_mode: 0,
        sgr_mouse: False,
        cursor_style: 2,
        modify_other_keys: 0,
    }
}
