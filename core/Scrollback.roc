import Cell
import Color
import Row

Scrollback :: {
	buf : List(Row),
	head : U64,
	len : U64,
	cap : U64,
	evicted : U64,
}.{
	init : U64 -> Scrollback
	init = |capacity| Scrollback.{
		buf: [],
		head: 0,
		len: 0,
		cap: capacity,
		evicted: 0,
	}

	len : Scrollback -> U64
	len = |self| self.len

	cap : Scrollback -> U64
	cap = |self| self.cap

	evicted : Scrollback -> U64
	evicted = |self| self.evicted

	evicted_u32 : Scrollback -> U32
	evicted_u32 = |self| self.evicted.to_u32_wrap()

	get : Scrollback, U64 -> Try(Row, [OutOfBounds])
	get = |self, index|
		if index >= self.len {
			Err(OutOfBounds)
		} else {
			rem = self.cap - self.head
			phys_idx = if (index < rem) self.head + index else index - rem
			self.buf.get(phys_idx)
		}

	push : Scrollback, Row -> Scrollback
	push = |self, row|
		if self.cap == 0 {
			self
		} else if self.len < self.cap {
			buf = self.buf
			parked = { ..self, buf: [] }
			next_buf = buf.append(row)
			{ ..parked, buf: next_buf, len: parked.len + 1 }
		} else {
			write_idx = self.head
			buf = self.buf
			parked = { ..self, buf: [] }
			next_buf = buf.set(write_idx, row) ?? crash "Scrollback.push: write index out of bounds"
			next_head = if (write_idx + 1 == parked.cap) 0 else write_idx + 1
			{ ..parked, buf: next_buf, head: next_head, evicted: parked.evicted + 1 }
		}

	clear : Scrollback -> Scrollback
	clear = |self| Scrollback.{
		buf: [],
		head: 0,
		len: 0,
		cap: self.cap,
		evicted: self.evicted + self.len,
	}

	to_list : Scrollback -> List(Row)
	to_list = |self|
		if self.head == 0 {
			self.buf
		} else {
			var $out = List.with_capacity(self.len)
			for i in self.head..<self.len {
				row = self.buf.get(i) ?? crash "Scrollback.to_list: tail index out of bounds"
				$out = $out.append(row)
			}
			for i in 0..<self.head {
				row = self.buf.get(i) ?? crash "Scrollback.to_list: head index out of bounds"
				$out = $out.append(row)
			}
			$out
		}

	from_list : { rows : List(Row), cap : U64, prev_evicted : U64 } -> Scrollback
	from_list = |{ rows, cap: capacity, prev_evicted }|
		if capacity == 0 {
			Scrollback.{
				buf: [],
				head: 0,
				len: 0,
				cap: 0,
				evicted: prev_evicted + rows.len(),
			}
		} else if rows.len() > capacity {
			dropped = rows.len() - capacity
			var $kept = List.with_capacity(capacity)
			for i in dropped..<rows.len() {
				row = rows.get(i) ?? crash "Scrollback.from_list: row index out of bounds"
				$kept = $kept.append(row)
			}
			Scrollback.{
				buf: $kept,
				head: 0,
				len: capacity,
				cap: capacity,
				evicted: prev_evicted + dropped,
			}
		} else {
			Scrollback.{
				buf: rows,
				head: 0,
				len: rows.len(),
				cap: capacity,
				evicted: prev_evicted,
			}
		}
}

make_tag_row : U32 -> Row
make_tag_row = |cp| Row.{
	cells: [Cell.{ cp, fg: Color.Default, bg: Color.Default, attrs: 0, width: 1 }],
	wrapped: False,
	wrap_pad: Row.WrapPad.NoPad,
	dirty: False,
}

row_tag : Row -> U32
row_tag = |row|
	match row.cells.get(0) {
		Ok(cell) => cell.cp
		Err(OutOfBounds) => 0
	}

## Zero-capacity scrollback ignores push without incrementing evicted count.
expect {
	sb = Scrollback.init(0).push(make_tag_row('A')).push(make_tag_row('B'))
	sb.len() == 0
		and sb.cap() == 0
		and sb.evicted() == 0
		and sb.evicted_u32() == 0
		and sb.get(0) == Err(OutOfBounds)
		and sb.to_list() == []
}

## Ring buffer grows lazily up to cap, then wraps in chronological order while tracking evicted rows.
expect {
	var $sb = Scrollback.init(3)
	for code in ['A'.U32, 'B', 'C', 'D', 'E', 'F', 'G'] {
		$sb = $sb.push(make_tag_row(code))
	}
	r0 = $sb.get(0)?
	r1 = $sb.get(1)?
	r2 = $sb.get(2)?
	tags = $sb.to_list().map(row_tag)
	$sb.len() == 3
		and $sb.cap() == 3
		and $sb.evicted() == 4
		and $sb.evicted_u32() == 4
		and row_tag(r0) == 'E'
		and row_tag(r1) == 'F'
		and row_tag(r2) == 'G'
		and $sb.get(3) == Err(OutOfBounds)
		and tags == ['E', 'F', 'G']
}

## Capacity-one ring buffer retains only the latest row and increments evicted on each overwrite.
expect {
	sb = Scrollback.init(1)
		.push(make_tag_row('X'))
		.push(make_tag_row('Y'))
		.push(make_tag_row('Z'))
	r0 = sb.get(0)?
	sb.len() == 1 and sb.evicted() == 2 and row_tag(r0) == 'Z' and sb.to_list().map(row_tag) == ['Z']
}

## Clear empties stored rows, preserves capacity, adds prior len to evicted, and is idempotent when empty.
expect {
	sb0 = Scrollback.init(3)
		.push(make_tag_row('A'))
		.push(make_tag_row('B'))
		.push(make_tag_row('C'))
		.push(make_tag_row('D'))
	sb1 = sb0.clear()
	sb2 = sb1.clear()
	sb3 = sb2.push(make_tag_row('M')).push(make_tag_row('N'))
	sb0.evicted() == 1
		and sb1.len() == 0
		and sb1.cap() == 3
		and sb1.evicted() == 4
		and sb2.evicted() == 4
		and sb3.len() == 2
		and sb3.evicted() == 4
		and sb3.to_list().map(row_tag) == ['M', 'N']
}

## from_list retains trailing cap rows, adds dropped count to prev_evicted, and evicted_u32 wraps cleanly.
expect {
	rows = ['1'.U32, '2', '3', '4', '5'].map(make_tag_row)
	trimmed = Scrollback.from_list({ rows, cap: 2, prev_evicted: 10 })
	wrapped = Scrollback.from_list({ rows: [make_tag_row('a'), make_tag_row('b')], cap: 1, prev_evicted: 0xffff_ffff })
	zero = Scrollback.from_list({ rows, cap: 0, prev_evicted: 7 })
	trimmed.len() == 2
		and trimmed.evicted() == 13
		and trimmed.to_list().map(row_tag) == ['4', '5']
		and wrapped.evicted() == 0x1_0000_0000
		and wrapped.evicted_u32() == 0
		and zero.len() == 0
		and zero.evicted() == 12
}
