import Graphemes
import Row
import Scrollback

max_query_bytes : U64
max_query_bytes = 256

max_matches_limit : U32
max_matches_limit = 4096

Pos := {
	row : U64,
	col : U32,
	end_col : U32,
}

Match := {
	start_row : U64,
	start_col : U32,
	end_row : U64,
	end_col : U32,
}.{
	is_eq : _
}

push_u32 : List(U8), U32 -> List(U8)
push_u32 = |buf, val| {
	b0 = (val % 256).to_u8_wrap()
	b1 = ((val // 256) % 256).to_u8_wrap()
	b2 = ((val // 65536) % 256).to_u8_wrap()
	b3 = (val // 16777216).to_u8_wrap()
	buf.append(b0).append(b1).append(b2).append(b3)
}

fold_cp : U32, Bool -> U32
fold_cp = |cp, case_sensitive|
	if case_sensitive {
		cp
	} else if cp >= 'A' and cp <= 'Z' {
		cp + 32
	} else if (cp >= 0xc0 and cp <= 0xd6) or (cp >= 0xd8 and cp <= 0xde) {
		cp + 32
	} else {
		cp
	}

decode_query_cps : List(U8), Bool -> Try(List(U32), [InvalidQuery])
decode_query_cps = |bytes, case_sensitive| {
	len = bytes.len()
	if len == 0 or len > max_query_bytes {
		Err(InvalidQuery)
	} else {
		match Str.from_utf8(bytes) {
			Err(_) => Err(InvalidQuery)
			Ok(_) => {
				var $out = List.with_capacity(len)
				var $i = 0.U64
				while $i < len {
					b0 = (bytes.get($i) ?? crash "Search.decode_query_cps: b0 out of bounds").to_u32()
					if b0 < 0x80 {
						$out = $out.append(fold_cp(b0, case_sensitive))
						$i = $i + 1
					} else if b0 < 0xe0 {
						b1 = (bytes.get($i + 1) ?? crash "Search.decode_query_cps: b1 out of bounds").to_u32()
						cp = (b0 - 0xc0) * 64 + (b1 - 0x80)
						$out = $out.append(fold_cp(cp, case_sensitive))
						$i = $i + 2
					} else if b0 < 0xf0 {
						b1 = (bytes.get($i + 1) ?? crash "Search.decode_query_cps: b1 out of bounds").to_u32()
						b2 = (bytes.get($i + 2) ?? crash "Search.decode_query_cps: b2 out of bounds").to_u32()
						cp = (b0 - 0xe0) * 4096 + (b1 - 0x80) * 64 + (b2 - 0x80)
						$out = $out.append(fold_cp(cp, case_sensitive))
						$i = $i + 3
					} else {
						b1 = (bytes.get($i + 1) ?? crash "Search.decode_query_cps: b1 out of bounds").to_u32()
						b2 = (bytes.get($i + 2) ?? crash "Search.decode_query_cps: b2 out of bounds").to_u32()
						b3 = (bytes.get($i + 3) ?? crash "Search.decode_query_cps: b3 out of bounds").to_u32()
						cp = (b0 - 0xf0) * 262144 + (b1 - 0x80) * 4096 + (b2 - 0x80) * 64 + (b3 - 0x80)
						$out = $out.append(fold_cp(cp, case_sensitive))
						$i = $i + 4
					}
				}
				if ($out.is_empty()) Err(InvalidQuery) else Ok($out)
			}
		}
	}
}

trimmed_len : Row, U32 -> U32
trimmed_len = |row, cols| {
	row_cols = U32.min(cols, row.cells.len().to_u32_wrap())
	var $end = 0.U32
	for c in 0..<row_cols {
		cell = row.cells.get(c.to_u64()) ?? crash "Search.trimmed_len: index out of bounds"
		if cell.cp != ' ' or cell.width == 0 or cell.grapheme_id != 0 {
			$end = c + 1
		}
	}
	$end
}

row_at : { scrollback : Scrollback, grid : List(Row), alt_screen : Bool, sb_len : U64, abs_idx : U64 } -> Row
row_at = |{ scrollback, grid, alt_screen, sb_len, abs_idx }|
	if alt_screen {
		grid.get(abs_idx) ?? crash "Search.row_at: alt grid index out of bounds"
	} else if abs_idx < sb_len {
		scrollback.get(abs_idx) ?? crash "Search.row_at: scrollback index out of bounds"
	} else {
		grid.get(abs_idx - sb_len) ?? crash "Search.row_at: normal grid index out of bounds"
	}

encode_matches : List(Match) -> List(U8)
encode_matches = |matches| {
	var $buf = List.with_capacity(4 + matches.len() * 24)
	$buf = push_u32($buf, matches.len().to_u32_wrap())
	for m in matches {
		$buf = push_u32($buf, m.start_row.to_u32_wrap())
		$buf = push_u32($buf, (m.start_row // 4294967296).to_u32_wrap())
		$buf = push_u32($buf, m.start_col)
		$buf = push_u32($buf, m.end_row.to_u32_wrap())
		$buf = push_u32($buf, (m.end_row // 4294967296).to_u32_wrap())
		$buf = push_u32($buf, m.end_col)
	}
	$buf
}

find_in_line : { line_cps : List(U32), line_pos : List(Pos), query_cps : List(U32), matches : List(Match), limit : U64 } -> List(Match)
find_in_line = |{ line_cps, line_pos, query_cps, matches, limit }| {
	n = line_cps.len()
	q = query_cps.len()
	if q == 0 or n < q or matches.len() >= limit {
		matches
	} else {
		q0 = query_cps.get(0) ?? crash "Search.find_in_line: q0 out of bounds"
		var $out = matches
		var $i = 0.U64
		while $i + q <= n and $out.len() < limit {
			c0 = line_cps.get($i) ?? crash "Search.find_in_line: c0 out of bounds"
			if c0 == q0 {
				var $j = 1.U64
				var $ok = True
				while $j < q and $ok {
					lc = line_cps.get($i + $j) ?? crash "Search.find_in_line: lc out of bounds"
					qc = query_cps.get($j) ?? crash "Search.find_in_line: qc out of bounds"
					if lc != qc {
						$ok = False
					} else {
						$j = $j + 1
					}
				}
				if $ok {
					p_start = line_pos.get($i) ?? crash "Search.find_in_line: start pos out of bounds"
					p_end = line_pos.get($i + q - 1) ?? crash "Search.find_in_line: end pos out of bounds"
					$out = $out.append(
						Match.{
							start_row: p_start.row,
							start_col: p_start.col,
							end_row: p_end.row,
							end_col: p_end.end_col,
						},
					)
					$i = $i + q
				} else {
					$i = $i + 1
				}
			} else {
				$i = $i + 1
			}
		}
		$out
	}
}

Search :: [].{
	find_bytes : {
		scrollback : Scrollback,
		grid : List(Row),
		alt_screen : Bool,
		cols : U32,
		graphemes : Graphemes,
		query : List(U8),
		case_sensitive : Bool,
		max_matches : U32,
	} -> List(U8)
	find_bytes = |{ scrollback, grid, alt_screen, cols, graphemes, query, case_sensitive, max_matches }| {
		limit = U32.min(max_matches, max_matches_limit).to_u64()
		if limit == 0 or cols == 0 {
			[0, 0, 0, 0]
		} else {
			match decode_query_cps(query, case_sensitive) {
				Err(InvalidQuery) => [0, 0, 0, 0]
				Ok(query_cps) => {
					sb_len = if (alt_screen) 0.U64 else scrollback.len()
					base_row = if (alt_screen) 0.U64 else scrollback.evicted()
					total_rows = sb_len + grid.len()
					var $matches = []
					var $line_cps = []
					var $line_pos = []
					var $r = 0.U64
					while $r < total_rows and $matches.len() < limit {
						row = row_at({ scrollback, grid, alt_screen, sb_len, abs_idx: $r })
						continues = row.wrapped and $r + 1 < total_rows
						row_cols = U32.min(cols, row.cells.len().to_u32_wrap())
						col_limit = if continues {
							if (row.wrap_pad == Row.WrapPad.WideCharPad and row_cols > 1) row_cols - 1 else row_cols
						} else {
							trimmed_len(row, row_cols)
						}
						mono_row = base_row + $r
						for c in 0..<col_limit {
							cell = row.cells.get(c.to_u64()) ?? crash "Search.find_bytes: cell out of bounds"
							if cell.width > 0 {
								end_col = if (cell.width == 2 and c + 1 < cols) c + 1 else c
								pos = Pos.{ row: mono_row, col: c, end_col }
								if cell.grapheme_id == 0 {
									$line_cps = $line_cps.append(fold_cp(cell.cp, case_sensitive))
									$line_pos = $line_pos.append(pos)
								} else {
									match graphemes.get(cell.grapheme_id) {
										Err(NotFound) => {
											$line_cps = $line_cps.append(fold_cp(cell.cp, case_sensitive))
											$line_pos = $line_pos.append(pos)
										}
										Ok(cluster) => {
											for gcp in cluster {
												$line_cps = $line_cps.append(fold_cp(gcp, case_sensitive))
												$line_pos = $line_pos.append(pos)
											}
										}
									}
								}
							}
						}
						if !continues {
							if !$line_cps.is_empty() {
								$matches = find_in_line({
									line_cps: $line_cps,
									line_pos: $line_pos,
									query_cps,
									matches: $matches,
									limit,
								})
								$line_cps = []
								$line_pos = []
							}
						}
						$r = $r + 1
					}
					encode_matches($matches)
				}
			}
		}
	}
}

expect {
	decode_query_cps([], False) == Err(InvalidQuery)
		and decode_query_cps([0xff], False) == Err(InvalidQuery)
		and decode_query_cps(List.repeat('a', 257), False) == Err(InvalidQuery)
		and decode_query_cps("AbÉ".to_utf8(), False) == Ok(['a', 'b', 0xe9])
		and decode_query_cps("AbÉ".to_utf8(), True) == Ok(['A', 'b', 0xc9])
}
