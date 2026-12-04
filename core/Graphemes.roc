import Codepoint

zwj_cp : U32
zwj_cp = 0x200d

Graphemes :: {
	entries : List(List(U32)),
}.{
	max_clusters : U64
	max_clusters = 4096

	max_codepoints_per_cluster : U64
	max_codepoints_per_cluster = 16

	empty : Graphemes
	empty = Graphemes.{ entries: [] }

	len : Graphemes -> U64
	len = |self| self.entries.len()

	get : Graphemes, U32 -> Try(List(U32), [NotFound])
	get = |self, id|
		if id == 0 {
			Err(NotFound)
		} else {
			match self.entries.get((id - 1).to_u64()) {
				Ok(cluster) => Ok(cluster)
				Err(OutOfBounds) => Err(NotFound)
			}
		}

	ends_with_zwj : Graphemes, U32 -> Bool
	ends_with_zwj = |self, id|
		match self.get(id) {
			Err(NotFound) => False
			Ok(cluster) =>
				if cluster.len() == 0 {
					False
				} else {
					match cluster.get(cluster.len() - 1) {
						Ok(last_cp) => last_cp == zwj_cp
						Err(OutOfBounds) => False
					}
				}
		}

	first_cp : Graphemes, { id : U32, fallback : U32 } -> U32
	first_cp = |self, { id, fallback }|
		if id == 0 {
			fallback
		} else {
			match self.get(id) {
				Err(NotFound) => fallback
				Ok(cluster) => cluster.get(0) ?? fallback
			}
		}

	attach : Graphemes, { id : U32, base_cp : U32, cp : U32 } -> { graphemes : Graphemes, id : U32 }
	attach = |self, { id, base_cp, cp }| {
		entries = self.entries
		if id == 0 {
			if entries.len() >= Graphemes.max_clusters {
				{ graphemes: Graphemes.{ entries }, id: 0 }
			} else {
				new_id = (entries.len() + 1).to_u32_wrap()
				next_entries = entries.append([base_cp, cp])
				{ graphemes: Graphemes.{ entries: next_entries }, id: new_id }
			}
		} else {
			slot = (id - 1).to_u64()
			match entries.get(slot) {
				Err(OutOfBounds) => { graphemes: Graphemes.{ entries }, id }
				Ok(cluster) =>
					if cluster.len() >= Graphemes.max_codepoints_per_cluster {
						{ graphemes: Graphemes.{ entries }, id }
					} else {
						parked = entries.set(slot, []) ?? crash "Graphemes.attach: slot index out of bounds"
						next_cluster = cluster.append(cp)
						next_entries = parked.set(slot, next_cluster) ?? crash "Graphemes.attach: slot index out of bounds"
						{ graphemes: Graphemes.{ entries: next_entries }, id }
					}
			}
		}
	}

	append_utf8 : Graphemes, { buf : List(U8), id : U32, fallback_cp : U32 } -> List(U8)
	append_utf8 = |self, { buf, id, fallback_cp }|
		match self.get(id) {
			Err(NotFound) => Codepoint.append_utf8(buf, fallback_cp)
			Ok(cluster) => {
				var $out = buf
				for codepoint in cluster {
					$out = Codepoint.append_utf8($out, codepoint)
				}
				$out
			}
		}
}

expect {
	g0 = Graphemes.empty
	r1 = g0.attach({ id: 0, base_cp: 'e', cp: 0x0301 })
	r2 = r1.graphemes.attach({ id: r1.id, base_cp: 'e', cp: 0x0327 })
	r3 = r2.graphemes.attach({ id: 0, base_cp: 0x1f468, cp: 0x200d })
	r4 = r3.graphemes.attach({ id: r3.id, base_cp: 0x1f468, cp: 0x1f4bb })
	g0.len() == 0
		and g0.get(0) == Err(NotFound)
		and r1.id == 1
		and r2.id == 1
		and r2.graphemes.len() == 1
		and r2.graphemes.get(1) == Ok(['e', 0x0301, 0x0327])
		and r3.id == 2
		and r3.graphemes.ends_with_zwj(2) == True
		and r4.graphemes.ends_with_zwj(2) == False
		and r4.graphemes.append_utf8({ buf: [], id: 2, fallback_cp: 0x1f468 }) == "\u(1f468)\u(200d)\u(1f4bb)".to_utf8()
}

expect {
	var $g = Graphemes.empty
	var $id = 0.U32
	for _ in 0..<24 {
		res = $g.attach({ id: $id, base_cp: 'x', cp: 0x0301 })
		$g = res.graphemes
		$id = res.id
	}
	match $g.get($id) {
		Ok(cluster) => cluster.len() == Graphemes.max_codepoints_per_cluster
		Err(NotFound) => False
	}
}

expect {
	var $g = Graphemes.empty
	var $overflow_id = 999.U32
	for i in 0..<(Graphemes.max_clusters + 2) {
		res = $g.attach({ id: 0, base_cp: 'a', cp: 0x0300 })
		$g = res.graphemes
		if i == Graphemes.max_clusters {
			$overflow_id = res.id
		}
	}
	$g.len() == Graphemes.max_clusters and $overflow_id == 0 and $g.get(1) == Ok(['a', 0x0300])
}
