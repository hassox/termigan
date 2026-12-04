import Modes

hyperlink_attr_bit : U16
hyperlink_attr_bit = 4096

max_links : U64
max_links = 256

max_uri_bytes : U64
max_uri_bytes = 2048

max_id_bytes : U64
max_id_bytes = 256

max_normal_spans : U64
max_normal_spans = 4096

max_alt_spans : U64
max_alt_spans = 2048

max_osc52_decoded_bytes : U64
max_osc52_decoded_bytes = 4096

max_osc52_b64_bytes : U64
max_osc52_b64_bytes = 5464

max_osc52_selection_bytes : U64
max_osc52_selection_bytes = 64

max_osc52_queue : U64
max_osc52_queue = 16

LinkEntry := {
	id : U16,
	param_id : Str,
	uri : Str,
}.{
	is_eq : _
}

Span := {
	abs_row : U64,
	start_col : U32,
	end_col : U32,
	link_id : U16,
}.{
	is_eq : _
}

push_u16 : List(U8), U16 -> List(U8)
push_u16 = |buf, val| {
	b0 = (val % 256).to_u8_wrap()
	b1 = (val // 256).to_u8_wrap()
	buf.append(b0).append(b1)
}

push_u32 : List(U8), U32 -> List(U8)
push_u32 = |buf, val| {
	b0 = (val % 256).to_u8_wrap()
	b1 = ((val // 256) % 256).to_u8_wrap()
	b2 = ((val // 65536) % 256).to_u8_wrap()
	b3 = (val // 16777216).to_u8_wrap()
	buf.append(b0).append(b1).append(b2).append(b3)
}

append_bytes : List(U8), List(U8) -> List(U8)
append_bytes = |dst, src| {
	var $out = dst
	for b in src {
		$out = $out.append(b)
	}
	$out
}

has_control_byte : List(U8) -> Bool
has_control_byte = |bytes| {
	len = bytes.len()
	var $i = 0.U64
	while $i < len {
		b = bytes.get($i) ?? crash "Hyperlinks.has_control_byte: index out of bounds"
		if b < 0x20 or b == 0x7f {
			return True
		}
		if b == 0xc2 and $i + 1 < len {
			b2 = bytes.get($i + 1) ?? crash "Hyperlinks.has_control_byte: C1 index out of bounds"
			if b2 >= 0x80 and b2 <= 0x9f {
				return True
			}
		}
		$i = $i + 1
	}
	False
}

truncate_utf8 : List(U8), U64 -> List(U8)
truncate_utf8 = |bytes, limit|
	if bytes.len() <= limit {
		bytes
	} else {
		var $end = limit
		var $done = False
		while $end > 0 and !$done {
			b = bytes.get($end) ?? crash "Hyperlinks.truncate_utf8: index out of bounds"
			if U8.bitwise_and(b, 0xc0) == 0x80 {
				$end = $end - 1
			} else {
				$done = True
			}
		}
		bytes.take_first($end)
	}

slice_bytes : List(U8), U64, U64 -> List(U8)
slice_bytes = |bytes, start, end|
	if end <= start {
		[]
	} else {
		var $out = List.with_capacity(end - start)
		for i in start..<end {
			b = bytes.get(i) ?? crash "Hyperlinks.slice_bytes: index out of bounds"
			$out = $out.append(b)
		}
		$out
	}

extract_param_id : List(U8) -> Str
extract_param_id = |params_bytes| {
	len = params_bytes.len()
	var $param_id = ""
	var $seg_start = 0.U64
	var $i = 0.U64
	while $i <= len {
		is_sep = if $i == len {
			True
		} else {
			(params_bytes.get($i) ?? crash "Hyperlinks.extract_param_id: index out of bounds") == ':'
		}
		if is_sep {
			if $i >= $seg_start + 3 {
				b0 = params_bytes.get($seg_start) ?? 0
				b1 = params_bytes.get($seg_start + 1) ?? 0
				b2 = params_bytes.get($seg_start + 2) ?? 0
				if b0 == 'i' and b1 == 'd' and b2 == '=' {
					val_bytes = slice_bytes(params_bytes, $seg_start + 3, $i)
					if !has_control_byte(val_bytes) {
						match Str.from_utf8(val_bytes) {
							Ok(_) => {
								capped = truncate_utf8(val_bytes, max_id_bytes)
								match Str.from_utf8(capped) {
									Ok(valid_id) => {
										$param_id = valid_id
									}
									Err(_) => {}
								}
							}
							Err(_) => {}
						}
					}
				}
			}
			$seg_start = $i + 1
		}
		$i = $i + 1
	}
	$param_id
}

bump_link_id : U16 -> U16
bump_link_id = |id| if (id == 65535) 1 else id + 1

has_entry_id : List(LinkEntry), U16 -> Bool
has_entry_id = |entries, target| {
	for entry in entries {
		if entry.id == target {
			return True
		}
	}
	False
}

alloc_link_id : List(LinkEntry), U16 -> U16
alloc_link_id = |entries, start| {
	var $cand = if (start == 0) 1.U16 else start
	while has_entry_id(entries, $cand) {
		$cand = bump_link_id($cand)
	}
	$cand
}

spans_reference_id : List(Span), U16 -> Bool
spans_reference_id = |spans, target| {
	for span in spans {
		if span.link_id == target {
			return True
		}
	}
	False
}

drop_spans_for_link : List(Span), U16 -> List(Span)
drop_spans_for_link = |spans, target|
	if !spans_reference_id(spans, target) {
		spans
	} else {
		spans.drop_if(|s| s.link_id == target)
	}

gc_entries : List(LinkEntry), { normal_spans : List(Span), alt_spans : List(Span), active_link_id : U16 } -> List(LinkEntry)
gc_entries = |entries, { normal_spans, alt_spans, active_link_id }|
	if entries.is_empty() {
		entries
	} else {
		var $any_dead = False
		for entry in entries {
			is_live = entry.id == active_link_id
				or spans_reference_id(normal_spans, entry.id)
				or spans_reference_id(alt_spans, entry.id)
			if !is_live {
				$any_dead = True
			}
		}
		if !$any_dead {
			entries
		} else {
			entries.keep_if(
				|entry|
					entry.id == active_link_id
						or spans_reference_id(normal_spans, entry.id)
						or spans_reference_id(alt_spans, entry.id),
			)
		}
	}

append_merged_span : List(Span), Span -> List(Span)
append_merged_span = |spans, span|
	if spans.is_empty() {
		[span]
	} else {
		last_idx = spans.len() - 1
		last = spans.get(last_idx) ?? crash "Hyperlinks.append_merged_span: index out of bounds"
		if last.abs_row == span.abs_row and last.link_id == span.link_id and last.end_col == span.start_col {
			spans.set(last_idx, { ..last, end_col: span.end_col }) ?? crash "Hyperlinks.append_merged_span: set out of bounds"
		} else {
			spans.append(span)
		}
	}

cap_spans : List(Span), U64 -> List(Span)
cap_spans = |spans, max_cap|
	if spans.len() > max_cap {
		spans.drop_first(spans.len() - max_cap)
	} else {
		spans
	}

insert_span : List(Span), { abs_row : U64, start_col : U32, end_col : U32, link_id : U16, max_cap : U64 } -> List(Span)
insert_span = |spans, { abs_row, start_col, end_col, link_id, max_cap }|
	if start_col >= end_col or link_id == 0 {
		spans
	} else if spans.is_empty() {
		[Span.{ abs_row, start_col, end_col, link_id }]
	} else {
		last_idx = spans.len() - 1
		last = spans.get(last_idx) ?? crash "Hyperlinks.insert_span: last index out of bounds"
		if abs_row == last.abs_row and start_col == last.end_col and link_id == last.link_id {
			spans.set(last_idx, { ..last, end_col }) ?? crash "Hyperlinks.insert_span: set out of bounds"
		} else if abs_row > last.abs_row or (abs_row == last.abs_row and start_col >= last.end_col) {
			base = if spans.len() >= max_cap {
				spans.drop_first(spans.len() - max_cap + 1)
			} else {
				spans
			}
			base.append(Span.{ abs_row, start_col, end_col, link_id })
		} else {
			var $out = List.with_capacity(spans.len() + 2)
			var $pending_start = start_col
			var $pending_end = end_col
			var $inserted = False
			for s in spans {
				if s.abs_row < abs_row {
					$out = $out.append(s)
				} else if s.abs_row > abs_row {
					if !$inserted {
						$out = $out.append(Span.{ abs_row, start_col: $pending_start, end_col: $pending_end, link_id })
						$inserted = True
					}
					$out = $out.append(s)
				} else if s.end_col < $pending_start {
					$out = $out.append(s)
				} else if s.end_col == $pending_start {
					if s.link_id == link_id {
						$pending_start = s.start_col
					} else {
						$out = $out.append(s)
					}
				} else if s.start_col > $pending_end {
					if !$inserted {
						$out = $out.append(Span.{ abs_row, start_col: $pending_start, end_col: $pending_end, link_id })
						$inserted = True
					}
					$out = $out.append(s)
				} else if s.start_col == $pending_end {
					if s.link_id == link_id {
						$pending_end = s.end_col
					} else {
						if !$inserted {
							$out = $out.append(Span.{ abs_row, start_col: $pending_start, end_col: $pending_end, link_id })
							$inserted = True
						}
						$out = $out.append(s)
					}
				} else {
					if s.start_col < $pending_start {
						if s.link_id == link_id {
							$pending_start = s.start_col
						} else {
							$out = $out.append({ ..s, end_col: $pending_start })
						}
					}
					if s.end_col > $pending_end {
						if s.link_id == link_id {
							$pending_end = s.end_col
						} else {
							if !$inserted {
								$out = $out.append(Span.{ abs_row, start_col: $pending_start, end_col: $pending_end, link_id })
								$inserted = True
							}
							$out = $out.append({ ..s, start_col: $pending_end })
						}
					}
				}
			}
			if !$inserted {
				$out = $out.append(Span.{ abs_row, start_col: $pending_start, end_col: $pending_end, link_id })
			}
			cap_spans($out, max_cap)
		}
	}

clear_span_range : List(Span), { abs_row : U64, start_col : U32, end_col : U32 } -> List(Span)
clear_span_range = |spans, { abs_row, start_col, end_col }|
	if spans.is_empty() or start_col >= end_col {
		spans
	} else {
		first = spans.get(0) ?? crash "Hyperlinks.clear_span_range: first index out of bounds"
		last = spans.get(spans.len() - 1) ?? crash "Hyperlinks.clear_span_range: last index out of bounds"
		if abs_row < first.abs_row or abs_row > last.abs_row or (abs_row == last.abs_row and start_col >= last.end_col) {
			spans
		} else {
			var $hit = False
			for s in spans {
				if s.abs_row == abs_row and s.start_col < end_col and s.end_col > start_col {
					$hit = True
				}
			}
			if !$hit {
				spans
			} else {
				var $out = List.with_capacity(spans.len() + 1)
				for s in spans {
					if s.abs_row == abs_row and s.start_col < end_col and s.end_col > start_col {
						if s.start_col < start_col {
							$out = $out.append({ ..s, end_col: start_col })
						}
						if s.end_col > end_col {
							$out = $out.append({ ..s, start_col: end_col })
						}
					} else {
						$out = $out.append(s)
					}
				}
				$out
			}
		}
	}

clear_span_rows_range : List(Span), { start_row : U64, end_row : U64 } -> List(Span)
clear_span_rows_range = |spans, { start_row, end_row }|
	if spans.is_empty() or start_row >= end_row {
		spans
	} else {
		first = spans.get(0) ?? crash "Hyperlinks.clear_span_rows_range: first index out of bounds"
		last = spans.get(spans.len() - 1) ?? crash "Hyperlinks.clear_span_rows_range: last index out of bounds"
		if end_row <= first.abs_row or start_row > last.abs_row {
			spans
		} else {
			spans.drop_if(|s| s.abs_row >= start_row and s.abs_row < end_row)
		}
	}

prune_spans_before : List(Span), U64 -> List(Span)
prune_spans_before = |spans, min_row|
	if spans.is_empty() {
		spans
	} else {
		first = spans.get(0) ?? crash "Hyperlinks.prune_spans_before: first index out of bounds"
		if first.abs_row >= min_row {
			spans
		} else {
			var $keep = 0.U64
			len = spans.len()
			var $done = False
			while $keep < len and !$done {
				s = spans.get($keep) ?? crash "Hyperlinks.prune_spans_before: index out of bounds"
				if s.abs_row < min_row {
					$keep = $keep + 1
				} else {
					$done = True
				}
			}
			spans.drop_first($keep)
		}
	}

clear_spans_from : List(Span), U64 -> List(Span)
clear_spans_from = |spans, min_row|
	if spans.is_empty() {
		spans
	} else {
		last = spans.get(spans.len() - 1) ?? crash "Hyperlinks.clear_spans_from: last index out of bounds"
		if last.abs_row < min_row {
			spans
		} else {
			spans.keep_if(|s| s.abs_row < min_row)
		}
	}

shift_row_spans_right : List(Span), { abs_row : U64, col : U32, count : U32, cols : U32, max_cap : U64 } -> List(Span)
shift_row_spans_right = |spans, { abs_row, col, count, cols, max_cap }|
	if spans.is_empty() or count == 0 or col >= cols {
		spans
	} else {
		var $hit = False
		for s in spans {
			if s.abs_row == abs_row and s.end_col > col {
				$hit = True
			}
		}
		if !$hit {
			spans
		} else {
			var $out = List.with_capacity(spans.len() + 1)
			cols64 = cols.to_u64()
			count64 = count.to_u64()
			for s in spans {
				if s.abs_row == abs_row and s.end_col > col {
					if s.start_col < col {
						$out = $out.append({ ..s, end_col: col })
					}
					part_start = U32.max(s.start_col, col).to_u64() + count64
					part_end = U64.min(s.end_col.to_u64() + count64, cols64)
					if part_start < part_end {
						$out = $out.append({ ..s, start_col: part_start.to_u32_wrap(), end_col: part_end.to_u32_wrap() })
					}
				} else {
					$out = $out.append(s)
				}
			}
			cap_spans($out, max_cap)
		}
	}

shift_row_spans_left : List(Span), { abs_row : U64, col : U32, count : U32 } -> List(Span)
shift_row_spans_left = |spans, { abs_row, col, count }|
	if spans.is_empty() or count == 0 {
		spans
	} else {
		var $hit = False
		for s in spans {
			if s.abs_row == abs_row and s.end_col > col {
				$hit = True
			}
		}
		if !$hit {
			spans
		} else {
			var $out = List.with_capacity(spans.len())
			cut_end = col.to_u64() + count.to_u64()
			count64 = count.to_u64()
			for s in spans {
				if s.abs_row == abs_row and s.end_col > col {
					if s.start_col < col {
						$out = append_merged_span($out, { ..s, end_col: col })
					}
					if s.end_col.to_u64() > cut_end {
						shifted_start = (U64.max(s.start_col.to_u64(), cut_end) - count64).to_u32_wrap()
						shifted_end = (s.end_col.to_u64() - count64).to_u32_wrap()
						if shifted_start < shifted_end {
							$out = append_merged_span($out, { ..s, start_col: shifted_start, end_col: shifted_end })
						}
					}
				} else {
					$out = append_merged_span($out, s)
				}
			}
			$out
		}
	}

shift_spans_up : List(Span), { top_row : U64, bottom_row : U64, lines : U64 } -> List(Span)
shift_spans_up = |spans, { top_row, bottom_row, lines }|
	if spans.is_empty() or lines == 0 or top_row > bottom_row {
		spans
	} else {
		first = spans.get(0) ?? crash "Hyperlinks.shift_spans_up: first index out of bounds"
		last = spans.get(spans.len() - 1) ?? crash "Hyperlinks.shift_spans_up: last index out of bounds"
		if bottom_row < first.abs_row or top_row > last.abs_row {
			spans
		} else {
			var $out = List.with_capacity(spans.len())
			for s in spans {
				if s.abs_row < top_row or s.abs_row > bottom_row {
					$out = $out.append(s)
				} else if s.abs_row >= top_row + lines {
					$out = $out.append({ ..s, abs_row: s.abs_row - lines })
				}
			}
			$out
		}
	}

shift_spans_down : List(Span), { top_row : U64, bottom_row : U64, lines : U64 } -> List(Span)
shift_spans_down = |spans, { top_row, bottom_row, lines }|
	if spans.is_empty() or lines == 0 or top_row > bottom_row {
		spans
	} else {
		first = spans.get(0) ?? crash "Hyperlinks.shift_spans_down: first index out of bounds"
		last = spans.get(spans.len() - 1) ?? crash "Hyperlinks.shift_spans_down: last index out of bounds"
		if bottom_row < first.abs_row or top_row > last.abs_row {
			spans
		} else {
			var $out = List.with_capacity(spans.len())
			for s in spans {
				if s.abs_row < top_row or s.abs_row > bottom_row {
					$out = $out.append(s)
				} else if s.abs_row + lines <= bottom_row {
					$out = $out.append({ ..s, abs_row: s.abs_row + lines })
				}
			}
			$out
		}
	}

clip_spans : List(Span), { rows : U32, cols : U32 } -> List(Span)
clip_spans = |spans, { rows, cols }|
	if spans.is_empty() {
		spans
	} else {
		rows64 = rows.to_u64()
		var $out = List.with_capacity(spans.len())
		for s in spans {
			if s.abs_row < rows64 and s.start_col < cols {
				clipped_end = U32.min(s.end_col, cols)
				if s.start_col < clipped_end {
					$out = $out.append({ ..s, end_col: clipped_end })
				}
			}
		}
		$out
	}

lookup_span : List(Span), { abs_row : U64, col : U32 } -> Try(U16, [NotFound])
lookup_span = |spans, { abs_row, col }| {
	var $lo = 0.U64
	var $hi = spans.len()
	while $lo < $hi {
		mid = $lo + ($hi - $lo) // 2
		s = spans.get(mid) ?? crash "Hyperlinks.lookup_span: index out of bounds"
		if abs_row < s.abs_row or (abs_row == s.abs_row and col < s.start_col) {
			$hi = mid
		} else if abs_row > s.abs_row or (abs_row == s.abs_row and col >= s.end_col) {
			$lo = mid + 1
		} else {
			return Ok(s.link_id)
		}
	}
	Err(NotFound)
}

find_entry : List(LinkEntry), U16 -> Try(LinkEntry, [NotFound])
find_entry = |entries, target| {
	for entry in entries {
		if entry.id == target {
			return Ok(entry)
		}
	}
	Err(NotFound)
}

update_screen_spans : Hyperlinks, { screen : Modes.ScreenBuffer, update : List(Span) -> List(Span) } -> Hyperlinks
update_screen_spans = |self, { screen, update }|
	match screen {
		Normal => {
			spans = self.normal_spans
			parked = { ..self, normal_spans: [] }
			{ ..parked, normal_spans: update(spans) }
		}
		Alternate => {
			spans = self.alt_spans
			parked = { ..self, alt_spans: [] }
			{ ..parked, alt_spans: update(spans) }
		}
	}

b64_val : U8 -> Try(U8, [InvalidBase64])
b64_val = |byte|
	if byte >= 'A' and byte <= 'Z' {
		Ok(byte - 'A')
	} else if byte >= 'a' and byte <= 'z' {
		Ok(byte - 'a' + 26)
	} else if byte >= '0' and byte <= '9' {
		Ok(byte - '0' + 52)
	} else if byte == '+' {
		Ok(62)
	} else if byte == '/' {
		Ok(63)
	} else {
		Err(InvalidBase64)
	}

decode_base64 : List(U8) -> Try(List(U8), [InvalidBase64, PayloadTooLarge])
decode_base64 = |bytes| {
	len = bytes.len()
	if len == 0 {
		Ok([])
	} else if len > max_osc52_b64_bytes {
		Err(PayloadTooLarge)
	} else if len % 4 != 0 {
		Err(InvalidBase64)
	} else {
		b_last = bytes.get(len - 1) ?? crash "Hyperlinks.decode_base64: last byte out of bounds"
		b_prev = bytes.get(len - 2) ?? crash "Hyperlinks.decode_base64: prev byte out of bounds"
		pad = if b_last == '=' {
			if (b_prev == '=') 2.U64 else 1.U64
		} else {
			0.U64
		}
		decoded_len = (len // 4) * 3 - pad
		if decoded_len > max_osc52_decoded_bytes {
			Err(PayloadTooLarge)
		} else {
			var $out = List.with_capacity(decoded_len)
			var $i = 0.U64
			while $i < len {
				c0 = bytes.get($i) ?? crash "Hyperlinks.decode_base64: c0 out of bounds"
				c1 = bytes.get($i + 1) ?? crash "Hyperlinks.decode_base64: c1 out of bounds"
				c2 = bytes.get($i + 2) ?? crash "Hyperlinks.decode_base64: c2 out of bounds"
				c3 = bytes.get($i + 3) ?? crash "Hyperlinks.decode_base64: c3 out of bounds"
				is_last = $i + 4 == len
				v0 = b64_val(c0)?
				v1 = b64_val(c1)?
				if c2 == '=' {
					if !is_last or c3 != '=' {
						return Err(InvalidBase64)
					}
					$out = $out.append(v0 * 4 + v1 // 16)
				} else if c3 == '=' {
					if !is_last {
						return Err(InvalidBase64)
					}
					v2 = b64_val(c2)?
					$out = $out.append(v0 * 4 + v1 // 16)
					$out = $out.append((v1 % 16) * 16 + v2 // 4)
				} else {
					v2 = b64_val(c2)?
					v3 = b64_val(c3)?
					$out = $out.append(v0 * 4 + v1 // 16)
					$out = $out.append((v1 % 16) * 16 + v2 // 4)
					$out = $out.append((v2 % 4) * 64 + v3)
				}
				$i = $i + 4
			}
			Ok($out)
		}
	}
}

Hyperlinks :: {
	entries : List(LinkEntry),
	normal_spans : List(Span),
	alt_spans : List(Span),
	next_id : U16,
}.{
	Osc8Action := [
		Close,
		Open({ param_id : Str, uri : Str }),
		Ignore,
	].{
		is_eq : _
	}

	Osc52Write := {
		selection : Str,
		text : Str,
	}.{
		is_eq : _
	}

	attr_bit : U16
	attr_bit = hyperlink_attr_bit

	init : Hyperlinks
	init = Hyperlinks.{
		entries: [],
		normal_spans: [],
		alt_spans: [],
		next_id: 1,
	}

	link_count : Hyperlinks -> U64
	link_count = |self| self.entries.len()

	normal_span_count : Hyperlinks -> U64
	normal_span_count = |self| self.normal_spans.len()

	alt_span_count : Hyperlinks -> U64
	alt_span_count = |self| self.alt_spans.len()

	parse_osc8 : List(U8) -> Hyperlinks.Osc8Action
	parse_osc8 = |after|
		match after.split_first(';') {
			Err(NotFound) => Hyperlinks.Osc8Action.Ignore
			Ok({ before: params_bytes, after: uri_bytes }) =>
				if uri_bytes.is_empty() or uri_bytes.len() > max_uri_bytes or has_control_byte(uri_bytes) {
					Hyperlinks.Osc8Action.Close
				} else {
					match Str.from_utf8(uri_bytes) {
						Err(_) => Hyperlinks.Osc8Action.Close
						Ok(uri) => Hyperlinks.Osc8Action.Open({ param_id: extract_param_id(params_bytes), uri })
					}
				}
		}

	open_link : Hyperlinks, { param_id : Str, uri : Str, active_link_id : U16 } -> { hyperlinks : Hyperlinks, link_id : U16 }
	open_link = |self, { param_id, uri, active_link_id }| {
		for entry in self.entries {
			if entry.param_id == param_id and entry.uri == uri {
				return { hyperlinks: self, link_id: entry.id }
			}
		}
		entries0 = self.entries
		normal0 = self.normal_spans
		alt0 = self.alt_spans
		next0 = self.next_id
		parked = { ..self, entries: [], normal_spans: [], alt_spans: [] }
		gced_entries = if entries0.len() < max_links {
			entries0
		} else {
			gc_entries(entries0, { normal_spans: normal0, alt_spans: alt0, active_link_id })
		}
		{ base_entries, base_normal, base_alt } = if gced_entries.len() < max_links {
			{ base_entries: gced_entries, base_normal: normal0, base_alt: alt0 }
		} else {
			oldest = gced_entries.get(0) ?? crash "Hyperlinks.open_link: empty table at max capacity"
			{
				base_entries: gced_entries.drop_first(1),
				base_normal: drop_spans_for_link(normal0, oldest.id),
				base_alt: drop_spans_for_link(alt0, oldest.id),
			}
		}
		new_id = alloc_link_id(base_entries, next0)
		next_entries = base_entries.append(LinkEntry.{ id: new_id, param_id, uri })
		{
			hyperlinks: {
				..parked,
				entries: next_entries,
				normal_spans: base_normal,
				alt_spans: base_alt,
				next_id: bump_link_id(new_id),
			},
			link_id: new_id,
		}
	}

	gc : Hyperlinks, U16 -> Hyperlinks
	gc = |self, active_link_id| {
		entries = self.entries
		normal_spans = self.normal_spans
		alt_spans = self.alt_spans
		parked = { ..self, entries: [] }
		next_entries = gc_entries(entries, { normal_spans, alt_spans, active_link_id })
		{ ..parked, entries: next_entries }
	}

	record_cell : Hyperlinks, { screen : Modes.ScreenBuffer, abs_row : U64, start_col : U32, end_col : U32, link_id : U16 } -> Hyperlinks
	record_cell = |self, { screen, abs_row, start_col, end_col, link_id }|
		if link_id == 0 {
			update_screen_spans(
				self,
				{
					screen,
					update: |spans| clear_span_range(spans, { abs_row, start_col, end_col }),
				},
			)
		} else {
			max_cap = match screen {
				Normal => max_normal_spans
				Alternate => max_alt_spans
			}
			update_screen_spans(
				self,
				{
					screen,
					update: |spans| insert_span(spans, { abs_row, start_col, end_col, link_id, max_cap }),
				},
			)
		}

	clear_range : Hyperlinks, { screen : Modes.ScreenBuffer, abs_row : U64, start_col : U32, end_col : U32 } -> Hyperlinks
	clear_range = |self, { screen, abs_row, start_col, end_col }|
		update_screen_spans(
			self,
			{
				screen,
				update: |spans| clear_span_range(spans, { abs_row, start_col, end_col }),
			},
		)

	clear_rows_range : Hyperlinks, { screen : Modes.ScreenBuffer, start_row : U64, end_row : U64 } -> Hyperlinks
	clear_rows_range = |self, { screen, start_row, end_row }|
		update_screen_spans(
			self,
			{
				screen,
				update: |spans| clear_span_rows_range(spans, { start_row, end_row }),
			},
		)

	shift_row_right : Hyperlinks, { screen : Modes.ScreenBuffer, abs_row : U64, col : U32, count : U32, cols : U32 } -> Hyperlinks
	shift_row_right = |self, { screen, abs_row, col, count, cols }| {
		max_cap = match screen {
			Normal => max_normal_spans
			Alternate => max_alt_spans
		}
		update_screen_spans(
			self,
			{
				screen,
				update: |spans| shift_row_spans_right(spans, { abs_row, col, count, cols, max_cap }),
			},
		)
	}

	shift_row_left : Hyperlinks, { screen : Modes.ScreenBuffer, abs_row : U64, col : U32, count : U32 } -> Hyperlinks
	shift_row_left = |self, { screen, abs_row, col, count }|
		update_screen_spans(
			self,
			{
				screen,
				update: |spans| shift_row_spans_left(spans, { abs_row, col, count }),
			},
		)

	shift_region_up : Hyperlinks, { screen : Modes.ScreenBuffer, top_row : U64, bottom_row : U64, lines : U64 } -> Hyperlinks
	shift_region_up = |self, { screen, top_row, bottom_row, lines }|
		update_screen_spans(
			self,
			{
				screen,
				update: |spans| shift_spans_up(spans, { top_row, bottom_row, lines }),
			},
		)

	shift_region_down : Hyperlinks, { screen : Modes.ScreenBuffer, top_row : U64, bottom_row : U64, lines : U64 } -> Hyperlinks
	shift_region_down = |self, { screen, top_row, bottom_row, lines }|
		update_screen_spans(
			self,
			{
				screen,
				update: |spans| shift_spans_down(spans, { top_row, bottom_row, lines }),
			},
		)

	prune_normal : Hyperlinks, { min_row : U64, active_link_id : U16 } -> Hyperlinks
	prune_normal = |self, { min_row, active_link_id }|
		if self.normal_spans.is_empty() {
			self
		} else {
			prev_len = self.normal_spans.len()
			spans = self.normal_spans
			parked = { ..self, normal_spans: [] }
			next_spans = prune_spans_before(spans, min_row)
			updated = { ..parked, normal_spans: next_spans }
			if (next_spans.len() < prev_len) updated.gc(active_link_id) else updated
		}

	clear_normal_from : Hyperlinks, { min_row : U64, active_link_id : U16 } -> Hyperlinks
	clear_normal_from = |self, { min_row, active_link_id }|
		if self.normal_spans.is_empty() {
			self
		} else {
			spans = self.normal_spans
			parked = { ..self, normal_spans: [] }
			next_spans = clear_spans_from(spans, min_row)
			{ ..parked, normal_spans: next_spans }.gc(active_link_id)
		}

	clear_alt : Hyperlinks, U16 -> Hyperlinks
	clear_alt = |self, active_link_id|
		if self.alt_spans.is_empty() and self.entries.is_empty() {
			self
		} else {
			{ ..self, alt_spans: [] }.gc(active_link_id)
		}

	resize_alt : Hyperlinks, { rows : U32, cols : U32, active_link_id : U16 } -> Hyperlinks
	resize_alt = |self, { rows, cols, active_link_id }|
		if self.alt_spans.is_empty() {
			self
		} else {
			spans = self.alt_spans
			parked = { ..self, alt_spans: [] }
			next_spans = clip_spans(spans, { rows, cols })
			{ ..parked, alt_spans: next_spans }.gc(active_link_id)
		}

	lookup_bytes : Hyperlinks, { screen : Modes.ScreenBuffer, abs_row : U64, col : U32 } -> List(U8)
	lookup_bytes = |self, { screen, abs_row, col }| {
		spans = match screen {
			Normal => self.normal_spans
			Alternate => self.alt_spans
		}
		match lookup_span(spans, { abs_row, col }) {
			Err(NotFound) => []
			Ok(link_id) =>
				match find_entry(self.entries, link_id) {
					Err(NotFound) => []
					Ok(entry) => {
						id_bytes = entry.param_id.to_utf8()
						uri_bytes = entry.uri.to_utf8()
						buf = List.with_capacity(id_bytes.len() + 1 + uri_bytes.len())
						append_bytes(append_bytes(buf, id_bytes).append(0), uri_bytes)
					}
				}
		}
	}

	parse_osc52 : List(U8) -> Try(Hyperlinks.Osc52Write, [Ignored])
	parse_osc52 = |after|
		match after.split_first(';') {
			Err(NotFound) => Err(Ignored)
			Ok({ before: sel_bytes, after: payload_bytes }) =>
				if payload_bytes == ['?'] or sel_bytes.len() > max_osc52_selection_bytes or has_control_byte(sel_bytes) {
					Err(Ignored)
				} else {
					selection = match Str.from_utf8(sel_bytes) {
						Ok(s) => s
						Err(_) => return Err(Ignored)
					}
					decoded = match decode_base64(payload_bytes) {
						Ok(d) => d
						Err(_) => return Err(Ignored)
					}
					text = match Str.from_utf8(decoded) {
						Ok(t) => t
						Err(_) => return Err(Ignored)
					}
					Ok(Hyperlinks.Osc52Write.{ selection, text })
				}
		}

	enqueue_osc52 : List(Hyperlinks.Osc52Write), Hyperlinks.Osc52Write -> List(Hyperlinks.Osc52Write)
	enqueue_osc52 = |queue, item| {
		base = if queue.len() >= max_osc52_queue {
			queue.drop_first(queue.len() - max_osc52_queue + 1)
		} else {
			queue
		}
		base.append(item)
	}

	encode_osc52_writes : List(Hyperlinks.Osc52Write) -> List(U8)
	encode_osc52_writes = |writes| {
		var $total = 4.U64
		for w in writes {
			$total = $total + 6 + w.selection.count_utf8_bytes() + w.text.count_utf8_bytes()
		}
		var $buf = List.with_capacity($total)
		$buf = push_u32($buf, writes.len().to_u32_wrap())
		for w in writes {
			sel_bytes = w.selection.to_utf8()
			text_bytes = w.text.to_utf8()
			$buf = push_u16($buf, sel_bytes.len().to_u16_wrap())
			$buf = append_bytes($buf, sel_bytes)
			$buf = push_u32($buf, text_bytes.len().to_u32_wrap())
			$buf = append_bytes($buf, text_bytes)
		}
		$buf
	}
}

expect {
	missing = Hyperlinks.parse_osc8("id=only".to_utf8())
	close = Hyperlinks.parse_osc8(";".to_utf8())
	open = Hyperlinks.parse_osc8("a=1:id=first:id=sec;https://ex.com".to_utf8())
	ctrl_tab = Hyperlinks.parse_osc8(";https://ex\u(0009).com".to_utf8())
	ctrl_del = Hyperlinks.parse_osc8(";https://ex\u(007f).com".to_utf8())
	ctrl_c1 = Hyperlinks.parse_osc8(List.join([";https://ex".to_utf8(), [0xc2, 0x85], ".com".to_utf8()]))
	exact_uri = List.join([";".to_utf8(), List.repeat('u', 2048)])
	over_uri = List.join([";".to_utf8(), List.repeat('u', 2049)])
	over_id = List.join(["id=".to_utf8(), List.repeat('x', 255), "é;https://ok".to_utf8()])
	id_ok = match Hyperlinks.parse_osc8(over_id) {
		Open({ param_id, uri }) => param_id.count_utf8_bytes() == 255 and uri == "https://ok"
		Close | Ignore => False
	}
	exact_ok = match Hyperlinks.parse_osc8(exact_uri) {
		Open({ uri, .. }) => uri.count_utf8_bytes() == 2048
		Close | Ignore => False
	}
	missing == Hyperlinks.Osc8Action.Ignore
		and close == Hyperlinks.Osc8Action.Close
		and open == Hyperlinks.Osc8Action.Open({ param_id: "sec", uri: "https://ex.com" })
		and ctrl_tab == Hyperlinks.Osc8Action.Close
		and ctrl_del == Hyperlinks.Osc8Action.Close
		and ctrl_c1 == Hyperlinks.Osc8Action.Close
		and exact_ok
		and Hyperlinks.parse_osc8(over_uri) == Hyperlinks.Osc8Action.Close
		and id_ok
}

expect {
	var $h = Hyperlinks.init
	for i in 0.U64..<260 {
		opened = $h.open_link({ param_id: "id-${i.to_str()}", uri: "https://e/${i.to_str()}", active_link_id: 0 })
		$h = opened.hyperlinks.record_cell({
			screen: Modes.ScreenBuffer.Normal,
			abs_row: i,
			start_col: 0,
			end_col: 2,
			link_id: opened.link_id,
		})
	}
	evicted_gone = $h.lookup_bytes({ screen: Modes.ScreenBuffer.Normal, abs_row: 0, col: 0 }) == []
		and $h.lookup_bytes({ screen: Modes.ScreenBuffer.Normal, abs_row: 3, col: 1 }) == []
	kept_ok = $h.lookup_bytes({ screen: Modes.ScreenBuffer.Normal, abs_row: 4, col: 0 }) == "id-4\u(0000)https://e/4".to_utf8()
		and $h.lookup_bytes({ screen: Modes.ScreenBuffer.Normal, abs_row: 259, col: 1 }) == "id-259\u(0000)https://e/259".to_utf8()
	$h.link_count() == 256 and $h.normal_span_count() == 256 and evicted_gone and kept_ok
}

expect {
	opened = Hyperlinks.init.open_link({ param_id: "p", uri: "https://a", active_link_id: 0 })
	h1 = opened.hyperlinks
		.record_cell({ screen: Modes.ScreenBuffer.Normal, abs_row: 5, start_col: 0, end_col: 1, link_id: opened.link_id })
		.record_cell({ screen: Modes.ScreenBuffer.Normal, abs_row: 5, start_col: 1, end_col: 2, link_id: opened.link_id })
		.record_cell({ screen: Modes.ScreenBuffer.Normal, abs_row: 5, start_col: 2, end_col: 4, link_id: opened.link_id })
	h_split = h1.record_cell({ screen: Modes.ScreenBuffer.Normal, abs_row: 5, start_col: 1, end_col: 2, link_id: 0 })
	h_rejoin = h_split.record_cell({ screen: Modes.ScreenBuffer.Normal, abs_row: 5, start_col: 1, end_col: 2, link_id: opened.link_id })
	h1.normal_span_count() == 1
		and h_split.normal_span_count() == 2
		and h_split.lookup_bytes({ screen: Modes.ScreenBuffer.Normal, abs_row: 5, col: 1 }) == []
		and h_split.lookup_bytes({ screen: Modes.ScreenBuffer.Normal, abs_row: 5, col: 2 }) == "p\u(0000)https://a".to_utf8()
		and h_rejoin.normal_span_count() == 1
}

expect {
	ok_hi = Hyperlinks.parse_osc52("c;SGk=".to_utf8())
	ok_utf8 = Hyperlinks.parse_osc52("p;Y2Fmw6k=".to_utf8())
	ok_empty = Hyperlinks.parse_osc52("c;".to_utf8())
	read_q = Hyperlinks.parse_osc52("c;?".to_utf8())
	bad_len = Hyperlinks.parse_osc52("c;abc".to_utf8())
	bad_pad = Hyperlinks.parse_osc52("c;A=AA".to_utf8())
	bad_utf8 = Hyperlinks.parse_osc52("c;//8=".to_utf8())
	exact_4096_b64 = List.join(["c;".to_utf8(), List.repeat('Q', 5462), ['=', '=']])
	over_4097_b64 = List.join(["c;".to_utf8(), List.repeat('Q', 5463), ['=']])
	exact_ok = match Hyperlinks.parse_osc52(exact_4096_b64) {
		Ok(w) => w.text.count_utf8_bytes() == 4096
		Err(Ignored) => False
	}
	ok_hi == Ok(Hyperlinks.Osc52Write.{ selection: "c", text: "Hi" })
		and ok_utf8 == Ok(Hyperlinks.Osc52Write.{ selection: "p", text: "café" })
		and ok_empty == Ok(Hyperlinks.Osc52Write.{ selection: "c", text: "" })
		and read_q == Err(Ignored)
		and bad_len == Err(Ignored)
		and bad_pad == Err(Ignored)
		and bad_utf8 == Err(Ignored)
		and exact_ok
		and Hyperlinks.parse_osc52(over_4097_b64) == Err(Ignored)
}
