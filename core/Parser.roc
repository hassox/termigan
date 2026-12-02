max_params : U64
max_params = 16

max_osc_len : U64
max_osc_len = 4096

Parser := {
    state : Parser.State,
    params : List(U32),
    cur_param : U32,
    has_param : Bool,
    csi_private : U8,
    csi_inter : U8,
    osc_buf : List(U8),
}.{
    State := [
        Ground,
        Utf8Seq(U32, U8),
        Escape,
        EscapeIntermediate(U8),
        CsiEntry,
        CsiParam,
        CsiIntermediate,
        CsiIgnore,
        OscString,
        OscEsc,
        DcsIgnore,
    ].{
        is_eq : _
    }

    Action := [
        Print(U32),
        Execute(U8),
        EscDispatch(U8, U8),
        CsiDispatch(U8, U8, List(U32), U8),
        OscDispatch(List(U8)),
    ].{
        is_eq : _
    }

    init : () -> Parser
    init = || Parser.{
        state: Parser.State.Ground,
        params: [],
        cur_param: 0,
        has_param: False,
        csi_private: 0,
        csi_inter: 0,
        osc_buf: [],
    }

    reset_to_ground : Parser -> Parser
    reset_to_ground = |_self| Parser.init()

    enter_escape : Parser -> Parser
    enter_escape = |_self| Parser.{
        state: Parser.State.Escape,
        params: [],
        cur_param: 0,
        has_param: False,
        csi_private: 0,
        csi_inter: 0,
        osc_buf: [],
    }

    push_param : List(U32), U32 -> List(U32)
    push_param = |params, val| {
        if params.len() < max_params {
            params.append(val)
        } else {
            params
        }
    }

    finalize_params : Parser -> List(U32)
    finalize_params = |p| {
        if p.has_param or p.params.len() > 0 {
            push_param(p.params, p.cur_param)
        } else {
            []
        }
    }

    step_ground : Parser, U8 -> (Parser, List(Parser.Action))
    step_ground = |self, byte| {
        if byte == 0x1b {
            (enter_escape(self), [])
        } else if byte < 0x20 or byte == 0x7f {
            (reset_to_ground(self), [Parser.Action.Execute(byte)])
        } else if byte < 0x80 {
            (reset_to_ground(self), [Parser.Action.Print(byte.to_u32())])
        } else if byte >= 0xc2 and byte <= 0xdf {
            acc = (byte - 0xc0).to_u32()
            ({ ..Parser.init(), state: Parser.State.Utf8Seq(acc, 1) }, [])
        } else if byte >= 0xe0 and byte <= 0xef {
            acc = (byte - 0xe0).to_u32()
            ({ ..Parser.init(), state: Parser.State.Utf8Seq(acc, 2) }, [])
        } else if byte >= 0xf0 and byte <= 0xf4 {
            acc = (byte - 0xf0).to_u32()
            ({ ..Parser.init(), state: Parser.State.Utf8Seq(acc, 3) }, [])
        } else {
            (reset_to_ground(self), [Parser.Action.Print(65533)])
        }
    }

    step_byte : Parser, U8 -> (Parser, List(Parser.Action))
    step_byte = |self, byte| {
        if byte == 0x18 or byte == 0x1a {
            (reset_to_ground(self), [])
        } else if byte == 0x1b {
            match self.state {
                OscString => ({ ..self, state: Parser.State.OscEsc }, [])
                _ => (enter_escape(self), [])
            }
        } else {
            match self.state {
                Ground => step_ground(self, byte)
                Utf8Seq(acc, rem) => {
                    if byte >= 0x80 and byte <= 0xbf {
                        next_acc = acc * 64 + (byte - 0x80).to_u32()
                        if rem <= 1 {
                            cp = if (next_acc > 0x10ffff) 65533 else next_acc
                            (reset_to_ground(self), [Parser.Action.Print(cp)])
                        } else {
                            ({ ..self, state: Parser.State.Utf8Seq(next_acc, rem - 1) }, [])
                        }
                    } else {
                        (next_p, acts) = step_ground(Parser.init(), byte)
                        (next_p, [Parser.Action.Print(65533)].concat(acts))
                    }
                }
                Escape => {
                    if byte == 0x5b {
                        ({ ..Parser.init(), state: Parser.State.CsiEntry }, [])
                    } else if byte == 0x5d {
                        ({ ..Parser.init(), state: Parser.State.OscString }, [])
                    } else if byte == 0x50 or byte == 0x58 or byte == 0x5e or byte == 0x5f {
                        ({ ..Parser.init(), state: Parser.State.DcsIgnore }, [])
                    } else if byte >= 0x20 and byte <= 0x2f {
                        ({ ..Parser.init(), state: Parser.State.EscapeIntermediate(byte) }, [])
                    } else if byte < 0x20 {
                        (self, [Parser.Action.Execute(byte)])
                    } else if byte >= 0x30 and byte <= 0x7e {
                        (Parser.init(), [Parser.Action.EscDispatch(0, byte)])
                    } else {
                        (Parser.init(), [])
                    }
                }
                EscapeIntermediate(inter) => {
                    if byte >= 0x20 and byte <= 0x2f {
                        ({ ..self, state: Parser.State.EscapeIntermediate(byte) }, [])
                    } else if byte < 0x20 {
                        (self, [Parser.Action.Execute(byte)])
                    } else if byte >= 0x30 and byte <= 0x7e {
                        (Parser.init(), [Parser.Action.EscDispatch(inter, byte)])
                    } else {
                        (Parser.init(), [])
                    }
                }
                CsiEntry => {
                    if byte < 0x20 {
                        (self, [Parser.Action.Execute(byte)])
                    } else if byte >= 0x30 and byte <= 0x39 {
                        d = (byte - 0x30).to_u32()
                        ({ ..self, state: Parser.State.CsiParam, cur_param: d, has_param: True }, [])
                    } else if byte == 0x3b {
                        ({ ..self, state: Parser.State.CsiParam, params: push_param(self.params, 0), cur_param: 0, has_param: False }, [])
                    } else if byte >= 0x3c and byte <= 0x3f {
                        ({ ..self, state: Parser.State.CsiParam, csi_private: byte }, [])
                    } else if byte >= 0x20 and byte <= 0x2f {
                        ({ ..self, state: Parser.State.CsiIntermediate, csi_inter: byte }, [])
                    } else if byte >= 0x40 and byte <= 0x7e {
                        (Parser.init(), [Parser.Action.CsiDispatch(self.csi_private, self.csi_inter, [], byte)])
                    } else if byte == 0x3a {
                        ({ ..self, state: Parser.State.CsiIgnore }, [])
                    } else {
                        ({ ..self, state: Parser.State.CsiIgnore }, [])
                    }
                }
                CsiParam => {
                    if byte < 0x20 {
                        (self, [Parser.Action.Execute(byte)])
                    } else if byte >= 0x30 and byte <= 0x39 {
                        d = (byte - 0x30).to_u32()
                        next_val = if (self.cur_param < 100000) self.cur_param * 10 + d else 999999
                        ({ ..self, cur_param: next_val, has_param: True }, [])
                    } else if byte == 0x3b {
                        ({ ..self, params: push_param(self.params, self.cur_param), cur_param: 0, has_param: False }, [])
                    } else if byte >= 0x20 and byte <= 0x2f {
                        ({ ..self, state: Parser.State.CsiIntermediate, csi_inter: byte }, [])
                    } else if byte >= 0x40 and byte <= 0x7e {
                        final_params = finalize_params(self)
                        (Parser.init(), [Parser.Action.CsiDispatch(self.csi_private, self.csi_inter, final_params, byte)])
                    } else {
                        ({ ..self, state: Parser.State.CsiIgnore }, [])
                    }
                }
                CsiIntermediate => {
                    if byte < 0x20 {
                        (self, [Parser.Action.Execute(byte)])
                    } else if byte >= 0x20 and byte <= 0x2f {
                        ({ ..self, csi_inter: byte }, [])
                    } else if byte >= 0x40 and byte <= 0x7e {
                        final_params = finalize_params(self)
                        (Parser.init(), [Parser.Action.CsiDispatch(self.csi_private, self.csi_inter, final_params, byte)])
                    } else {
                        ({ ..self, state: Parser.State.CsiIgnore }, [])
                    }
                }
                CsiIgnore => {
                    if byte < 0x20 {
                        (self, [Parser.Action.Execute(byte)])
                    } else if byte >= 0x40 and byte <= 0x7e {
                        (Parser.init(), [])
                    } else {
                        (self, [])
                    }
                }
                OscString => {
                    if byte == 0x07 {
                        (Parser.init(), [Parser.Action.OscDispatch(self.osc_buf)])
                    } else if byte >= 0x20 or byte == 0x09 {
                        next_buf = if self.osc_buf.len() < max_osc_len {
                            self.osc_buf.append(byte)
                        } else {
                            self.osc_buf
                        }
                        ({ ..self, osc_buf: next_buf }, [])
                    } else {
                        (self, [])
                    }
                }
                OscEsc => {
                    if byte == 0x5c {
                        (Parser.init(), [Parser.Action.OscDispatch(self.osc_buf)])
                    } else {
                        step_byte(enter_escape(self), byte)
                    }
                }
                DcsIgnore => (self, [])
            }
        }
    }

    feed : Parser, List(U8) -> (Parser, List(Parser.Action))
    feed = |self, bytes| {
        var $p = self
        var $out = List.with_capacity(bytes.len())
        for b in bytes {
            (next_p, acts) = step_byte($p, b)
            $p = next_p
            for a in acts {
                $out = $out.append(a)
            }
        }
        ($p, $out)
    }
}

expect {
    (p1, a1) = Parser.init().feed([0xc3])
    (p2, a2) = p1.feed([0xa9])
    a1 == [] and a2 == [Parser.Action.Print(233)] and p2.state == Parser.State.Ground
}

expect {
    (p, acts) = Parser.init().feed("\u(001b)[31;44m".to_utf8())
    p.state == Parser.State.Ground and acts == [Parser.Action.CsiDispatch(0, 0, [31, 44], 109)]
}

expect {
    (p, acts) = Parser.init().feed("\u(001b)]2;termigan\u(0007)".to_utf8())
    p.state == Parser.State.Ground and acts == [Parser.Action.OscDispatch("2;termigan".to_utf8())]
}

expect {
    (p, acts) = Parser.init().feed("\u(001b)]0;hi\u(001b)\\".to_utf8())
    p.state == Parser.State.Ground and acts == [Parser.Action.OscDispatch("0;hi".to_utf8())]
}
