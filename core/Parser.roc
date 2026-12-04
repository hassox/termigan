max_params : U64
max_params = 16

max_subparams : U64
max_subparams = 8

max_osc_len : U64
max_osc_len = 4096

replacement_codepoint : U32
replacement_codepoint = 0xfffd

Parser :: {
	state : Parser.State,
	params : List(U32),
	cur_param : U32,
	has_param : Bool,
	subparams : List({ param_index : U8, values : List(U32) }),
	cur_subparams : List(U32),
	cur_subparam : U32,
	in_subparam : Bool,
	csi_private : U8,
	csi_inter : U8,
	osc_buf : List(U8),
}.{
	State := [
		Ground,
		Utf8Seq({ codepoint : U32, remaining : U8, lower : U8, upper : U8 }),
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

	OscTerminator := [
		Bel,
		St,
	].{
		is_eq : _
	}

	Action := [
		Print(U32),
		Execute(U8),
		EscDispatch({ intermediate : U8, final_byte : U8 }),
		CsiDispatch(
			{
				private_prefix : U8,
				intermediate : U8,
				params : List(U32),
				subparams : List({ param_index : U8, values : List(U32) }),
				final_byte : U8,
			},
		),
		OscDispatch({ payload : List(U8), terminator : Parser.OscTerminator }),
	].{
		is_eq : _
	}

	StepActions := [
		None,
		One(Parser.Action),
		ReplaceThen(Parser.Action),
	].{
		is_eq : _
	}

	init : Parser
	init = Parser.{
		state: Parser.State.Ground,
		params: [],
		cur_param: 0,
		has_param: False,
		subparams: [],
		cur_subparams: [],
		cur_subparam: 0,
		in_subparam: False,
		csi_private: 0,
		csi_inter: 0,
		osc_buf: [],
	}

	state : Parser -> Parser.State
	state = |self| self.state

	is_ground : Parser -> Bool
	is_ground = |self| self.state == Parser.State.Ground

	step : Parser, U8 -> { parser : Parser, actions : Parser.StepActions }
	step = |self, byte| step_byte(self, byte)

	feed : Parser, List(U8) -> { parser : Parser, actions : List(Parser.Action) }
	feed = |self, bytes| {
		var $parser = self
		var $actions = List.with_capacity(bytes.len())
		for byte in bytes {
			{ parser: next_parser, actions: step_actions } = Parser.step($parser, byte)
			$parser = next_parser
			$actions = match step_actions {
				None => $actions
				One(action) => $actions.append(action)
				ReplaceThen(second) => $actions.append(Parser.Action.Print(replacement_codepoint)).append(second)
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
	subparams: [],
	cur_subparams: [],
	cur_subparam: 0,
	in_subparam: False,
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

push_subparam : List(U32), U32 -> List(U32)
push_subparam = |values, val|
	if values.len() < max_subparams {
		values.append(val)
	} else {
		values
	}

commit_current_param : Parser -> Parser
commit_current_param = |parser| {
	param_idx = parser.params.len()
	if param_idx < max_params {
		params = parser.params
		subparams = parser.subparams
		cur_subparams = parser.cur_subparams
		cur_param = parser.cur_param
		cur_subparam = parser.cur_subparam
		in_subparam = parser.in_subparam
		parked = { ..parser, params: [], subparams: [], cur_subparams: [] }
		next_params = params.append(cur_param)
		next_subparams = if in_subparam {
			values = push_subparam(cur_subparams, cur_subparam)
			subparams.append({ param_index: param_idx.to_u8_wrap(), values })
		} else {
			subparams
		}
		{
			..parked,
			params: next_params,
			cur_param: 0,
			has_param: False,
			subparams: next_subparams,
			cur_subparams: [],
			cur_subparam: 0,
			in_subparam: False,
		}
	} else {
		{
			..parser,
			cur_param: 0,
			has_param: False,
			cur_subparams: [],
			cur_subparam: 0,
			in_subparam: False,
		}
	}
}

finalize_csi : Parser -> { params : List(U32), subparams : List({ param_index : U8, values : List(U32) }) }
finalize_csi = |parser|
	if parser.has_param or parser.params.len() > 0 {
		committed = commit_current_param(parser)
		{ params: committed.params, subparams: committed.subparams }
	} else {
		{ params: [], subparams: [] }
	}

step_ground : U8 -> { parser : Parser, action : [NoAction, Emit(Parser.Action)] }
step_ground = |byte|
	if byte == 0x1b {
		{ parser: enter_escape, action: NoAction }
	} else if byte < 0x20 or byte == 0x7f {
		{ parser: Parser.init, action: Emit(Parser.Action.Execute(byte)) }
	} else if byte < 0x80 {
		{ parser: Parser.init, action: Emit(Parser.Action.Print(byte.to_u32())) }
	} else if byte >= 0xc2 and byte <= 0xdf {
		codepoint = (byte - 0xc0).to_u32()
		state = Parser.State.Utf8Seq({ codepoint, remaining: 1, lower: 0x80, upper: 0xbf })
		{ parser: { ..Parser.init, state }, action: NoAction }
	} else if byte >= 0xe0 and byte <= 0xef {
		codepoint = (byte - 0xe0).to_u32()
		lower = if (byte == 0xe0) 0xa0.U8 else 0x80.U8
		upper = if (byte == 0xed) 0x9f.U8 else 0xbf.U8
		state = Parser.State.Utf8Seq({ codepoint, remaining: 2, lower, upper })
		{ parser: { ..Parser.init, state }, action: NoAction }
	} else if byte >= 0xf0 and byte <= 0xf4 {
		codepoint = (byte - 0xf0).to_u32()
		lower = if (byte == 0xf0) 0x90.U8 else 0x80.U8
		upper = if (byte == 0xf4) 0x8f.U8 else 0xbf.U8
		state = Parser.State.Utf8Seq({ codepoint, remaining: 3, lower, upper })
		{ parser: { ..Parser.init, state }, action: NoAction }
	} else {
		{ parser: Parser.init, action: Emit(Parser.Action.Print(replacement_codepoint)) }
	}

step_byte : Parser, U8 -> { parser : Parser, actions : Parser.StepActions }
step_byte = |self, byte|
	if byte == 0x18 or byte == 0x1a {
		{ parser: Parser.init, actions: Parser.StepActions.None }
	} else if byte == 0x1b {
		match self.state {
			OscString => { parser: { ..self, state: Parser.State.OscEsc }, actions: Parser.StepActions.None }
			Utf8Seq(_) => { parser: enter_escape, actions: Parser.StepActions.One(Parser.Action.Print(replacement_codepoint)) }
			Ground
			| Escape
			| EscapeIntermediate(_)
			| CsiEntry
			| CsiParam
			| CsiIntermediate
			| CsiIgnore
			| OscEsc
			| DcsIgnore => { parser: enter_escape, actions: Parser.StepActions.None }
		}
	} else {
		match self.state {
			Ground =>
				if byte >= 0x20 and byte < 0x7f {
					{ parser: self, actions: Parser.StepActions.One(Parser.Action.Print(byte.to_u32())) }
				} else if byte < 0x20 or byte == 0x7f {
					{ parser: self, actions: Parser.StepActions.One(Parser.Action.Execute(byte)) }
				} else {
					stepped = step_ground(byte)
					actions = match stepped.action {
						NoAction => Parser.StepActions.None
						Emit(action) => Parser.StepActions.One(action)
					}
					{ parser: stepped.parser, actions }
				}
			Utf8Seq({ codepoint, remaining, lower, upper }) =>
				if byte >= lower and byte <= upper {
					next_cp = codepoint * 64 + (byte - 0x80).to_u32()
					if remaining <= 1 {
						{ parser: Parser.init, actions: Parser.StepActions.One(Parser.Action.Print(next_cp)) }
					} else {
						next_state = Parser.State.Utf8Seq({
							codepoint: next_cp,
							remaining: remaining - 1,
							lower: 0x80,
							upper: 0xbf,
						})
						{ parser: { ..self, state: next_state }, actions: Parser.StepActions.None }
					}
				} else {
					replayed = step_ground(byte)
					actions = match replayed.action {
						NoAction => Parser.StepActions.One(Parser.Action.Print(replacement_codepoint))
						Emit(action) => Parser.StepActions.ReplaceThen(action)
					}
					{ parser: replayed.parser, actions }
				}
			Escape =>
				match byte {
					'[' => { parser: { ..Parser.init, state: Parser.State.CsiEntry }, actions: Parser.StepActions.None }
					']' => { parser: { ..Parser.init, state: Parser.State.OscString }, actions: Parser.StepActions.None }
					'P' | 'X' | '^' | '_' => { parser: { ..Parser.init, state: Parser.State.DcsIgnore }, actions: Parser.StepActions.None }
					_ =>
						if byte >= 0x20 and byte <= 0x2f {
							{ parser: { ..Parser.init, state: Parser.State.EscapeIntermediate(byte) }, actions: Parser.StepActions.None }
						} else if byte < 0x20 {
							{ parser: self, actions: Parser.StepActions.One(Parser.Action.Execute(byte)) }
						} else if byte >= 0x30 and byte <= 0x7e {
							{
								parser: Parser.init,
								actions: Parser.StepActions.One(Parser.Action.EscDispatch({ intermediate: 0, final_byte: byte })),
							}
						} else {
							{ parser: Parser.init, actions: Parser.StepActions.None }
						}
				}
			EscapeIntermediate(intermediate) =>
				if byte >= 0x20 and byte <= 0x2f {
					{ parser: { ..self, state: Parser.State.EscapeIntermediate(byte) }, actions: Parser.StepActions.None }
				} else if byte < 0x20 {
					{ parser: self, actions: Parser.StepActions.One(Parser.Action.Execute(byte)) }
				} else if byte >= 0x30 and byte <= 0x7e {
					{
						parser: Parser.init,
						actions: Parser.StepActions.One(Parser.Action.EscDispatch({ intermediate, final_byte: byte })),
					}
				} else {
					{ parser: Parser.init, actions: Parser.StepActions.None }
				}
			CsiEntry =>
				if byte < 0x20 {
					{ parser: self, actions: Parser.StepActions.One(Parser.Action.Execute(byte)) }
				} else if byte >= '0' and byte <= '9' {
					digit = (byte - '0').to_u32()
					{ parser: { ..self, state: Parser.State.CsiParam, cur_param: digit, has_param: True }, actions: Parser.StepActions.None }
				} else if byte == ';' {
					params = self.params
					parked = { ..self, params: [] }
					next_params = push_param(params, 0)
					{
						parser: { ..parked, state: Parser.State.CsiParam, params: next_params, cur_param: 0, has_param: False },
						actions: Parser.StepActions.None,
					}
				} else if byte == ':' {
					{
						parser: {
							..self,
							state: Parser.State.CsiParam,
							cur_param: 0,
							has_param: True,
							in_subparam: True,
							cur_subparam: 0,
							cur_subparams: [],
						},
						actions: Parser.StepActions.None,
					}
				} else if byte >= '<' and byte <= '?' {
					{ parser: { ..self, state: Parser.State.CsiParam, csi_private: byte }, actions: Parser.StepActions.None }
				} else if byte >= 0x20 and byte <= 0x2f {
					{ parser: { ..self, state: Parser.State.CsiIntermediate, csi_inter: byte }, actions: Parser.StepActions.None }
				} else if byte >= 0x40 and byte <= 0x7e {
					action = Parser.Action.CsiDispatch({
						private_prefix: self.csi_private,
						intermediate: self.csi_inter,
						params: [],
						subparams: [],
						final_byte: byte,
					})
					{ parser: Parser.init, actions: Parser.StepActions.One(action) }
				} else {
					{ parser: { ..self, state: Parser.State.CsiIgnore }, actions: Parser.StepActions.None }
				}
			CsiParam =>
				if byte < 0x20 {
					{ parser: self, actions: Parser.StepActions.One(Parser.Action.Execute(byte)) }
				} else if byte >= '0' and byte <= '9' {
					digit = (byte - '0').to_u32()
					if self.in_subparam {
						next_sub = if (self.cur_subparam < 100000) self.cur_subparam * 10 + digit else 999999
						{ parser: { ..self, cur_subparam: next_sub }, actions: Parser.StepActions.None }
					} else {
						next_val = if (self.cur_param < 100000) self.cur_param * 10 + digit else 999999
						{ parser: { ..self, cur_param: next_val, has_param: True }, actions: Parser.StepActions.None }
					}
				} else if byte == ':' {
					if self.in_subparam {
						if self.params.len() < max_params {
							subs = self.cur_subparams
							cur_sub = self.cur_subparam
							parked = { ..self, cur_subparams: [] }
							next_subs = push_subparam(subs, cur_sub)
							{ parser: { ..parked, cur_subparams: next_subs, cur_subparam: 0 }, actions: Parser.StepActions.None }
						} else {
							{ parser: { ..self, cur_subparam: 0 }, actions: Parser.StepActions.None }
						}
					} else {
						{
							parser: { ..self, has_param: True, in_subparam: True, cur_subparam: 0, cur_subparams: [] },
							actions: Parser.StepActions.None,
						}
					}
				} else if byte == ';' {
					{ parser: commit_current_param(self), actions: Parser.StepActions.None }
				} else if byte >= 0x20 and byte <= 0x2f {
					{ parser: { ..self, state: Parser.State.CsiIntermediate, csi_inter: byte }, actions: Parser.StepActions.None }
				} else if byte >= 0x40 and byte <= 0x7e {
					private_prefix = self.csi_private
					intermediate = self.csi_inter
					finalized = finalize_csi(self)
					action = Parser.Action.CsiDispatch({
						private_prefix,
						intermediate,
						params: finalized.params,
						subparams: finalized.subparams,
						final_byte: byte,
					})
					{ parser: Parser.init, actions: Parser.StepActions.One(action) }
				} else {
					{ parser: { ..self, state: Parser.State.CsiIgnore }, actions: Parser.StepActions.None }
				}
			CsiIntermediate =>
				if byte < 0x20 {
					{ parser: self, actions: Parser.StepActions.One(Parser.Action.Execute(byte)) }
				} else if byte >= 0x20 and byte <= 0x2f {
					{ parser: { ..self, csi_inter: byte }, actions: Parser.StepActions.None }
				} else if byte >= 0x40 and byte <= 0x7e {
					private_prefix = self.csi_private
					intermediate = self.csi_inter
					finalized = finalize_csi(self)
					action = Parser.Action.CsiDispatch({
						private_prefix,
						intermediate,
						params: finalized.params,
						subparams: finalized.subparams,
						final_byte: byte,
					})
					{ parser: Parser.init, actions: Parser.StepActions.One(action) }
				} else {
					{ parser: { ..self, state: Parser.State.CsiIgnore }, actions: Parser.StepActions.None }
				}
			CsiIgnore =>
				if byte < 0x20 {
					{ parser: self, actions: Parser.StepActions.One(Parser.Action.Execute(byte)) }
				} else if byte >= 0x40 and byte <= 0x7e {
					{ parser: Parser.init, actions: Parser.StepActions.None }
				} else {
					{ parser: self, actions: Parser.StepActions.None }
				}
			OscString =>
				if byte == 0x07 {
					{
						parser: Parser.init,
						actions: Parser.StepActions.One(
							Parser.Action.OscDispatch({ payload: self.osc_buf, terminator: Parser.OscTerminator.Bel }),
						),
					}
				} else if byte >= 0x20 or byte == 0x09 {
					buf = self.osc_buf
					parked = { ..self, osc_buf: [] }
					next_buf = if buf.len() < max_osc_len {
						buf.append(byte)
					} else {
						buf
					}
					{ parser: { ..parked, osc_buf: next_buf }, actions: Parser.StepActions.None }
				} else {
					{ parser: self, actions: Parser.StepActions.None }
				}
			OscEsc =>
				if byte == '\\' {
					{
						parser: Parser.init,
						actions: Parser.StepActions.One(
							Parser.Action.OscDispatch({ payload: self.osc_buf, terminator: Parser.OscTerminator.St }),
						),
					}
				} else {
					step_byte(enter_escape, byte)
				}
			DcsIgnore => { parser: self, actions: Parser.StepActions.None }
		}
	}

## UTF-8 sequences split across chunks reassemble and return to Ground.
expect {
	step1 = Parser.init.feed([0xc3])
	step2 = step1.parser.feed([0xa9])
	step1.actions == [] and step2.actions == [Parser.Action.Print(233)] and step2.parser.state() == Parser.State.Ground
}

## CSI SGR sequence parses semicolon-separated parameters with empty subparams.
expect {
	res = Parser.init.feed("\u(001b)[31;44m".to_utf8())
	expected = [Parser.Action.CsiDispatch({ private_prefix: 0, intermediate: 0, params: [31, 44], subparams: [], final_byte: 'm' })]
	res.parser.state() == Parser.State.Ground and res.actions == expected
}

## OSC sequence terminated by BEL dispatches its payload and terminator.
expect {
	res = Parser.init.feed("\u(001b)]2;termigan\u(0007)".to_utf8())
	res.parser.state() == Parser.State.Ground
		and res.actions == [Parser.Action.OscDispatch({ payload: "2;termigan".to_utf8(), terminator: Parser.OscTerminator.Bel })]
}

## OSC sequence terminated by ST (ESC \) dispatches its payload and terminator.
expect {
	res = Parser.init.feed("\u(001b)]0;hi\u(001b)\\".to_utf8())
	res.parser.state() == Parser.State.Ground
		and res.actions == [Parser.Action.OscDispatch({ payload: "0;hi".to_utf8(), terminator: Parser.OscTerminator.St })]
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
		[OscDispatch({ payload, .. })] => payload.len() == 4096
		_ => False
	}
}

## Valid UTF-8 boundary sequences decode to exact Unicode scalar values.
expect {
	bytes = [
		0xc2,
		0x80,
		0xdf,
		0xbf,
		0xe0,
		0xa0,
		0x80,
		0xed,
		0x9f,
		0xbf,
		0xee,
		0x80,
		0x80,
		0xf0,
		0x90,
		0x80,
		0x80,
		0xf4,
		0x8f,
		0xbf,
		0xbf,
	]
	res = Parser.init.feed(bytes)
	expected = [
		Parser.Action.Print(0x0080),
		Parser.Action.Print(0x07ff),
		Parser.Action.Print(0x0800),
		Parser.Action.Print(0xd7ff),
		Parser.Action.Print(0xe000),
		Parser.Action.Print(0x10000),
		Parser.Action.Print(0x10ffff),
	]
	res.parser.state() == Parser.State.Ground and res.actions == expected
}

## Overlong 2-, 3-, and 4-byte UTF-8 sequences emit U+FFFD per WHATWG bounds.
expect {
	r2a = Parser.init.feed([0xc0, 0xaf])
	r2b = Parser.init.feed([0xc1, 0xbf])
	r3a = Parser.init.feed([0xe0, 0x80, 0xaf])
	r3b = Parser.init.feed([0xe0, 0x9f, 0xbf])
	r4a = Parser.init.feed([0xf0, 0x80, 0x80, 0xaf])
	r4b = Parser.init.feed([0xf0, 0x8f, 0xbf, 0xbf])
	f = Parser.Action.Print(0xfffd)
	r2a.actions == [f, f]
		and r2b.actions == [f, f]
		and r3a.actions == [f, f, f]
		and r3b.actions == [f, f, f]
		and r4a.actions == [f, f, f, f]
		and r4b.actions == [f, f, f, f]
}

## UTF-16 surrogates and codepoints above U+10FFFF are rejected immediately with replay.
expect {
	s_low = Parser.init.feed([0xed, 0xa0, 0x80])
	s_high = Parser.init.feed([0xed, 0xbf, 0xbf])
	above = Parser.init.feed([0xf4, 0x90, 0x80, 0x80])
	above_ascii = Parser.init.feed([0xf4, 0x90, 'A'])
	replay_lead = Parser.init.feed([0xe0, 0xc3, 0xa9])
	f = Parser.Action.Print(0xfffd)
	s_low.actions == [f, f, f]
		and s_high.actions == [f, f, f]
		and above.actions == [f, f, f, f]
		and above_ascii.actions == [f, f, Parser.Action.Print('A')]
		and replay_lead.actions == [f, Parser.Action.Print(0x00e9)]
}

## ESC interrupting Utf8Seq emits U+FFFD and parses the following escape sequence.
expect {
	r1 = Parser.init.feed([0xc3, 0x1b, 'M'])
	r2a = Parser.init.feed([0xe2, 0x82])
	r2b = r2a.parser.feed([0x1b, '[', '3', '1', 'm'])
	f = Parser.Action.Print(0xfffd)
	r1_ok = r1.actions == [f, Parser.Action.EscDispatch({ intermediate: 0, final_byte: 'M' })]
	r2_ok = match r2b.actions {
		[Print(0xfffd), CsiDispatch({ params: [31], final_byte: 'm', .. })] => True
		_ => False
	}
	r1_ok and r2_ok and r2b.parser.state() == Parser.State.Ground
}

## Colon-separated CSI sequences emit exact subparams for empty, leading, and trailing colons.
expect {
	rgb = Parser.init.feed("\u(001b)[38:2::255:0:128m".to_utf8())
	lead = Parser.init.feed("\u(001b)[:2m".to_utf8())
	trail = Parser.init.feed("\u(001b)[4:m".to_utf8())
	mixed = Parser.init.feed("\u(001b)[1;4:3;38:2::255:100:0;48;5;200m".to_utf8())
	rgb_ok = rgb.actions == [
		Parser.Action.CsiDispatch({
			private_prefix: 0,
			intermediate: 0,
			params: [38],
			subparams: [{ param_index: 0, values: [2, 0, 255, 0, 128] }],
			final_byte: 'm',
		}),
	]
	lead_ok = lead.actions == [
		Parser.Action.CsiDispatch({
			private_prefix: 0,
			intermediate: 0,
			params: [0],
			subparams: [{ param_index: 0, values: [2] }],
			final_byte: 'm',
		}),
	]
	trail_ok = trail.actions == [
		Parser.Action.CsiDispatch({
			private_prefix: 0,
			intermediate: 0,
			params: [4],
			subparams: [{ param_index: 0, values: [0] }],
			final_byte: 'm',
		}),
	]
	mixed_ok = mixed.actions == [
		Parser.Action.CsiDispatch({
			private_prefix: 0,
			intermediate: 0,
			params: [1, 4, 38, 48, 5, 200],
			subparams: [
				{ param_index: 1, values: [3] },
				{ param_index: 2, values: [2, 0, 255, 100, 0] },
			],
			final_byte: 'm',
		}),
	]
	rgb_ok and lead_ok and trail_ok and mixed_ok
}

## CSI subparameters cap at 8 values per parameter and discard entries past 16 parameters.
expect {
	many_subs = Parser.init.feed("\u(001b)[1:2:3:4:5:6:7:8:9:10:11m".to_utf8())
	many_params = Parser.init.feed("\u(001b)[1;2;3;4;5;6;7;8;9;10;11;12;13;14;15;16;38:2::1:2:3m".to_utf8())
	subs_ok = many_subs.actions == [
		Parser.Action.CsiDispatch({
			private_prefix: 0,
			intermediate: 0,
			params: [1],
			subparams: [{ param_index: 0, values: [2, 3, 4, 5, 6, 7, 8, 9] }],
			final_byte: 'm',
		}),
	]
	params_ok = match many_params.actions {
		[CsiDispatch({ params, subparams, .. })] => params.len() == 16 and subparams == []
		_ => False
	}
	subs_ok and params_ok
}

## Colon CSI sequences preserve subparams across intermediate bytes and chunk boundaries, and reset on ESC.
expect {
	inter = Parser.init.feed("\u(001b)[4:3 q".to_utf8())
	var $p = Parser.init
	var $acts = []
	for byte in "\u(001b)[38:5:196m".to_utf8() {
		stepped = $p.feed([byte])
		$p = stepped.parser
		for a in stepped.actions {
			$acts = $acts.append(a)
		}
	}
	esc_abort = Parser.init.feed("\u(001b)[38:2::1\u(001b)[1m".to_utf8())
	inter_ok = inter.actions == [
		Parser.Action.CsiDispatch({
			private_prefix: 0,
			intermediate: ' ',
			params: [4],
			subparams: [{ param_index: 0, values: [3] }],
			final_byte: 'q',
		}),
	]
	chunk_ok = $acts == [
		Parser.Action.CsiDispatch({
			private_prefix: 0,
			intermediate: 0,
			params: [38],
			subparams: [{ param_index: 0, values: [5, 196] }],
			final_byte: 'm',
		}),
	]
	abort_ok = esc_abort.actions == [
		Parser.Action.CsiDispatch({
			private_prefix: 0,
			intermediate: 0,
			params: [1],
			subparams: [],
			final_byte: 'm',
		}),
	]
	inter_ok and chunk_ok and abort_ok
}

## Parser.step returns scalar None, One, and Two variants without list allocation.
expect {
	lead = Parser.step(Parser.init, 0xc3)
	ascii = Parser.step(Parser.init, 'A')
	replay_ascii = Parser.step(lead.parser, 'B')
	replay_lead = Parser.step(lead.parser, 0xc3)
	replay_ctrl = Parser.step(lead.parser, 0x0d)
	replay_esc = Parser.step(lead.parser, 0x1b)
	replay_bad = Parser.step(lead.parser, 0xff)
	e0_lead = Parser.step(Parser.init, 0xe0)
	replay_overlong = Parser.step(e0_lead.parser, 0x80)
	f = Parser.Action.Print(0xfffd)
	lead.actions == Parser.StepActions.None
		and ascii.actions == Parser.StepActions.One(Parser.Action.Print('A'))
		and replay_ascii.actions == Parser.StepActions.ReplaceThen(Parser.Action.Print('B'))
		and replay_lead.actions == Parser.StepActions.One(f)
		and replay_ctrl.actions == Parser.StepActions.ReplaceThen(Parser.Action.Execute(0x0d))
		and replay_esc.actions == Parser.StepActions.One(f)
		and replay_esc.parser.state() == Parser.State.Escape
		and replay_bad.actions == Parser.StepActions.ReplaceThen(f)
		and replay_overlong.actions == Parser.StepActions.ReplaceThen(f)
}

## Folding Parser.step matches Parser.feed across mixed VT and UTF-8 sequences.
expect {
	input = List.join([
		"hi".to_utf8(),
		[0xc3, 0xa9, 0xc3, 'X', 0xe0, 0xc3, 0xa9],
		"\u(001b)[1;38:2::10:20:30m\u(001b)]2;ok\u(001b)\\".to_utf8(),
		"\u(001b)]2;drop\u(001b)M".to_utf8(),
	])
	fed = Parser.init.feed(input)
	var $p = Parser.init
	var $out = []
	for byte in input {
		{ parser: next_p, actions } = Parser.step($p, byte)
		$p = next_p
		$out = match actions {
			None => $out
			One(a) => $out.append(a)
			ReplaceThen(b) => $out.append(Parser.Action.Print(0xfffd)).append(b)
		}
	}
	$p.state() == fed.parser.state() and $out == fed.actions
}
