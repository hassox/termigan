max_marks : U64
max_marks = 1024

push_u32 : List(U8), U32 -> List(U8)
push_u32 = |buf, val| {
	b0 = (val % 256).to_u8_wrap()
	b1 = ((val // 256) % 256).to_u8_wrap()
	b2 = ((val // 65536) % 256).to_u8_wrap()
	b3 = (val // 16777216).to_u8_wrap()
	buf.append(b0).append(b1).append(b2).append(b3)
}

parse_strict_i32 : List(U8) -> PromptMarks.ExitCode
parse_strict_i32 = |bytes| {
	len = bytes.len()
	if len == 0 {
		PromptMarks.ExitCode.None
	} else {
		first = bytes.get(0) ?? crash "PromptMarks.parse_strict_i32: index out of bounds"
		negative = first == '-'
		start = if (negative) 1.U64 else 0.U64
		if start >= len {
			PromptMarks.ExitCode.None
		} else {
			limit = if (negative) 2147483648.U64 else 2147483647.U64
			var $acc = 0.U64
			for i in start..<len {
				b = bytes.get(i) ?? crash "PromptMarks.parse_strict_i32: digit index out of bounds"
				if b < '0' or b > '9' {
					return PromptMarks.ExitCode.None
				}
				digit = (b - '0').to_u64()
				if $acc > (limit - digit) // 10 {
					return PromptMarks.ExitCode.None
				}
				$acc = $acc * 10 + digit
			}
			val = if negative {
				if $acc == 2147483648 {
					-2147483648.I32
				} else {
					0.I32 - $acc.to_i32_wrap()
				}
			} else {
				$acc.to_i32_wrap()
			}
			PromptMarks.ExitCode.Code(val)
		}
	}
}

append_bounded : List(PromptMarks.Mark), PromptMarks.Mark -> List(PromptMarks.Mark)
append_bounded = |marks, mark| {
	base = if marks.len() >= max_marks {
		marks.drop_first(marks.len() - max_marks + 1)
	} else {
		marks
	}
	base.append(mark)
}

prune_marks_list : List(PromptMarks.Mark), U64 -> List(PromptMarks.Mark)
prune_marks_list = |marks, min_row|
	if marks.is_empty() {
		marks
	} else {
		var $any_evicted = False
		for mark in marks {
			if mark.row < min_row {
				$any_evicted = True
			}
		}
		if !$any_evicted {
			marks
		} else {
			marks.keep_if(|mark| mark.row >= min_row)
		}
	}

PromptMarks :: {
	marks : List(PromptMarks.Mark),
}.{
	Kind := [
		PromptStart,
		CommandStart,
		CommandExecuted,
		CommandFinished,
	].{
		is_eq : _

		to_byte : Kind -> U8
		to_byte = |self|
			match self {
				PromptStart => 'A'
				CommandStart => 'B'
				CommandExecuted => 'C'
				CommandFinished => 'D'
			}
	}

	ExitCode := [
		None,
		Code(I32),
	].{
		is_eq : _
	}

	Mark := {
		kind : PromptMarks.Kind,
		exit : PromptMarks.ExitCode,
		row : U64,
		col : U32,
	}.{
		is_eq : _
	}

	init : PromptMarks
	init = PromptMarks.{ marks: [] }

	len : PromptMarks -> U64
	len = |self| self.marks.len()

	is_empty : PromptMarks -> Bool
	is_empty = |self| self.marks.is_empty()

	parse_osc133 : List(U8) -> Try({ kind : PromptMarks.Kind, exit : PromptMarks.ExitCode }, [Ignored])
	parse_osc133 = |after| {
		{ kind_bytes, rest_opt } = match after.split_first(';') {
			Err(NotFound) => { kind_bytes: after, rest_opt: [] }
			Ok({ before, after: rest }) => { kind_bytes: before, rest_opt: rest }
		}
		kind = if kind_bytes == ['A'] {
			PromptMarks.Kind.PromptStart
		} else if kind_bytes == ['B'] {
			PromptMarks.Kind.CommandStart
		} else if kind_bytes == ['C'] {
			PromptMarks.Kind.CommandExecuted
		} else if kind_bytes == ['D'] {
			PromptMarks.Kind.CommandFinished
		} else {
			return Err(Ignored)
		}
		exit = match kind {
			CommandFinished =>
				if rest_opt.is_empty() {
					PromptMarks.ExitCode.None
				} else {
					token = match rest_opt.split_first(';') {
						Err(NotFound) => rest_opt
						Ok({ before, .. }) => before
					}
					parse_strict_i32(token)
				}
			PromptStart | CommandStart | CommandExecuted => PromptMarks.ExitCode.None
		}
		Ok({ kind, exit })
	}

	push : PromptMarks, PromptMarks.Mark -> PromptMarks
	push = |self, mark| {
		marks = self.marks
		parked = { ..self, marks: [] }
		{ ..parked, marks: append_bounded(marks, mark) }
	}

	prune : PromptMarks, U64 -> PromptMarks
	prune = |self, min_row|
		if self.marks.is_empty() {
			self
		} else {
			marks = self.marks
			parked = { ..self, marks: [] }
			{ ..parked, marks: prune_marks_list(marks, min_row) }
		}

	push_pending : List(PromptMarks.Mark), PromptMarks.Mark -> List(PromptMarks.Mark)
	push_pending = |pending, mark| append_bounded(pending, mark)

	prune_pending : List(PromptMarks.Mark), U64 -> List(PromptMarks.Mark)
	prune_pending = |pending, min_row| prune_marks_list(pending, min_row)

	encode_bytes : PromptMarks -> List(U8)
	encode_bytes = |self| PromptMarks.encode_list(self.marks)

	encode_list : List(PromptMarks.Mark) -> List(U8)
	encode_list = |marks| {
		var $buf = List.with_capacity(4 + marks.len() * 20)
		$buf = push_u32($buf, marks.len().to_u32_wrap())
		for mark in marks {
			$buf = $buf.append(mark.kind.to_byte())
			{ has_exit, code_bits } = match mark.exit {
				None => { has_exit: 0.U8, code_bits: 0.U32 }
				Code(code) => { has_exit: 1.U8, code_bits: code.to_u32_wrap() }
			}
			$buf = $buf.append(has_exit).append(0).append(0)
			$buf = push_u32($buf, code_bits)
			$buf = push_u32($buf, mark.row.to_u32_wrap())
			$buf = push_u32($buf, (mark.row // 4294967296).to_u32_wrap())
			$buf = push_u32($buf, mark.col)
		}
		$buf
	}
}

expect {
	a = PromptMarks.parse_osc133("A;cl=line".to_utf8())
	b = PromptMarks.parse_osc133("B".to_utf8())
	c = PromptMarks.parse_osc133("C".to_utf8())
	d_none = PromptMarks.parse_osc133("D".to_utf8())
	d_zero = PromptMarks.parse_osc133("D;0".to_utf8())
	d_127 = PromptMarks.parse_osc133("D;127;aid=9".to_utf8())
	d_neg = PromptMarks.parse_osc133("D;-1".to_utf8())
	d_min = PromptMarks.parse_osc133("D;-2147483648".to_utf8())
	d_max = PromptMarks.parse_osc133("D;2147483647".to_utf8())
	d_ovf = PromptMarks.parse_osc133("D;2147483648".to_utf8())
	d_kv = PromptMarks.parse_osc133("D;aid=9".to_utf8())
	d_empty = PromptMarks.parse_osc133("D;".to_utf8())
	bad = PromptMarks.parse_osc133("E".to_utf8())
	a == Ok({ kind: PromptMarks.Kind.PromptStart, exit: PromptMarks.ExitCode.None })
		and b == Ok({ kind: PromptMarks.Kind.CommandStart, exit: PromptMarks.ExitCode.None })
		and c == Ok({ kind: PromptMarks.Kind.CommandExecuted, exit: PromptMarks.ExitCode.None })
		and d_none == Ok({ kind: PromptMarks.Kind.CommandFinished, exit: PromptMarks.ExitCode.None })
		and d_zero == Ok({ kind: PromptMarks.Kind.CommandFinished, exit: PromptMarks.ExitCode.Code(0) })
		and d_127 == Ok({ kind: PromptMarks.Kind.CommandFinished, exit: PromptMarks.ExitCode.Code(127) })
		and d_neg == Ok({ kind: PromptMarks.Kind.CommandFinished, exit: PromptMarks.ExitCode.Code(-1) })
		and d_min == Ok({ kind: PromptMarks.Kind.CommandFinished, exit: PromptMarks.ExitCode.Code(-2147483648) })
		and d_max == Ok({ kind: PromptMarks.Kind.CommandFinished, exit: PromptMarks.ExitCode.Code(2147483647) })
		and d_ovf == Ok({ kind: PromptMarks.Kind.CommandFinished, exit: PromptMarks.ExitCode.None })
		and d_kv == Ok({ kind: PromptMarks.Kind.CommandFinished, exit: PromptMarks.ExitCode.None })
		and d_empty == Ok({ kind: PromptMarks.Kind.CommandFinished, exit: PromptMarks.ExitCode.None })
		and bad == Err(Ignored)
}

expect {
	var $pm = PromptMarks.init
	for i in 0.U64..<1030 {
		$pm = $pm.push(
			PromptMarks.Mark.{
				kind: PromptMarks.Kind.PromptStart,
				exit: PromptMarks.ExitCode.None,
				row: i,
				col: 0,
			},
		)
	}
	pruned = $pm.prune(500)
	encoded = PromptMarks.encode_list([
		PromptMarks.Mark.{
			kind: PromptMarks.Kind.CommandFinished,
			exit: PromptMarks.ExitCode.Code(-1),
			row: 0x0000_0002_0000_0005,
			col: 7,
		},
	])
	$pm.len() == 1024
		and pruned.len() == 530
		and encoded.len() == 24
		and encoded.get(0) == Ok(1)
		and encoded.get(4) == Ok('D')
		and encoded.get(5) == Ok(1)
		and encoded.get(6) == Ok(0)
		and encoded.get(7) == Ok(0)
		and encoded.get(8) == Ok(0xff)
		and encoded.get(11) == Ok(0xff)
		and encoded.get(12) == Ok(5)
		and encoded.get(16) == Ok(2)
		and encoded.get(20) == Ok(7)
}
