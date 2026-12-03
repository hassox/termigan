max_params : U64
max_params = 16

max_osc_len : U64
max_osc_len = 4096

replacement_codepoint : U32
replacement_codepoint = 0xfffd

Parser :: {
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
		Utf8Seq({ codepoint : U32, remaining : U8 }),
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
		EscDispatch({ intermediate : U8, final_byte : U8 }),
		CsiDispatch({ private_prefix : U8, intermediate : U8, params : List(U32), final_byte : U8 }),
		OscDispatch(List(U8)),
	].{
		is_eq : _
	}

	init : Parser
	init = Parser.{
		state: Parser.State.Ground,
		params: [],
		cur_param: 0,
		has_param: False,
		csi_private: 0,
		csi_inter: 0,
		osc_buf: [],
	}

	state : Parser -> Parser.State
	state = |self| self.state

	feed : Parser, List(U8) -> { parser : Parser, actions : List(Parser.Action) }
	feed = |self, bytes| {
		var $parser = self
		var $actions = List.with_capacity(bytes.len())
		for byte in bytes {
			stepped = step_byte($parser, byte)
			$parser = stepped.parser
			for action in stepped.actions {
				$actions = $actions.append(action)
			}
		}
		{ parser: $parser, actions: $actions }
	}
}

enter_escape : Parser
enter_escape = Parser.{
	state: Parser.State.Escape,
	params: [],
	cur_param: 0,
	has_param: False,
	csi_private: 0,
	csi_inter: 0,
	osc_buf: [],
}

push_param : List(U32), U32 -> List(U32)
push_param = |params, val|
	if params.len() < max_params {
		params.append(val)
	} else {
		params
	}

finalize_params : Parser -> List(U32)
finalize_params = |parser|
	if parser.has_param or parser.params.len() > 0 {
		push_param(parser.params, parser.cur_param)
	} else {
		[]
	}

step_ground : U8 -> { parser : Parser, actions : List(Parser.Action) }
step_ground = |byte|
	if byte == 0x1b {
		{ parser: enter_escape, actions: [] }
	} else if byte < 0x20 or byte == 0x7f {
		{ parser: Parser.init, actions: [Parser.Action.Execute(byte)] }
	} else if byte < 0x80 {
		{ parser: Parser.init, actions: [Parser.Action.Print(byte.to_u32())] }
	} else if byte >= 0xc2 and byte <= 0xdf {
		codepoint = (byte - 0xc0).to_u32()
		{ parser: { ..Parser.init, state: Parser.State.Utf8Seq({ codepoint, remaining: 1 }) }, actions: [] }
	} else if byte >= 0xe0 and byte <= 0xef {
		codepoint = (byte - 0xe0).to_u32()
		{ parser: { ..Parser.init, state: Parser.State.Utf8Seq({ codepoint, remaining: 2 }) }, actions: [] }
	} else if byte >= 0xf0 and byte <= 0xf4 {
		codepoint = (byte - 0xf0).to_u32()
		{ parser: { ..Parser.init, state: Parser.State.Utf8Seq({ codepoint, remaining: 3 }) }, actions: [] }
	} else {
		{ parser: Parser.init, actions: [Parser.Action.Print(replacement_codepoint)] }
	}

