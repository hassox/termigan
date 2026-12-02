Cursor := {
    row : U32,
    col : U32,
    pending_wrap : Bool,
}.{
    is_eq : _

    origin : () -> Cursor
    origin = || Cursor.{
        row: 0,
        col: 0,
        pending_wrap: False,
    }
}