step_byte : Parser, U8 -> { parser : Parser, actions : List(Parser.Action) }
step_byte = |self, byte|
	if byte == 0x18 or byte == 0x1a {
		{ parser: Parser.init, actions: [] }
	} else if byte == 0x1b {
		match self.state {
			OscString => { parser: { ..self, state: Parser.State.OscEsc }, actions: [] }
			Ground
			| Utf8Seq(_)
			| Escape
			| EscapeIntermediate(_)
			| CsiEntry
			| CsiParam
			| CsiIntermediate
			| CsiIgnore
			| OscEsc
			| DcsIgnore => { parser: enter_escape, actions: [] }
		}
	} else {
		match self.state {
			Ground => step_ground(byte)
			Utf8Seq({ codepoint, remaining }) =>
				if byte >= 0x80 and byte <= 0xbf {
					next_cp = codepoint * 64 + (byte - 0x80).to_u32()
					if remaining <= 1 {
						valid_cp = if (next_cp > 0x10ffff) replacement_codepoint else next_cp
						{ parser: Parser.init, actions: [Parser.Action.Print(valid_cp)] }
					} else {
						next_state = Parser.State.Utf8Seq({ codepoint: next_cp, remaining: remaining - 1 })
						{ parser: { ..self, state: next_state }, actions: [] }
					}
				} else {
					replayed = step_ground(byte)
					{
						parser: replayed.parser,
						actions: List.join([[Parser.Action.Print(replacement_codepoint)], replayed.actions]),
					}
				}
			Escape =>
				match byte {
					'[' => { parser: { ..Parser.init, state: Parser.State.CsiEntry }, actions: [] }
					']' => { parser: { ..Parser.init, state: Parser.State.OscString }, actions: [] }
					'P' | 'X' | '^' | '_' => { parser: { ..Parser.init, state: Parser.State.DcsIgnore }, actions: [] }
					_ =>
						if byte >= 0x20 and byte <= 0x2f {
							{ parser: { ..Parser.init, state: Parser.State.EscapeIntermediate(byte) }, actions: [] }
						} else if byte < 0x20 {
							{ parser: self, actions: [Parser.Action.Execute(byte)] }
						} else if byte >= 0x30 and byte <= 0x7e {
							{ parser: Parser.init, actions: [Parser.Action.EscDispatch({ intermediate: 0, final_byte: byte })] }
						} else {
							{ parser: Parser.init, actions: [] }
						}
				}
			EscapeIntermediate(intermediate) =>
				if byte >= 0x20 and byte <= 0x2f {
					{ parser: { ..self, state: Parser.State.EscapeIntermediate(byte) }, actions: [] }
				} else if byte < 0x20 {
					{ parser: self, actions: [Parser.Action.Execute(byte)] }
				} else if byte >= 0x30 and byte <= 0x7e {
					{ parser: Parser.init, actions: [Parser.Action.EscDispatch({ intermediate, final_byte: byte })] }
				} else {
					{ parser: Parser.init, actions: [] }
				}
			CsiEntry =>
				if byte < 0x20 {
					{ parser: self, actions: [Parser.Action.Execute(byte)] }
				} else if byte >= '0' and byte <= '9' {
					digit = (byte - '0').to_u32()
					{ parser: { ..self, state: Parser.State.CsiParam, cur_param: digit, has_param: True }, actions: [] }
				} else if byte == ';' {
					next_params = push_param(self.params, 0)
					{
						parser: { ..self, state: Parser.State.CsiParam, params: next_params, cur_param: 0, has_param: False },
						actions: [],
					}
				} else if byte >= '<' and byte <= '?' {
					{ parser: { ..self, state: Parser.State.CsiParam, csi_private: byte }, actions: [] }
				} else if byte >= 0x20 and byte <= 0x2f {
					{ parser: { ..self, state: Parser.State.CsiIntermediate, csi_inter: byte }, actions: [] }
				} else if byte >= 0x40 and byte <= 0x7e {
					action = Parser.Action.CsiDispatch({
						private_prefix: self.csi_private,
						intermediate: self.csi_inter,
						params: [],
						final_byte: byte,
					})
					{ parser: Parser.init, actions: [action] }
				} else {
					{ parser: { ..self, state: Parser.State.CsiIgnore }, actions: [] }
				}
			CsiParam =>
				if byte < 0x20 {
					{ parser: self, actions: [Parser.Action.Execute(byte)] }
				} else if byte >= '0' and byte <= '9' {
					digit = (byte - '0').to_u32()
					next_val = if (self.cur_param < 100000) self.cur_param * 10 + digit else 999999
					{ parser: { ..self, cur_param: next_val, has_param: True }, actions: [] }
				} else if byte == ';' {
					next_params = push_param(self.params, self.cur_param)
					{ parser: { ..self, params: next_params, cur_param: 0, has_param: False }, actions: [] }
				} else if byte >= 0x20 and byte <= 0x2f {
					{ parser: { ..self, state: Parser.State.CsiIntermediate, csi_inter: byte }, actions: [] }
				} else if byte >= 0x40 and byte <= 0x7e {
					action = Parser.Action.CsiDispatch({
						private_prefix: self.csi_private,
						intermediate: self.csi_inter,
						params: finalize_params(self),
						final_byte: byte,
					})
					{ parser: Parser.init, actions: [action] }
				} else {
					{ parser: { ..self, state: Parser.State.CsiIgnore }, actions: [] }
				}
			CsiIntermediate =>
				if byte < 0x20 {
					{ parser: self, actions: [Parser.Action.Execute(byte)] }
				} else if byte >= 0x20 and byte <= 0x2f {
					{ parser: { ..self, csi_inter: byte }, actions: [] }
				} else if byte >= 0x40 and byte <= 0x7e {
					action = Parser.Action.CsiDispatch({
						private_prefix: self.csi_private,
						intermediate: self.csi_inter,
						params: finalize_params(self),
						final_byte: byte,
					})
					{ parser: Parser.init, actions: [action] }
				} else {
					{ parser: { ..self, state: Parser.State.CsiIgnore }, actions: [] }
				}
			CsiIgnore =>
				if byte < 0x20 {
					{ parser: self, actions: [Parser.Action.Execute(byte)] }
				} else if byte >= 0x40 and byte <= 0x7e {
					{ parser: Parser.init, actions: [] }
				} else {
					{ parser: self, actions: [] }
				}
			OscString =>
				if byte == 0x07 {
					{ parser: Parser.init, actions: [Parser.Action.OscDispatch(self.osc_buf)] }
				} else if byte >= 0x20 or byte == 0x09 {
					buf = self.osc_buf
					# Park osc_buf so self releases its reference and appends mutate in place.
					parked = { ..self, osc_buf: [] }
					next_buf = if buf.len() < max_osc_len {
						buf.append(byte)
					} else {
						buf
					}
					{ parser: { ..parked, osc_buf: next_buf }, actions: [] }
				} else {
					{ parser: self, actions: [] }
				}
			OscEsc =>
				if byte == '\\' {
					{ parser: Parser.init, actions: [Parser.Action.OscDispatch(self.osc_buf)] }
				} else {
					step_byte(enter_escape, byte)
				}
			DcsIgnore => { parser: self, actions: [] }
		}
	}

## UTF-8 sequences split across chunks reassemble and return to Ground.
expect {
	step1 = Parser.init.feed([0xc3])
	step2 = step1.parser.feed([0xa9])
	step1.actions == [] and step2.actions == [Parser.Action.Print(233)] and step2.parser.state() == Parser.State.Ground
}

## CSI SGR sequence parses semicolon-separated parameters and final byte.
expect {
	res = Parser.init.feed("\u(001b)[31;44m".to_utf8())
	expected = [Parser.Action.CsiDispatch({ private_prefix: 0, intermediate: 0, params: [31, 44], final_byte: 'm' })]
	res.parser.state() == Parser.State.Ground and res.actions == expected
}

## OSC sequence terminated by BEL dispatches its payload.
expect {
	res = Parser.init.feed("\u(001b)]2;termigan\u(0007)".to_utf8())
	res.parser.state() == Parser.State.Ground and res.actions == [Parser.Action.OscDispatch("2;termigan".to_utf8())]
}

## OSC sequence terminated by ST (ESC \) dispatches its payload.
expect {
	res = Parser.init.feed("\u(001b)]0;hi\u(001b)\\".to_utf8())
	res.parser.state() == Parser.State.Ground and res.actions == [Parser.Action.OscDispatch("0;hi".to_utf8())]
}

## Truncated UTF-8 emits U+FFFD and replays the interrupting ground byte.
expect {
	res = Parser.init.feed([0xc3, 'A'])
	res.parser.state() == Parser.State.Ground and res.actions == [Parser.Action.Print(0xfffd), Parser.Action.Print('A')]
}

## CSI parameter list caps at 16 entries to bound memory.
expect {
	res = Parser.init.feed("\u(001b)[1;2;3;4;5;6;7;8;9;10;11;12;13;14;15;16;17;18m".to_utf8())
	match res.actions {
		[CsiDispatch({ params, .. })] => params.len() == 16
		_ => False
	}
}

## OSC buffer caps at 4096 bytes to prevent unbounded accumulation.
expect {
	oversized = List.join(["\u(001b)]2;".to_utf8(), List.repeat('a', 5000), [0x07]])
	res = Parser.init.feed(oversized)
	match res.actions {
		[OscDispatch(payload)] => payload.len() == 4096
		_ => False
	}
}
