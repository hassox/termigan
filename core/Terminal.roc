import Cell
import Codepoint
import Color
import Cursor
import FrameCodec
import Graphemes
import Hyperlinks
import KeyboardProtocol
import KeyEncoder
import Modes
import Parser
import PromptMarks
import Reflow
import Row
import Scrollback
import Search
import Style

EraseLineMode := [ToEnd, ToStart, All]

EraseDisplayMode := [ToEnd, ToStart, All, Scrollback]

CursorSaveMode := [SaveCursor, KeepCursor]

CursorRestoreMode := [RestoreCursor, KeepCursor]

ModeSwitch := [Enable, Disable]

ScrollbackPolicy := [EvictToScrollback, DiscardEvicted]

RgbColor := { r : U8, g : U8, b : U8 }

default_theme_fg : RgbColor
default_theme_fg = RgbColor.{ r: 0xe6, g: 0xed, b: 0xf3 }

default_theme_bg : RgbColor
default_theme_bg = RgbColor.{ r: 0x0f, g: 0x11, b: 0x17 }

ColdState := {
	graphemes : Graphemes,
	tab_stops : List(Bool),
	saved_normal_grid : List(Row),
	saved_normal_cols : U32,
	saved_normal_rows : U32,
	saved_normal_cursor : Cursor,
	saved_normal_style : Style,
	saved_cursor : Cursor,
	saved_style : Style,
	kb_proto : KeyboardProtocol,
	parser : Parser,
	title : Str,
	title_seq : U32,
	bell_seq : U32,
	pending_replies : List(U8),
	hyperlinks : Hyperlinks,
	prompt_marks : PromptMarks,
	pending_osc52 : List(Hyperlinks.Osc52Write),
	pending_marks : List(PromptMarks.Mark),
	default_fg : RgbColor,
	default_bg : RgbColor,
}

empty_cold : ColdState
empty_cold = ColdState.{
	graphemes: Graphemes.empty,
	tab_stops: [],
	saved_normal_grid: [],
	saved_normal_cols: 0,
	saved_normal_rows: 0,
	saved_normal_cursor: Cursor.origin,
	saved_normal_style: Style.default,
	saved_cursor: Cursor.origin,
	saved_style: Style.default,
	kb_proto: KeyboardProtocol.default,
	parser: Parser.init,
	title: "",
	title_seq: 0,
	bell_seq: 0,
	pending_replies: [],
	hyperlinks: Hyperlinks.init,
	prompt_marks: PromptMarks.init,
	pending_osc52: [],
	pending_marks: [],
	default_fg: default_theme_fg,
	default_bg: default_theme_bg,
}

empty_cold_box : Box(ColdState)
empty_cold_box = Box.box(empty_cold)

update_cold : Terminal, (ColdState -> ColdState) -> Terminal
update_cold = |self, update| {
	boxed = self.cold
	parked = { ..self, cold: empty_cold_box }
	next_cold = update(boxed.unbox())
	hl_norm = next_cold.hyperlinks.normal_span_count() > 0
	has_links = hl_norm or next_cold.hyperlinks.alt_span_count() > 0
	has_graphemes = next_cold.graphemes.len() > 0
	has_osc_prune = hl_norm or !next_cold.prompt_marks.is_empty() or !next_cold.pending_marks.is_empty()
	{
		..parked,
		has_links,
		has_graphemes,
		has_osc_prune,
		cold: Box.box(next_cold),
	}
}

max_cols : U32
max_cols = 1024

max_rows : U32
max_rows = 512

empty_parked_row : Row
empty_parked_row = Row.{ cells: [], ul_colors: [], wrapped: False, wrap_pad: Row.WrapPad.NoPad, dirty: False }

clamp_u32 : U32, { min : U32, max : U32 } -> U32
clamp_u32 = |val, { min, max }| U32.min(U32.max(val, min), max)

default_tab_stops : U32 -> List(Bool)
default_tab_stops = |cols| {
	var $stops = List.with_capacity(cols.to_u64())
	for c in 0..<cols {
		$stops = $stops.append(c > 0 and c % 8 == 0)
	}
	$stops
}

resize_tab_stops : List(Bool), U32 -> List(Bool)
resize_tab_stops = |old_stops, next_cols| {
	old_len = old_stops.len().to_u32_wrap()
	var $stops = List.with_capacity(next_cols.to_u64())
	for c in 0..<next_cols {
		val = if c < old_len {
			old_stops.get(c.to_u64()) ?? False
		} else {
			c > 0 and c % 8 == 0
		}
		$stops = $stops.append(val)
	}
	$stops
}

set_tab_stop : Terminal, { col : U32, active : Bool } -> Terminal
set_tab_stop = |self, { col, active }|
	if col >= self.cols {
		self
	} else {
		update_cold(
			self,
			|c| {
				stops = c.tab_stops
				parked = { ..c, tab_stops: [] }
				next_stops = stops.set(col.to_u64(), active) ?? crash "Terminal.set_tab_stop: column out of bounds"
				{ ..parked, tab_stops: next_stops }
			},
		)
	}

advance_tab_forward : Terminal, U32 -> Terminal
advance_tab_forward = |self, count| {
	max_col = self.cols - 1
	stops = self.cold.unbox().tab_stops
	var $col = self.cursor.col
	var $rem = count
	while $rem > 0 and $col < max_col {
		var $scan = $col + 1
		while $scan < max_col {
			is_stop = stops.get($scan.to_u64()) ?? False
			if is_stop {
				break
			}
			$scan = $scan + 1
		}
		$col = $scan
		$rem = $rem - 1
	}
	{ ..self, cursor: { ..self.cursor, col: $col, pending_wrap: False } }
}

advance_tab_backward : Terminal, U32 -> Terminal
advance_tab_backward = |self, count| {
	stops = self.cold.unbox().tab_stops
	var $col = self.cursor.col
	var $rem = count
	while $rem > 0 and $col > 0 {
		var $scan = $col - 1
		while $scan > 0 {
			is_stop = stops.get($scan.to_u64()) ?? False
			if is_stop {
				break
			}
			$scan = $scan - 1
		}
		$col = $scan
		$rem = $rem - 1
	}
	{ ..self, cursor: { ..self.cursor, col: $col, pending_wrap: False } }
}

soft_reset : Terminal -> Terminal
soft_reset = |self| {
	was_reversed = self.modes.reverse_video == Modes.ReverseVideo.Reversed
	cols = self.cols
	updated = update_cold(
		self,
		|c| {
			..c,
			saved_cursor: Cursor.origin,
			saved_style: Style.default,
			kb_proto: KeyboardProtocol.default,
			tab_stops: default_tab_stops(cols),
		},
	)
	{
		..updated,
		modes: { ..Modes.default, screen: updated.modes.screen },
		style: Style.default,
		active_link_id: 0,
		scroll_top: 0,
		scroll_bottom: updated.rows - 1,
		cursor: { ..updated.cursor, pending_wrap: False },
		full_dirty: updated.full_dirty or was_reversed,
	}
}

set_cell_at : List(Cell), { index : U64, cell : Cell } -> List(Cell)
set_cell_at = |cells, { index, cell }|
	cells.set(index, cell) ?? crash "Terminal: cell index out of bounds"

set_row_at : List(Row), { index : U64, row : Row } -> List(Row)
set_row_at = |grid, { index, row }|
	grid.set(index, row) ?? crash "Terminal: row index out of bounds"

update_row_at : Terminal, { row_idx : U32, update : Row -> Row } -> Terminal
update_row_at = |self, { row_idx, update }| {
	idx = row_idx.to_u64()
	grid = self.grid
	parked_self = { ..self, grid: [] }
	row = grid.get(idx) ?? crash "Terminal.update_row_at: row index out of bounds"
	parked_grid = set_row_at(grid, { index: idx, row: empty_parked_row })
	next_row = update(row)
	next_grid = set_row_at(parked_grid, { index: idx, row: next_row })
	{ ..parked_self, grid: next_grid }
}

append_reply : Terminal, List(U8) -> Terminal
append_reply = |self, reply|
	update_cold(
		self,
		|c| {
			var $replies = c.pending_replies
			parked_c = { ..c, pending_replies: [] }
			for byte in reply {
				$replies = $replies.append(byte)
			}
			{ ..parked_c, pending_replies: $replies }
		},
	)

sync_hyperlink_attr : Style, U16 -> Style
sync_hyperlink_attr = |style, active_link_id|
	if active_link_id != 0 {
		{ ..style, attrs: U16.bitwise_or(style.attrs, Hyperlinks.attr_bit) }
	} else {
		{ ..style, attrs: U16.bitwise_and(style.attrs, U16.bitwise_not(Hyperlinks.attr_bit)) }
	}

grid_base_row : Terminal -> U64
grid_base_row = |self|
	if self.modes.is_alt_screen() {
		0
	} else {
		self.scrollback.evicted() + self.scrollback.len()
	}

mono_row_for_grid : Terminal, U32 -> U64
mono_row_for_grid = |self, row_idx| grid_base_row(self) + row_idx.to_u64()

prune_osc_state : Terminal, U64 -> Terminal
prune_osc_state = |self, evicted|
	if !self.has_osc_prune {
		self
	} else {
		active_link_id = self.active_link_id
		update_cold(
			self,
			|c| {
				hl = c.hyperlinks
				pm = c.prompt_marks
				pending = c.pending_marks
				parked = { ..c, hyperlinks: Hyperlinks.init, prompt_marks: PromptMarks.init, pending_marks: [] }
				{
					..parked,
					hyperlinks: hl.prune_normal({ min_row: evicted, active_link_id }),
					prompt_marks: pm.prune(evicted),
					pending_marks: PromptMarks.prune_pending(pending, evicted),
				}
			},
		)
	}

update_hyperlinks : Terminal, (Hyperlinks -> Hyperlinks) -> Terminal
update_hyperlinks = |self, update|
	if !self.has_links and self.active_link_id == 0 {
		self
	} else {
		update_cold(
			self,
			|c| {
				hl = c.hyperlinks
				parked = { ..c, hyperlinks: Hyperlinks.init }
				{ ..parked, hyperlinks: update(hl) }
			},
		)
	}

param_or : List(U32), { index : U64, default : U32 } -> U32
param_or = |params, { index, default }| {
	val = params.get(index) ?? 0
	if (val == 0) default else val
}

param_raw : List(U32), { index : U64, default : U32 } -> U32
param_raw = |params, { index, default }| params.get(index) ?? default

push_compact_scrollback : { scrollback : Scrollback, row : Row, cols64 : U64, want_blank : Bool } -> { scrollback : Scrollback, blank_reuse : List(Cell) }
push_compact_scrollback = |{ scrollback, row, cols64, want_blank }|
	if !row.wrapped {
		trimmed = Row.trimmed_len(row)
		if trimmed == 0 {
			next_sb = scrollback.push(
				Row.{ cells: [], ul_colors: [], wrapped: False, wrap_pad: Row.WrapPad.NoPad, dirty: False },
			)
			reuse = if (want_blank and row.cells.len() == cols64) row.cells else []
			{ scrollback: next_sb, blank_reuse: reuse }
		} else if trimmed * 4 <= cols64 * 3 {
			compact_cells = Row.slice_prefix(row.cells, trimmed)
			compact_row = Row.{
				cells: compact_cells,
				ul_colors: row.ul_colors,
				wrapped: False,
				wrap_pad: Row.WrapPad.NoPad,
				dirty: False,
			}
			{ scrollback: scrollback.push(compact_row), blank_reuse: [] }
		} else {
			{ scrollback: scrollback.push({ ..row, dirty: False }), blank_reuse: [] }
		}
	} else {
		{ scrollback: scrollback.push({ ..row, dirty: False }), blank_reuse: [] }
	}

scroll_region_up : Terminal, { top : U32, bottom : U32, count : U32, policy : ScrollbackPolicy } -> Terminal
scroll_region_up = |self, { top, bottom, count, policy }|
	if top > bottom or bottom >= self.rows {
		self
	} else {
		region_height = bottom - top + 1
		lines = U32.min(count, region_height)
		if lines == 0 {
			self
		} else {
			prev_evicted = self.scrollback.evicted()
			base_before = grid_base_row(self)
			var $grid = self.grid
			var $scrollback = self.scrollback
			parked = { ..self, grid: [], scrollback: Scrollback.init(0) }
			cols = parked.cols
			cols64 = cols.to_u64()
			bg = parked.style.bg
			default_bg = bg == Color.Default
			top64 = top.to_u64()
			bot64 = bottom.to_u64()
			lines64 = lines.to_u64()
			should_evict = match policy {
				EvictToScrollback =>
					!parked.modes.is_alt_screen()
						and top == 0
						and bottom == parked.rows - 1
						and parked.scroll_top == 0
						and parked.scrollback_cap > 0
				DiscardEvicted => False
			}
			var $blank_reuse = []
			if should_evict {
				for k in 0..<lines64 {
					evicted = $grid.get(k) ?? crash "Terminal.scroll_region_up: evicted row out of bounds"
					$grid = set_row_at($grid, { index: k, row: empty_parked_row })
					res = push_compact_scrollback({
						scrollback: $scrollback,
						row: evicted,
						cols64,
						want_blank: default_bg and k + 1 == lines64,
					})
					$scrollback = res.scrollback
					if k + 1 == lines64 {
						$blank_reuse = res.blank_reuse
					}
				}
			}
			shift_count = bot64 + 1 - top64 - lines64
			for s in 0..<shift_count {
				dst = top64 + s
				src = $grid.get(dst + lines64) ?? crash "Terminal.scroll_region_up: shifted row out of bounds"
				$grid = set_row_at($grid, { index: dst, row: { ..src, dirty: True } })
			}
			blank_start = bot64 + 1 - lines64
			for b in blank_start..=bot64 {
				new_row = if b == bot64 and !$blank_reuse.is_empty() {
					rc = $blank_reuse
					$blank_reuse = []
					Row.{ cells: rc, ul_colors: [], wrapped: False, wrap_pad: Row.WrapPad.NoPad, dirty: True }
				} else {
					Row.blank_with_bg(cols, bg)
				}
				$grid = set_row_at($grid, { index: b, row: new_row })
			}
			next_evicted = $scrollback.evicted()
			scrolled = { ..parked, grid: $grid, scrollback: $scrollback }
			if should_evict {
				if next_evicted > prev_evicted {
					prune_osc_state(scrolled, next_evicted)
				} else {
					scrolled
				}
			} else if scrolled.has_links {
				update_hyperlinks(
					scrolled,
					|hl|
						hl.shift_region_up({
							screen: scrolled.modes.screen,
							top_row: base_before + top.to_u64(),
							bottom_row: base_before + bottom.to_u64(),
							lines: lines.to_u64(),
						}),
				)
			} else {
				scrolled
			}
		}
	}

scroll_region_down : Terminal, { top : U32, bottom : U32, count : U32 } -> Terminal
scroll_region_down = |self, { top, bottom, count }|
	if top > bottom or bottom >= self.rows {
		self
	} else {
		region_height = bottom - top + 1
		lines = U32.min(count, region_height)
		if lines == 0 {
			self
		} else {
			base = grid_base_row(self)
			var $grid = self.grid
			parked = { ..self, grid: [] }
			cols = parked.cols
			bg = parked.style.bg
			top64 = top.to_u64()
			bot64 = bottom.to_u64()
			lines64 = lines.to_u64()
			shift_count = bot64 + 1 - top64 - lines64
			var $rem = shift_count
			while $rem > 0 {
				s = $rem - 1
				src_idx = top64 + s
				src = $grid.get(src_idx) ?? crash "Terminal.scroll_region_down: shifted row out of bounds"
				$grid = set_row_at($grid, { index: src_idx + lines64, row: { ..src, dirty: True } })
				$rem = s
			}
			for b in top64..<(top64 + lines64) {
				$grid = set_row_at($grid, { index: b, row: Row.blank_with_bg(cols, bg) })
			}
			scrolled = { ..parked, grid: $grid }
			if scrolled.has_links {
				update_hyperlinks(
					scrolled,
					|hl|
						hl.shift_region_down({
							screen: scrolled.modes.screen,
							top_row: base + top.to_u64(),
							bottom_row: base + bottom.to_u64(),
							lines: lines.to_u64(),
						}),
				)
			} else {
				scrolled
			}
		}
	}

line_feed : Terminal -> Terminal
line_feed = |self| {
	cleared = { ..self.cursor, pending_wrap: False }
	if cleared.row == self.scroll_bottom {
		scroll_region_up({ ..self, cursor: cleared }, { top: self.scroll_top, bottom: self.scroll_bottom, count: 1, policy: ScrollbackPolicy.EvictToScrollback })
	} else {
		next_row = U32.min(cleared.row + 1, self.rows - 1)
		{ ..self, cursor: { ..cleared, row: next_row } }
	}
}

reverse_index : Terminal -> Terminal
reverse_index = |self| {
	cleared = { ..self.cursor, pending_wrap: False }
	if cleared.row == self.scroll_top {
		scroll_region_down({ ..self, cursor: cleared }, { top: self.scroll_top, bottom: self.scroll_bottom, count: 1 })
	} else if cleared.row > 0 {
		{ ..self, cursor: { ..cleared, row: cleared.row - 1 } }
	} else {
		{ ..self, cursor: cleared }
	}
}

clear_wide_overlap : List(Cell), { col_idx : U32, bg : Color } -> List(Cell)
clear_wide_overlap = |cells, { col_idx, bg }| {
	cur = cells.get(col_idx.to_u64()) ?? crash "Terminal.clear_wide_overlap: cell index out of bounds"
	width = cur.width
	cells_len = cells.len().to_u32_wrap()
	if width == 2 and col_idx + 1 < cells_len {
		c1 = set_cell_at(cells, { index: col_idx.to_u64(), cell: Cell.blank_with_bg(bg) })
		set_cell_at(c1, { index: (col_idx + 1).to_u64(), cell: Cell.blank_with_bg(bg) })
	} else if width == 0 and col_idx > 0 {
		c1 = set_cell_at(cells, { index: (col_idx - 1).to_u64(), cell: Cell.blank_with_bg(bg) })
		set_cell_at(c1, { index: col_idx.to_u64(), cell: Cell.blank_with_bg(bg) })
	} else {
		cells
	}
}

insert_chars_in_row : Terminal, U32 -> Terminal
insert_chars_in_row = |self, count| {
	n = U32.min(count, self.cols)
	row_idx = self.cursor.row
	col_idx = self.cursor.col
	cols = self.cols
	bg = self.style.bg
	updated = update_row_at(
		self,
		{
			row_idx,
			update: |row| {
				cleaned = clear_wide_overlap(row.cells, { col_idx, bg })
				var $next = List.with_capacity(cols.to_u64())
				for c in 0..<cols {
					cell = if c < col_idx {
						cleaned.get(c.to_u64()) ?? crash "Terminal.insert_chars_in_row: prefix cell out of bounds"
					} else if c < col_idx + n {
						Cell.blank_with_bg(bg)
					} else {
						cleaned.get((c - n).to_u64()) ?? crash "Terminal.insert_chars_in_row: shifted cell out of bounds"
					}
					$next = $next.append(cell)
				}
				if cols > 0 {
					last_c = cols - 1
					last_cell = $next.get(last_c.to_u64()) ?? crash "Terminal.insert_chars_in_row: last cell out of bounds"
					if last_cell.width == 2 {
						$next = set_cell_at($next, { index: last_c.to_u64(), cell: Cell.blank_with_bg(bg) })
					}
				}
				next_uls = Row.shift_ul_right(row.ul_colors, { col: col_idx, count: n, cols })
				Row.{ cells: $next, ul_colors: next_uls, wrapped: False, wrap_pad: Row.WrapPad.NoPad, dirty: True }
			},
		},
	)
	shifted = update_hyperlinks(
		updated,
		|hl|
			hl.shift_row_right({
				screen: updated.modes.screen,
				abs_row: mono_row_for_grid(updated, row_idx),
				col: col_idx,
				count: n,
				cols,
			}),
	)
	{ ..shifted, cursor: { ..shifted.cursor, pending_wrap: False } }
}

delete_chars_in_row : Terminal, U32 -> Terminal
delete_chars_in_row = |self, count| {
	n = U32.min(count, self.cols)
	row_idx = self.cursor.row
	col_idx = self.cursor.col
	cols = self.cols
	bg = self.style.bg
	updated = update_row_at(
		self,
		{
			row_idx,
			update: |row| {
				c1 = clear_wide_overlap(row.cells, { col_idx, bg })
				end_idx = U32.min(col_idx + n, cols - 1)
				cleaned = clear_wide_overlap(c1, { col_idx: end_idx, bg })
				var $next = List.with_capacity(cols.to_u64())
				for c in 0..<cols {
					cell = if c < col_idx {
						cleaned.get(c.to_u64()) ?? crash "Terminal.delete_chars_in_row: prefix cell out of bounds"
					} else if c + n < cols {
						cleaned.get((c + n).to_u64()) ?? crash "Terminal.delete_chars_in_row: shifted cell out of bounds"
					} else {
						Cell.blank_with_bg(bg)
					}
					$next = $next.append(cell)
				}
				next_uls = Row.shift_ul_left(row.ul_colors, { col: col_idx, count: n })
				Row.{ cells: $next, ul_colors: next_uls, wrapped: False, wrap_pad: Row.WrapPad.NoPad, dirty: True }
			},
		},
	)
	shifted = update_hyperlinks(
		updated,
		|hl|
			hl.shift_row_left({
				screen: updated.modes.screen,
				abs_row: mono_row_for_grid(updated, row_idx),
				col: col_idx,
				count: n,
			}),
	)
	{ ..shifted, cursor: { ..shifted.cursor, pending_wrap: False } }
}

erase_chars_in_row : Terminal, U32 -> Terminal
erase_chars_in_row = |self, count| {
	row_idx = self.cursor.row
	col_idx = self.cursor.col
	end_col = U32.min(col_idx + count, self.cols)
	cols = self.cols
	bg = self.style.bg
	updated = update_row_at(
		self,
		{
			row_idx,
			update: |{ cells: init_cells, ul_colors: row_uls, wrapped: was_wrapped, wrap_pad: old_pad, .. }| {
				next_pad = if (end_col >= cols) Row.WrapPad.NoPad else old_pad
				var $cells = init_cells
				for c in col_idx..<end_col {
					$cells = clear_wide_overlap($cells, { col_idx: c, bg })
					$cells = set_cell_at($cells, { index: c.to_u64(), cell: Cell.blank_with_bg(bg) })
				}
				next_uls = Row.clear_ul_range(row_uls, { start_col: col_idx, end_col })
				Row.{ cells: $cells, ul_colors: next_uls, wrapped: was_wrapped, wrap_pad: next_pad, dirty: True }
			},
		},
	)
	cleared = update_hyperlinks(
		updated,
		|hl|
			hl.clear_range({
				screen: updated.modes.screen,
				abs_row: mono_row_for_grid(updated, row_idx),
				start_col: col_idx,
				end_col,
			}),
	)
	{ ..cleared, cursor: { ..cleared.cursor, pending_wrap: False } }
}

erase_line : Terminal, EraseLineMode -> Terminal
erase_line = |self, mode| {
	row_idx = self.cursor.row
	bg = self.style.bg
	blank = Cell.blank_with_bg(bg)
	start_col = match mode {
		ToEnd => self.cursor.col
		ToStart | All => 0
	}
	end_col = match mode {
		ToStart => U32.min(self.cursor.col + 1, self.cols)
		ToEnd | All => self.cols
	}
	clears_wrap = match mode {
		ToEnd | All => True
		ToStart => False
	}
	cols = self.cols
	updated = update_row_at(
		self,
		{
			row_idx,
			update: |{ cells: init_cells, ul_colors: row_uls, wrapped: was_wrapped, wrap_pad: old_pad, .. }| {
				next_wrapped = if (clears_wrap) False else was_wrapped
				next_pad = if (clears_wrap or end_col >= cols) Row.WrapPad.NoPad else old_pad
				var $cells = init_cells
				for c in start_col..<end_col {
					$cells = clear_wide_overlap($cells, { col_idx: c, bg })
					$cells = set_cell_at($cells, { index: c.to_u64(), cell: blank })
				}
				next_uls = Row.clear_ul_range(row_uls, { start_col, end_col })
				Row.{ cells: $cells, ul_colors: next_uls, wrapped: next_wrapped, wrap_pad: next_pad, dirty: True }
			},
		},
	)
	cleared = update_hyperlinks(
		updated,
		|hl|
			hl.clear_range({
				screen: updated.modes.screen,
				abs_row: mono_row_for_grid(updated, row_idx),
				start_col,
				end_col,
			}),
	)
	{ ..cleared, cursor: { ..cleared.cursor, pending_wrap: False } }
}

erase_display : Terminal, EraseDisplayMode -> Terminal
erase_display = |self, mode|
	match mode {
		Scrollback =>
			if self.modes.is_alt_screen() {
				self
			} else {
				sb = self.scrollback
				parked = { ..self, scrollback: Scrollback.init(0) }
				next_sb = sb.clear()
				prune_osc_state({ ..parked, scrollback: next_sb }, next_sb.evicted())
			}
		All => {
			cleared = List.repeat(Row.blank_with_bg(self.cols, self.style.bg), self.rows.to_u64())
			base = grid_base_row(self)
			next_term = { ..self, grid: cleared, full_dirty: True, cursor: { ..self.cursor, pending_wrap: False } }
			if self.modes.is_alt_screen() {
				update_hyperlinks(next_term, |hl| hl.clear_alt(next_term.active_link_id))
			} else {
				update_hyperlinks(next_term, |hl| hl.clear_normal_from({ min_row: base, active_link_id: next_term.active_link_id }))
			}
		}
		ToEnd => {
			t1 = erase_line(self, EraseLineMode.ToEnd)
			var $grid = t1.grid
			parked = { ..t1, grid: [] }
			start_row = parked.cursor.row + 1
			for r in start_row..<parked.rows {
				$grid = set_row_at($grid, { index: r.to_u64(), row: Row.blank_with_bg(parked.cols, parked.style.bg) })
			}
			base = grid_base_row(parked)
			update_hyperlinks(
				{ ..parked, grid: $grid },
				|hl|
					hl.clear_rows_range({
						screen: parked.modes.screen,
						start_row: base + start_row.to_u64(),
						end_row: base + parked.rows.to_u64(),
					}),
			)
		}
		ToStart => {
			t1 = erase_line(self, EraseLineMode.ToStart)
			var $grid = t1.grid
			parked = { ..t1, grid: [] }
			for r in 0..<parked.cursor.row {
				$grid = set_row_at($grid, { index: r.to_u64(), row: Row.blank_with_bg(parked.cols, parked.style.bg) })
			}
			base = grid_base_row(parked)
			update_hyperlinks(
				{ ..parked, grid: $grid },
				|hl|
					hl.clear_rows_range({
						screen: parked.modes.screen,
						start_row: base,
						end_row: base + parked.cursor.row.to_u64(),
					}),
			)
		}
	}

prev_lead_cell : Terminal -> Try({ row_idx : U32, col_idx : U32, cell : Cell }, [NoPrevCell])
prev_lead_cell = |self| {
	row_idx = self.cursor.row
	row = self.grid.get(row_idx.to_u64()) ?? crash "Terminal.prev_lead_cell: row index out of bounds"
	if self.cursor.pending_wrap {
		col = self.cursor.col
		cell = row.cells.get(col.to_u64()) ?? crash "Terminal.prev_lead_cell: pending col out of bounds"
		if cell.width == 0 and col > 0 {
			lead = row.cells.get((col - 1).to_u64()) ?? crash "Terminal.prev_lead_cell: lead col out of bounds"
			Ok({ row_idx, col_idx: col - 1, cell: lead })
		} else if cell.width > 0 {
			Ok({ row_idx, col_idx: col, cell })
		} else {
			Err(NoPrevCell)
		}
	} else if self.cursor.col > 0 {
		prev_col = self.cursor.col - 1
		cell = row.cells.get(prev_col.to_u64()) ?? crash "Terminal.prev_lead_cell: prev col out of bounds"
		if cell.width == 0 and prev_col > 0 {
			lead = row.cells.get((prev_col - 1).to_u64()) ?? crash "Terminal.prev_lead_cell: prev lead col out of bounds"
			Ok({ row_idx, col_idx: prev_col - 1, cell: lead })
		} else if cell.width > 0 {
			Ok({ row_idx, col_idx: prev_col, cell })
		} else {
			Err(NoPrevCell)
		}
	} else {
		Err(NoPrevCell)
	}
}

attach_to_cell : Terminal, { row_idx : U32, col_idx : U32, cell : Cell, cp : U32 } -> Terminal
attach_to_cell = |self, { row_idx, col_idx, cell, cp }| {
	boxed = self.cold
	parked = { ..self, cold: empty_cold_box }
	c = boxed.unbox()
	graphemes = c.graphemes
	parked_c = { ..c, graphemes: Graphemes.empty }
	attached = graphemes.attach({ id: cell.grapheme_id(), base_cp: cell.cp, cp })
	has_graphemes = attached.graphemes.len() > 0
	with_store = { ..parked, has_graphemes, cold: Box.box({ ..parked_c, graphemes: attached.graphemes }) }
	if attached.id == 0 {
		with_store
	} else {
		next_cell = cell.with_grapheme_id(attached.id)
		update_row_at(
			with_store,
			{
				row_idx,
				update: |row| {
					next_cells = set_cell_at(row.cells, { index: col_idx.to_u64(), cell: next_cell })
					{ ..row, cells: next_cells, dirty: True }
				},
			},
		)
	}
}

print_base_cp : Terminal, { cp : U32, width : U8 } -> Terminal
print_base_cp = |self, { cp, width: w }| {
	eff_w = if (w == 2 and self.cols >= 2) 2.U32 else 1.U32
	auto_wrap = self.modes.is_auto_wrap()
	need_wrap = (self.cursor.pending_wrap and auto_wrap)
		or (eff_w == 2 and self.cursor.col + 1 >= self.cols and auto_wrap)
	t0 = if need_wrap {
		wrap_row = self.cursor.row
		wrap_col = self.cursor.col
		should_blank_trailing = !self.cursor.pending_wrap and eff_w == 2 and wrap_col < self.cols
		bg = self.style.bg
		marked = update_row_at(
			self,
			{
				row_idx: wrap_row,
				update: |{ cells: init_cells, ul_colors: row_uls, .. }| {
					next_cells = if should_blank_trailing {
						set_cell_at(init_cells, { index: wrap_col.to_u64(), cell: Cell.blank_with_bg(bg) })
					} else {
						init_cells
					}
					next_uls = if should_blank_trailing {
						Row.clear_ul_range(row_uls, { start_col: wrap_col, end_col: wrap_col + 1 })
					} else {
						row_uls
					}
					wrap_pad = if (should_blank_trailing) Row.WrapPad.WideCharPad else Row.WrapPad.NoPad
					Row.{ cells: next_cells, ul_colors: next_uls, wrapped: True, wrap_pad, dirty: True }
				},
			},
		)
		marked_hl = if should_blank_trailing {
			update_hyperlinks(
				marked,
				|hl|
					hl.clear_range({
						screen: marked.modes.screen,
						abs_row: mono_row_for_grid(marked, wrap_row),
						start_col: wrap_col,
						end_col: wrap_col + 1,
					}),
			)
		} else {
			marked
		}
		lf = line_feed(marked_hl)
		{ ..lf, cursor: Cursor.{ row: lf.cursor.row, col: 0, pending_wrap: False } }
	} else {
		self
	}

	t1 = match t0.modes.edit_mode {
		Insert => insert_chars_in_row(t0, eff_w)
		Replace => t0
	}
	row_idx = t1.cursor.row
	col_idx = t1.cursor.col
	cols = t1.cols
	style = t1.style
	written = update_row_at(
		t1,
		{
			row_idx,
			update: |{ cells: init_cells, ul_colors: row_uls, wrapped: was_wrapped, wrap_pad: old_pad, .. }| {
				next_pad = if (col_idx + eff_w >= cols) Row.WrapPad.NoPad else old_pad
				need_ul_update = style.ul_color != Color.Default or !row_uls.is_empty()
				prev_was_cont = if need_ul_update and col_idx > 0 {
					match init_cells.get(col_idx.to_u64()) {
						Ok(prev) => prev.width == 0
						Err(OutOfBounds) => False
					}
				} else {
					False
				}
				var $cells = clear_wide_overlap(init_cells, { col_idx, bg: style.bg })
				if eff_w == 2 and col_idx + 1 < cols {
					$cells = clear_wide_overlap($cells, { col_idx: col_idx + 1, bg: style.bg })
					lead = Cell.from_style({ cp, style, width: 2 })
					cont = Cell.from_style({ cp: 0, style, width: 0 })
					$cells = set_cell_at($cells, { index: col_idx.to_u64(), cell: lead })
					$cells = set_cell_at($cells, { index: (col_idx + 1).to_u64(), cell: cont })
				} else {
					cell = Cell.from_style({ cp, style, width: 1 })
					$cells = set_cell_at($cells, { index: col_idx.to_u64(), cell })
				}
				next_uls = if !need_ul_update {
					row_uls
				} else {
					cleared_prev = if prev_was_cont {
						Row.clear_ul_range(row_uls, { start_col: col_idx - 1, end_col: col_idx })
					} else {
						row_uls
					}
					cleared_tail = if eff_w == 2 and col_idx + 1 < cols {
						Row.clear_ul_range(cleared_prev, { start_col: col_idx + 1, end_col: col_idx + 2 })
					} else {
						cleared_prev
					}
					Row.set_ul_color(cleared_tail, { col: col_idx, color: style.ul_color })
				}
				Row.{ cells: $cells, ul_colors: next_uls, wrapped: was_wrapped, wrap_pad: next_pad, dirty: True }
			},
		},
	)
	end_col = U32.min(col_idx + eff_w, cols)
	linked = if written.active_link_id == 0 and !written.has_links {
		written
	} else {
		update_hyperlinks(
			written,
			|hl|
				hl.record_cell({
					screen: written.modes.screen,
					abs_row: mono_row_for_grid(written, row_idx),
					start_col: col_idx,
					end_col,
					link_id: written.active_link_id,
				}),
		)
	}
	t2 = { ..linked, last_cp: cp }
	next_cursor = if col_idx + eff_w < t2.cols {
		Cursor.{ row: row_idx, col: col_idx + eff_w, pending_wrap: False }
	} else {
		Cursor.{ row: row_idx, col: t2.cols - 1, pending_wrap: t2.modes.is_auto_wrap() }
	}
	{ ..t2, cursor: next_cursor }
}

print_cp : Terminal, U32 -> Terminal
print_cp = |self, raw_cp| {
	cp = match self.modes.active_charset_kind() {
		DecLineDrawing => Codepoint.dec_line_drawing(raw_cp)
		Ascii => raw_cp
	}
	w = Codepoint.width(cp)
	should_attach = if w == 0 {
		True
	} else if Codepoint.is_skin_tone_modifier(cp) {
		match prev_lead_cell(self) {
			Ok({ cell, .. }) =>
				if cell.is_grapheme() {
					self.cold.unbox().graphemes.first_cp({ id: cell.grapheme_id(), fallback: cell.cp }) >= 0x2600
				} else {
					cell.cp >= 0x2600
				}
			Err(NoPrevCell) => False
		}
	} else if cp > 0x20 and self.has_graphemes {
		match prev_lead_cell(self) {
			Ok({ cell, .. }) => cell.is_grapheme() and self.cold.unbox().graphemes.ends_with_zwj(cell.grapheme_id())
			Err(NoPrevCell) => False
		}
	} else {
		False
	}
	if should_attach {
		match prev_lead_cell(self) {
			Ok({ row_idx, col_idx, cell }) => attach_to_cell(self, { row_idx, col_idx, cell, cp })
			Err(NoPrevCell) => self
		}
	} else {
		print_base_cp(self, { cp, width: w })
	}
}

enter_alt_screen : Terminal, CursorSaveMode -> Terminal
enter_alt_screen = |self, save_mode|
	if self.modes.is_alt_screen() {
		self
	} else {
		old_grid = self.grid
		old_cols = self.cols
		old_rows = self.rows
		old_cursor = self.cursor
		old_style = self.style
		alt_grid = List.repeat(Row.blank(old_cols), old_rows.to_u64())
		parked = { ..self, grid: alt_grid }
		with_cold = update_cold(
			parked,
			|c| {
				hl = c.hyperlinks
				parked_c = { ..c, hyperlinks: Hyperlinks.init, saved_normal_grid: [] }
				next_saved_cursor = match save_mode {
					SaveCursor => old_cursor
					KeepCursor => parked_c.saved_normal_cursor
				}
				next_saved_style = match save_mode {
					SaveCursor => old_style
					KeepCursor => parked_c.saved_normal_style
				}
				{
					..parked_c,
					saved_normal_grid: old_grid,
					saved_normal_cols: old_cols,
					saved_normal_rows: old_rows,
					saved_normal_cursor: next_saved_cursor,
					saved_normal_style: next_saved_style,
					hyperlinks: hl.clear_alt(0),
				}
			},
		)
		{
			..with_cold,
			cursor: Cursor.origin,
			style: sync_hyperlink_attr(old_style, 0),
			active_link_id: 0,
			scroll_top: 0,
			scroll_bottom: old_rows - 1,
			modes: { ..with_cold.modes, screen: Modes.ScreenBuffer.Alternate },
			full_dirty: True,
		}
	}

exit_alt_screen : Terminal, CursorRestoreMode -> Terminal
exit_alt_screen = |self, restore_mode|
	if !self.modes.is_alt_screen() {
		self
	} else {
		boxed = self.cold
		sb = self.scrollback
		parked = { ..self, cold: empty_cold_box, scrollback: Scrollback.init(0) }
		c = boxed.unbox()
		saved_grid = c.saved_normal_grid
		saved_cols = c.saved_normal_cols
		saved_rows = c.saved_normal_rows
		saved_cursor = c.saved_normal_cursor
		saved_style = c.saved_normal_style
		hl = c.hyperlinks
		parked_c = { ..c, saved_normal_grid: [], hyperlinks: Hyperlinks.init }
		needs_reflow = saved_cols != parked.cols or saved_rows != parked.rows
		restored = if needs_reflow {
			Reflow.reflow_normal({
				scrollback: sb,
				grid: saved_grid,
				next_cols: parked.cols,
				next_rows: parked.rows,
				scrollback_cap: parked.scrollback_cap,
				cursor: saved_cursor,
			})
		} else {
			{
				scrollback: sb,
				grid: saved_grid.map(|row| { ..row, dirty: True }),
				cursor: saved_cursor,
			}
		}
		target_cursor = match restore_mode {
			RestoreCursor => restored.cursor
			KeepCursor => parked.cursor
		}
		next_cursor = Cursor.{
			row: clamp_u32(target_cursor.row, { min: 0, max: parked.rows - 1 }),
			col: clamp_u32(target_cursor.col, { min: 0, max: parked.cols - 1 }),
			pending_wrap: False,
		}
		next_style = sync_hyperlink_attr(
			match restore_mode {
				RestoreCursor => saved_style
				KeepCursor => parked.style
			},
			0,
		)
		next_hl = hl.clear_alt(0)
		hl_norm = next_hl.normal_span_count() > 0
		next_cold = { ..parked_c, hyperlinks: next_hl }
		has_osc_prune = hl_norm or !next_cold.prompt_marks.is_empty() or !next_cold.pending_marks.is_empty()
		exited = {
			..parked,
			scrollback: restored.scrollback,
			grid: restored.grid,
			cursor: next_cursor,
			style: next_style,
			active_link_id: 0,
			has_links: hl_norm,
			has_osc_prune,
			cold: Box.box(next_cold),
			scroll_top: 0,
			scroll_bottom: parked.rows - 1,
			modes: { ..parked.modes, screen: Modes.ScreenBuffer.Normal },
			full_dirty: True,
		}
		if needs_reflow {
			prune_osc_state(exited, restored.scrollback.evicted())
		} else {
			exited
		}
	}

apply_dec_private_mode : Terminal, { mode : U32, switch : ModeSwitch } -> Terminal
apply_dec_private_mode = |self, { mode, switch }|
	match mode {
		1 => {
			cursor_keys = match switch {
				Enable => Modes.CursorKeyMode.Application
				Disable => Modes.CursorKeyMode.Normal
			}
			{ ..self, modes: { ..self.modes, cursor_keys } }
		}
		5 => {
			reverse_video = match switch {
				Enable => Modes.ReverseVideo.Reversed
				Disable => Modes.ReverseVideo.Normal
			}
			if reverse_video == self.modes.reverse_video {
				self
			} else {
				{ ..self, modes: { ..self.modes, reverse_video }, full_dirty: True }
			}
		}
		6 => {
			origin_mode = match switch {
				Enable => Modes.OriginMode.ScrollRegion
				Disable => Modes.OriginMode.Absolute
			}
			next_row = match origin_mode {
				ScrollRegion => self.scroll_top
				Absolute => 0
			}
			{
				..self,
				modes: { ..self.modes, origin_mode },
				cursor: Cursor.{ row: next_row, col: 0, pending_wrap: False },
			}
		}
		7 => {
			wrap_mode = match switch {
				Enable => Modes.WrapMode.Wrap
				Disable => Modes.WrapMode.NoWrap
			}
			{ ..self, modes: { ..self.modes, wrap_mode } }
		}
		25 => {
			cursor_visibility = match switch {
				Enable => Modes.CursorVisibility.Visible
				Disable => Modes.CursorVisibility.Hidden
			}
			{ ..self, modes: { ..self.modes, cursor_visibility } }
		}
		47 | 1047 =>
			match switch {
				Enable => enter_alt_screen(self, CursorSaveMode.KeepCursor)
				Disable => exit_alt_screen(self, CursorRestoreMode.KeepCursor)
			}
		1000 => {
			mouse_mode = match switch {
				Enable => Modes.MouseMode.Click
				Disable => Modes.MouseMode.Off
			}
			{ ..self, modes: { ..self.modes, mouse_mode } }
		}
		1002 => {
			mouse_mode = match switch {
				Enable => Modes.MouseMode.ButtonMotion
				Disable => Modes.MouseMode.Off
			}
			{ ..self, modes: { ..self.modes, mouse_mode } }
		}
		1003 => {
			mouse_mode = match switch {
				Enable => Modes.MouseMode.AnyMotion
				Disable => Modes.MouseMode.Off
			}
			{ ..self, modes: { ..self.modes, mouse_mode } }
		}
		1004 => {
			focus_reporting = match switch {
				Enable => Modes.FocusReporting.Enabled
				Disable => Modes.FocusReporting.Disabled
			}
			{ ..self, modes: { ..self.modes, focus_reporting } }
		}
		1006 => {
			mouse_encoding = match switch {
				Enable => Modes.MouseEncoding.Sgr
				Disable => Modes.MouseEncoding.Legacy
			}
			{ ..self, modes: { ..self.modes, mouse_encoding } }
		}
		1048 =>
			match switch {
				Enable => {
					cur = self.cursor
					st = self.style
					update_cold(self, |c| { ..c, saved_cursor: cur, saved_style: st })
				}
				Disable => {
					c = self.cold.unbox()
					{
						..self,
						cursor: Cursor.{
							row: clamp_u32(c.saved_cursor.row, { min: 0, max: self.rows - 1 }),
							col: clamp_u32(c.saved_cursor.col, { min: 0, max: self.cols - 1 }),
							pending_wrap: False,
						},
						style: sync_hyperlink_attr(c.saved_style, self.active_link_id),
					}
				}
			}
		1049 =>
			match switch {
				Enable => enter_alt_screen(self, CursorSaveMode.SaveCursor)
				Disable => exit_alt_screen(self, CursorRestoreMode.RestoreCursor)
			}
		2004 => {
			paste_mode = match switch {
				Enable => Modes.PasteMode.Bracketed
				Disable => Modes.PasteMode.Raw
			}
			{ ..self, modes: { ..self.modes, paste_mode } }
		}
		2026 => {
			sync_output = match switch {
				Enable => Modes.SyncOutput.Synchronized
				Disable => Modes.SyncOutput.Immediate
			}
			{ ..self, modes: { ..self.modes, sync_output } }
		}
		_ => self
	}

hex_nibble : U8 -> U8
hex_nibble = |n|
	if n < 10 {
		'0' + n
	} else {
		'a' + (n - 10)
	}

append_hex_u16_channel : List(U8), U8 -> List(U8)
append_hex_u16_channel = |buf, byte| {
	hi = hex_nibble(byte // 16)
	lo = hex_nibble(byte % 16)
	buf.append(hi).append(lo).append(hi).append(lo)
}

osc_color_reply : { code : List(U8), color : RgbColor, terminator : Parser.OscTerminator } -> List(U8)
osc_color_reply = |{ code, color, terminator }| {
	var $buf = List.with_capacity(28)
	$buf = $buf.append(0x1b).append(']')
	for b in code {
		$buf = $buf.append(b)
	}
	for b in ";rgb:".to_utf8() {
		$buf = $buf.append(b)
	}
	$buf = append_hex_u16_channel($buf, color.r).append('/')
	$buf = append_hex_u16_channel($buf, color.g).append('/')
	$buf = append_hex_u16_channel($buf, color.b)
	match terminator {
		Bel => $buf.append(0x07)
		St => $buf.append(0x1b).append('\\')
	}
}

decrqm_private_status : Modes, U32 -> U8
decrqm_private_status = |modes, mode|
	match mode {
		1 =>
			match modes.cursor_keys {
				Application => 1
				Normal => 2
			}
		5 =>
			match modes.reverse_video {
				Reversed => 1
				Normal => 2
			}
		6 =>
			match modes.origin_mode {
				ScrollRegion => 1
				Absolute => 2
			}
		7 =>
			match modes.wrap_mode {
				Wrap => 1
				NoWrap => 2
			}
		25 =>
			match modes.cursor_visibility {
				Visible => 1
				Hidden => 2
			}
		47 | 1047 | 1049 =>
			match modes.screen {
				Alternate => 1
				Normal => 2
			}
		1000 =>
			match modes.mouse_mode {
				Click => 1
				Off | ButtonMotion | AnyMotion => 2
			}
		1002 =>
			match modes.mouse_mode {
				ButtonMotion => 1
				Off | Click | AnyMotion => 2
			}
		1003 =>
			match modes.mouse_mode {
				AnyMotion => 1
				Off | Click | ButtonMotion => 2
			}
		1004 =>
			match modes.focus_reporting {
				Enabled => 1
				Disabled => 2
			}
		1006 =>
			match modes.mouse_encoding {
				Sgr => 1
				Legacy => 2
			}
		1048 => 2
		2004 =>
			match modes.paste_mode {
				Bracketed => 1
				Raw => 2
			}
		2026 =>
			match modes.sync_output {
				Synchronized => 1
				Immediate => 2
			}
		_ => 0
	}

decrqm_ansi_status : Modes, U32 -> U8
decrqm_ansi_status = |modes, mode|
	if mode == 4 {
		match modes.edit_mode {
			Insert => 1
			Replace => 2
		}
	} else {
		0
	}

apply_csi : Terminal, { private_prefix : U8, intermediate : U8, params : List(U32), subparams : List({ param_index : U8, values : List(U32) }), final_byte : U8 } -> Terminal
apply_csi = |self, { private_prefix, intermediate, params, subparams, final_byte }|
	if private_prefix == '?' {
		if intermediate == 0 and (final_byte == 'h' or final_byte == 'l') {
			switch = if (final_byte == 'h') ModeSwitch.Enable else ModeSwitch.Disable
			var $term = self
			for mode in params {
				$term = apply_dec_private_mode($term, { mode, switch })
			}
			$term
		} else if intermediate == '$' and final_byte == 'p' {
			mode = param_raw(params, { index: 0, default: 0 })
			status = decrqm_private_status(self.modes, mode)
			append_reply(self, "\u(001b)[?${mode.to_str()};${status.to_str()}$y".to_utf8())
		} else if intermediate == 0 and final_byte == 'u' and params.is_empty() {
			flags = self.cold.unbox().kb_proto.active_flags(self.modes.screen)
			append_reply(self, "\u(001b)[?${flags.to_str()}u".to_utf8())
		} else if intermediate == 0 and final_byte == 'm' and params == [4] {
			level = self.cold.unbox().kb_proto.modify_other_keys_level().to_u8()
			append_reply(self, "\u(001b)[>4;${level.to_str()}m".to_utf8())
		} else {
			self
		}
	} else if private_prefix == '>' {
		if final_byte == 'c' {
			append_reply(self, "\u(001b)[>0;10;1c".to_utf8())
		} else if intermediate == 0 and final_byte == 'u' {
			raw_flags = param_raw(params, { index: 0, default: 0 })
			screen = self.modes.screen
			update_cold(self, |c| { ..c, kb_proto: c.kb_proto.push_flags({ screen, raw_flags }) })
		} else if intermediate == 0 and final_byte == 'm' and params.len() <= 2 and param_raw(params, { index: 0, default: 0 }) == 4 {
			raw_level = param_raw(params, { index: 1, default: 0 })
			match KeyboardProtocol.ModifyOtherKeys.from_param(raw_level) {
				Ok(level) => update_cold(self, |c| { ..c, kb_proto: c.kb_proto.set_modify_other_keys(level) })
				Err(InvalidLevel) => self
			}
		} else {
			self
		}
	} else if private_prefix == '=' {
		if intermediate == 0 and final_byte == 'u' {
			raw_flags = param_raw(params, { index: 0, default: 0 })
			raw_mode = param_or(params, { index: 1, default: 1 })
			screen = self.modes.screen
			match KeyboardProtocol.SetMode.from_param(raw_mode) {
				Ok(mode) => update_cold(self, |c| { ..c, kb_proto: c.kb_proto.set_flags({ screen, raw_flags, mode }) })
				Err(InvalidSetMode) => self
			}
		} else {
			self
		}
	} else if private_prefix == '<' {
		if intermediate == 0 and final_byte == 'u' {
			count = param_or(params, { index: 0, default: 1 })
			screen = self.modes.screen
			update_cold(self, |c| { ..c, kb_proto: c.kb_proto.pop_flags({ screen, count }) })
		} else {
			self
		}
	} else if private_prefix != 0 {
		self
	} else if intermediate == ' ' and final_byte == 'q' {
		next_style = Modes.CursorStyle.from_param(param_raw(params, { index: 0, default: 2 }))
		{ ..self, modes: { ..self.modes, cursor_style: next_style } }
	} else if intermediate == '$' and final_byte == 'p' {
		mode = param_raw(params, { index: 0, default: 0 })
		status = decrqm_ansi_status(self.modes, mode)
		append_reply(self, "\u(001b)[${mode.to_str()};${status.to_str()}$y".to_utf8())
	} else if intermediate == '!' and final_byte == 'p' {
		soft_reset(self)
	} else if intermediate != 0 {
		self
	} else {
		match final_byte {
			'A' => {
				n = param_or(params, { index: 0, default: 1 })
				top_lim = if (self.cursor.row >= self.scroll_top and self.cursor.row <= self.scroll_bottom) self.scroll_top else 0
				next_row = if (self.cursor.row > top_lim + n) self.cursor.row - n else top_lim
				{ ..self, cursor: Cursor.{ row: next_row, col: self.cursor.col, pending_wrap: False } }
			}
			'B' => {
				n = param_or(params, { index: 0, default: 1 })
				bot_lim = if (self.cursor.row >= self.scroll_top and self.cursor.row <= self.scroll_bottom) self.scroll_bottom else self.rows - 1
				next_row = U32.min(self.cursor.row + n, bot_lim)
				{ ..self, cursor: Cursor.{ row: next_row, col: self.cursor.col, pending_wrap: False } }
			}
			'C' => {
				n = param_or(params, { index: 0, default: 1 })
				next_col = U32.min(self.cursor.col + n, self.cols - 1)
				{ ..self, cursor: Cursor.{ row: self.cursor.row, col: next_col, pending_wrap: False } }
			}
			'D' => {
				n = param_or(params, { index: 0, default: 1 })
				next_col = if (self.cursor.col > n) self.cursor.col - n else 0
				{ ..self, cursor: Cursor.{ row: self.cursor.row, col: next_col, pending_wrap: False } }
			}
			'E' => {
				n = param_or(params, { index: 0, default: 1 })
				next_row = U32.min(self.cursor.row + n, self.rows - 1)
				{ ..self, cursor: Cursor.{ row: next_row, col: 0, pending_wrap: False } }
			}
			'F' => {
				n = param_or(params, { index: 0, default: 1 })
				next_row = if (self.cursor.row > n) self.cursor.row - n else 0
				{ ..self, cursor: Cursor.{ row: next_row, col: 0, pending_wrap: False } }
			}
			'G' | '`' => {
				col1 = param_or(params, { index: 0, default: 1 })
				next_col = clamp_u32(col1 - 1, { min: 0, max: self.cols - 1 })
				{ ..self, cursor: Cursor.{ row: self.cursor.row, col: next_col, pending_wrap: False } }
			}
			'H' | 'f' => {
				row1 = param_or(params, { index: 0, default: 1 })
				col1 = param_or(params, { index: 1, default: 1 })
				base_row = match self.modes.origin_mode {
					ScrollRegion => self.scroll_top
					Absolute => 0
				}
				max_row = match self.modes.origin_mode {
					ScrollRegion => self.scroll_bottom
					Absolute => self.rows - 1
				}
				next_row = clamp_u32(base_row + row1 - 1, { min: base_row, max: max_row })
				next_col = clamp_u32(col1 - 1, { min: 0, max: self.cols - 1 })
				{ ..self, cursor: Cursor.{ row: next_row, col: next_col, pending_wrap: False } }
			}
			'I' => advance_tab_forward(self, param_or(params, { index: 0, default: 1 }))
			'J' =>
				match param_raw(params, { index: 0, default: 0 }) {
					0 => erase_display(self, EraseDisplayMode.ToEnd)
					1 => erase_display(self, EraseDisplayMode.ToStart)
					2 => erase_display(self, EraseDisplayMode.All)
					3 => erase_display(self, EraseDisplayMode.Scrollback)
					_ => self
				}
			'K' =>
				match param_raw(params, { index: 0, default: 0 }) {
					0 => erase_line(self, EraseLineMode.ToEnd)
					1 => erase_line(self, EraseLineMode.ToStart)
					2 => erase_line(self, EraseLineMode.All)
					_ => self
				}
			'L' =>
				if self.cursor.row >= self.scroll_top and self.cursor.row <= self.scroll_bottom {
					count = param_or(params, { index: 0, default: 1 })
					scroll_region_down(self, { top: self.cursor.row, bottom: self.scroll_bottom, count })
				} else {
					self
				}
			'M' =>
				if self.cursor.row >= self.scroll_top and self.cursor.row <= self.scroll_bottom {
					count = param_or(params, { index: 0, default: 1 })
					scroll_region_up(self, { top: self.cursor.row, bottom: self.scroll_bottom, count, policy: ScrollbackPolicy.DiscardEvicted })
				} else {
					self
				}
			'@' => insert_chars_in_row(self, param_or(params, { index: 0, default: 1 }))
			'P' => delete_chars_in_row(self, param_or(params, { index: 0, default: 1 }))
			'S' => scroll_region_up(self, { top: self.scroll_top, bottom: self.scroll_bottom, count: param_or(params, { index: 0, default: 1 }), policy: ScrollbackPolicy.EvictToScrollback })
			'T' => scroll_region_down(self, { top: self.scroll_top, bottom: self.scroll_bottom, count: param_or(params, { index: 0, default: 1 }) })
			'X' => erase_chars_in_row(self, param_or(params, { index: 0, default: 1 }))
			'Z' => advance_tab_backward(self, param_or(params, { index: 0, default: 1 }))
			'b' => {
				max_repeat = U64.min(self.cols.to_u64() * self.rows.to_u64(), 0xffff_ffff).to_u32_wrap()
				repeat_count = clamp_u32(param_or(params, { index: 0, default: 1 }), { min: 1, max: max_repeat })
				var $term = self
				for _ in 0..<repeat_count {
					$term = print_cp($term, $term.last_cp)
				}
				$term
			}
			'c' =>
				if param_raw(params, { index: 0, default: 0 }) == 0 {
					append_reply(self, "\u(001b)[?62;22c".to_utf8())
				} else {
					self
				}
			'd' => {
				row1 = param_or(params, { index: 0, default: 1 })
				next_row = clamp_u32(row1 - 1, { min: 0, max: self.rows - 1 })
				{ ..self, cursor: Cursor.{ row: next_row, col: self.cursor.col, pending_wrap: False } }
			}
			'g' =>
				match param_raw(params, { index: 0, default: 0 }) {
					0 => set_tab_stop(self, { col: self.cursor.col, active: False })
					3 => {
						cols64 = self.cols.to_u64()
						update_cold(self, |c| { ..c, tab_stops: List.repeat(False, cols64) })
					}
					_ => self
				}
			'h' | 'l' => {
				edit_mode = if (final_byte == 'h') Modes.EditMode.Insert else Modes.EditMode.Replace
				var $term = self
				for mode in params {
					if mode == 4 {
						$term = { ..$term, modes: { ..$term.modes, edit_mode } }
					}
				}
				$term
			}
			'm' => { ..self, style: sync_hyperlink_attr(self.style.apply_sgr({ params, subparams }), self.active_link_id) }
			'n' =>
				match param_raw(params, { index: 0, default: 0 }) {
					5 => append_reply(self, "\u(001b)[0n".to_utf8())
					6 => {
						r_str = (self.cursor.row + 1).to_str()
						c_str = (self.cursor.col + 1).to_str()
						append_reply(self, "\u(001b)[${r_str};${c_str}R".to_utf8())
					}
					_ => self
				}
			'r' => {
				t1 = param_or(params, { index: 0, default: 1 })
				b1 = param_or(params, { index: 1, default: self.rows })
				top = clamp_u32(t1 - 1, { min: 0, max: self.rows - 1 })
				bot = clamp_u32(b1 - 1, { min: 0, max: self.rows - 1 })
				if top < bot {
					home_row = match self.modes.origin_mode {
						ScrollRegion => top
						Absolute => 0
					}
					{
						..self,
						scroll_top: top,
						scroll_bottom: bot,
						cursor: Cursor.{ row: home_row, col: 0, pending_wrap: False },
					}
				} else {
					self
				}
			}
			's' => {
				cur = self.cursor
				st = self.style
				update_cold(self, |c| { ..c, saved_cursor: cur, saved_style: st })
			}
			'u' => {
				c = self.cold.unbox()
				{
					..self,
					cursor: Cursor.{
						row: clamp_u32(c.saved_cursor.row, { min: 0, max: self.rows - 1 }),
						col: clamp_u32(c.saved_cursor.col, { min: 0, max: self.cols - 1 }),
						pending_wrap: False,
					},
					style: sync_hyperlink_attr(c.saved_style, self.active_link_id),
				}
			}
			_ => self
		}
	}

apply_esc : Terminal, { intermediate : U8, final_byte : U8 } -> Terminal
apply_esc = |self, { intermediate, final_byte }|
	match intermediate {
		'(' =>
			match final_byte {
				'0' => { ..self, modes: { ..self.modes, g0_charset: Modes.Charset.DecLineDrawing } }
				'B' => { ..self, modes: { ..self.modes, g0_charset: Modes.Charset.Ascii } }
				_ => self
			}
		')' =>
			match final_byte {
				'0' => { ..self, modes: { ..self.modes, g1_charset: Modes.Charset.DecLineDrawing } }
				'B' => { ..self, modes: { ..self.modes, g1_charset: Modes.Charset.Ascii } }
				_ => self
			}
		0 =>
			match final_byte {
				'7' => {
					cur = self.cursor
					st = self.style
					update_cold(self, |c| { ..c, saved_cursor: cur, saved_style: st })
				}
				'8' => {
					c = self.cold.unbox()
					{
						..self,
						cursor: Cursor.{
							row: clamp_u32(c.saved_cursor.row, { min: 0, max: self.rows - 1 }),
							col: clamp_u32(c.saved_cursor.col, { min: 0, max: self.cols - 1 }),
							pending_wrap: False,
						},
						style: sync_hyperlink_attr(c.saved_style, self.active_link_id),
					}
				}
				'D' => line_feed(self)
				'E' => line_feed({ ..self, cursor: { ..self.cursor, col: 0, pending_wrap: False } })
				'H' => set_tab_stop(self, { col: self.cursor.col, active: True })
				'M' => reverse_index(self)
				'c' => self.reset()
				_ => self
			}
		_ => self
	}

apply_osc : Terminal, { payload : List(U8), terminator : Parser.OscTerminator } -> Terminal
apply_osc = |self, { payload, terminator }|
	match payload.split_first(';') {
		Err(NotFound) => self
		Ok({ before, after }) =>
			if before == ['0'] or before == ['2'] {
				match Str.from_utf8(after) {
					Ok(next_title) => update_cold(self, |c| { ..c, title: next_title, title_seq: c.title_seq + 1 })
					Err(_) => self
				}
			} else if before == ['8'] {
				match Hyperlinks.parse_osc8(after) {
					Ignore => self
					Close => {
						..self,
						active_link_id: 0,
						style: sync_hyperlink_attr(self.style, 0),
					}
					Open({ param_id, uri }) => {
						boxed = self.cold
						active_id = self.active_link_id
						parked = { ..self, cold: empty_cold_box }
						c = boxed.unbox()
						hl = c.hyperlinks
						parked_c = { ..c, hyperlinks: Hyperlinks.init }
						opened = hl.open_link({ param_id, uri, active_link_id: active_id })
						hl_norm = opened.hyperlinks.normal_span_count() > 0
						has_links = hl_norm or opened.hyperlinks.alt_span_count() > 0
						has_osc_prune = hl_norm or !parked_c.prompt_marks.is_empty() or !parked_c.pending_marks.is_empty()
						{
							..parked,
							active_link_id: opened.link_id,
							has_links,
							has_osc_prune,
							style: sync_hyperlink_attr(parked.style, opened.link_id),
							cold: Box.box({ ..parked_c, hyperlinks: opened.hyperlinks }),
						}
					}
				}
			} else if before == ['1', '0'] and after == ['?'] {
				append_reply(self, osc_color_reply({ code: before, color: self.cold.unbox().default_fg, terminator }))
			} else if before == ['1', '1'] and after == ['?'] {
				append_reply(self, osc_color_reply({ code: before, color: self.cold.unbox().default_bg, terminator }))
			} else if before == ['5', '2'] {
				match Hyperlinks.parse_osc52(after) {
					Err(Ignored) => self
					Ok(write_item) =>
						update_cold(
							self,
							|c| {
								pending = c.pending_osc52
								parked = { ..c, pending_osc52: [] }
								{ ..parked, pending_osc52: Hyperlinks.enqueue_osc52(pending, write_item) }
							},
						)
				}
			} else if before == ['1', '3', '3'] {
				if self.modes.is_alt_screen() {
					self
				} else {
					match PromptMarks.parse_osc133(after) {
						Err(Ignored) => self
						Ok({ kind, exit }) => {
							mark = PromptMarks.Mark.{
								kind,
								exit,
								row: self.scrollback.evicted() + self.scrollback.len() + self.cursor.row.to_u64(),
								col: self.cursor.col,
							}
							update_cold(
								self,
								|c| {
									pm = c.prompt_marks
									pending = c.pending_marks
									parked = { ..c, prompt_marks: PromptMarks.init, pending_marks: [] }
									{
										..parked,
										prompt_marks: pm.push(mark),
										pending_marks: PromptMarks.push_pending(pending, mark),
									}
								},
							)
						}
					}
				}
			} else {
				self
			}
	}

execute_c0 : Terminal, U8 -> Terminal
execute_c0 = |self, byte|
	match byte {
		7 => update_cold(self, |c| { ..c, bell_seq: c.bell_seq + 1 })
		13 => { ..self, cursor: { ..self.cursor, col: 0, pending_wrap: False } }
		10 | 11 | 12 => line_feed(self)
		8 => {
			next_col = if (self.cursor.col > 0) self.cursor.col - 1 else 0
			{ ..self, cursor: { ..self.cursor, col: next_col, pending_wrap: False } }
		}
		9 => advance_tab_forward(self, 1)
		14 => { ..self, modes: { ..self.modes, active_charset: Modes.CharsetSlot.G1 } }
		15 => { ..self, modes: { ..self.modes, active_charset: Modes.CharsetSlot.G0 } }
		_ => self
	}

apply_action : Terminal, Parser.Action -> Terminal
apply_action = |self, action|
	match action {
		Print(cp) => print_cp(self, cp)
		Execute(byte) => execute_c0(self, byte)
		CsiDispatch(csi) => apply_csi(self, csi)
		EscDispatch(esc) => apply_esc(self, esc)
		OscDispatch(osc) => apply_osc(self, osc)
	}

write_ascii_run : Terminal, { bytes : List(U8), start : U64, run_len : U64 } -> Terminal
write_ascii_run = |self, { bytes, start, run_len }| {
	row_idx = self.cursor.row
	start_col = self.cursor.col
	start_col64 = start_col.to_u64()
	run_len_u32 = run_len.to_u32_wrap()
	end_col = start_col + run_len_u32
	last_col = end_col - 1
	cols = self.cols
	style = self.style
	base_cell = Cell.from_style({ cp: ' ', style, width: 1 })
	written = update_row_at(
		self,
		{
			row_idx,
			update: |{ cells: init_cells, ul_colors: row_uls, wrapped: was_wrapped, wrap_pad: old_pad, .. }| {
				next_pad = if (end_col >= cols) Row.WrapPad.NoPad else old_pad
				prev_was_cont = if !row_uls.is_empty() and start_col > 0 {
					match init_cells.get(start_col64) {
						Ok(prev) => prev.width == 0
						Err(OutOfBounds) => False
					}
				} else {
					False
				}
				var $cells = clear_wide_overlap(init_cells, { col_idx: start_col, bg: style.bg })
				if last_col > start_col {
					$cells = clear_wide_overlap($cells, { col_idx: last_col, bg: style.bg })
				}
				var $k = 0.U64
				while $k < run_len {
					b = bytes.get(start + $k) ?? crash "Terminal.write_ascii_run: byte out of bounds"
					$cells = set_cell_at($cells, { index: start_col64 + $k, cell: { ..base_cell, cp: b.to_u32() } })
					$k = $k + 1
				}
				next_uls = if row_uls.is_empty() {
					row_uls
				} else {
					clear_from = if (prev_was_cont) start_col - 1 else start_col
					Row.clear_ul_range(row_uls, { start_col: clear_from, end_col })
				}
				Row.{ cells: $cells, ul_colors: next_uls, wrapped: was_wrapped, wrap_pad: next_pad, dirty: True }
			},
		},
	)
	last_byte = bytes.get(start + run_len - 1) ?? crash "Terminal.write_ascii_run: last byte out of bounds"
	next_cursor = if end_col < cols {
		Cursor.{ row: row_idx, col: end_col, pending_wrap: False }
	} else {
		Cursor.{ row: row_idx, col: cols - 1, pending_wrap: written.modes.is_auto_wrap() }
	}
	{ ..written, cursor: next_cursor, last_cp: last_byte.to_u32() }
}

can_ascii_fast_path : Terminal, U8 -> Bool
can_ascii_fast_path = |self, byte|
	byte >= 0x20
		and byte < 0x7f
		and !self.cursor.pending_wrap
		and self.modes.edit_mode == Modes.EditMode.Replace
		and (
			match self.modes.active_charset_kind() {
				Ascii => True
				DecLineDrawing => False
			}
		)
		and self.active_link_id == 0
		and !self.has_links
		and self.style.ul_color == Color.Default
		and (
			!self.has_graphemes
				or byte == 0x20
				or match prev_lead_cell(self) {
					Ok({ cell, .. }) => !(cell.is_grapheme() and self.cold.unbox().graphemes.ends_with_zwj(cell.grapheme_id()))
					Err(NoPrevCell) => True
				}
		)

apply_step_result : Terminal, Parser.StepActions -> Terminal
apply_step_result = |self, actions| {
	t0 = match actions {
		ReplaceThen(_) => print_cp(self, 0xfffd)
		None | One(_) => self
	}
	match actions {
		None => t0
		One(action) | ReplaceThen(action) => apply_action(t0, action)
	}
}

visible_rows_for_offset : Terminal, U32 -> { visible_rows : List(Row), effective_offset : U32 }
visible_rows_for_offset = |self, requested_offset|
	if self.modes.is_alt_screen() {
		{ visible_rows: self.grid, effective_offset: 0 }
	} else {
		sb_len = self.scrollback.len().to_u32_wrap()
		eff = U32.min(requested_offset, sb_len)
		if eff == 0 {
			{ visible_rows: self.grid, effective_offset: 0 }
		} else {
			total_sb = self.scrollback.len()
			start_idx = total_sb - eff.to_u64()
			rows64 = self.rows.to_u64()
			var $out = List.with_capacity(rows64)
			for i in 0..<rows64 {
				abs_idx = start_idx + i
				row = if abs_idx < total_sb {
					self.scrollback.get(abs_idx) ?? crash "Terminal.visible_rows_for_offset: scrollback index out of bounds"
				} else {
					self.grid.get(abs_idx - total_sb) ?? crash "Terminal.visible_rows_for_offset: grid index out of bounds"
				}
				$out = $out.append({ ..row, dirty: True })
			}
			{ visible_rows: $out, effective_offset: eff }
		}
	}

row_by_abs_index : Terminal, U64 -> Row
row_by_abs_index = |self, abs_row|
	if self.modes.is_alt_screen() {
		self.grid.get(abs_row) ?? crash "Terminal.row_by_abs_index: alt grid index out of bounds"
	} else {
		sb_len = self.scrollback.len()
		if abs_row < sb_len {
			self.scrollback.get(abs_row) ?? crash "Terminal.row_by_abs_index: scrollback index out of bounds"
		} else {
			self.grid.get(abs_row - sb_len) ?? crash "Terminal.row_by_abs_index: normal grid index out of bounds"
		}
	}

Terminal :: {
	cols : U32,
	rows : U32,
	scrollback_cap : U32,
	grid : List(Row),
	scrollback : Scrollback,
	cursor : Cursor,
	style : Style,
	modes : Modes,
	scroll_top : U32,
	scroll_bottom : U32,
	last_cp : U32,
	active_link_id : U16,
	has_links : Bool,
	has_graphemes : Bool,
	has_osc_prune : Bool,
	parser_pending : Bool,
	full_dirty : Bool,
	cold : Box(ColdState),
}.{
	init : { cols : U32, rows : U32, scrollback_cap : U32 } -> Terminal
	init = |{ cols: raw_cols, rows: raw_rows, scrollback_cap }| {
		clamped_cols = clamp_u32(raw_cols, { min: 1, max: max_cols })
		clamped_rows = clamp_u32(raw_rows, { min: 2, max: max_rows })
		cold = {
			..empty_cold,
			tab_stops: default_tab_stops(clamped_cols),
			saved_normal_cols: clamped_cols,
			saved_normal_rows: clamped_rows,
		}
		Terminal.{
			cols: clamped_cols,
			rows: clamped_rows,
			scrollback_cap,
			grid: List.repeat(Row.blank(clamped_cols), clamped_rows.to_u64()),
			scrollback: Scrollback.init(scrollback_cap.to_u64()),
			cursor: Cursor.origin,
			style: Style.default,
			modes: Modes.default,
			scroll_top: 0,
			scroll_bottom: clamped_rows - 1,
			last_cp: ' ',
			active_link_id: 0,
			has_links: False,
			has_graphemes: False,
			has_osc_prune: False,
			parser_pending: False,
			full_dirty: True,
			cold: Box.box(cold),
		}
	}

	cols : Terminal -> U32
	cols = |self| self.cols

	rows : Terminal -> U32
	rows = |self| self.rows

	cursor : Terminal -> Cursor
	cursor = |self| self.cursor

	modes : Terminal -> Modes
	modes = |self| self.modes

	title : Terminal -> Str
	title = |self| self.cold.unbox().title

	title_seq : Terminal -> U32
	title_seq = |self| self.cold.unbox().title_seq

	bell_seq : Terminal -> U32
	bell_seq = |self| self.cold.unbox().bell_seq

	scrollback_len : Terminal -> U64
	scrollback_len = |self| self.scrollback.len()

	evicted_count : Terminal -> U32
	evicted_count = |self| self.scrollback.evicted_u32()

	grid_len : Terminal -> U64
	grid_len = |self| self.grid.len()

	reset : Terminal -> Terminal
	reset = |self| {
		old = self.cold.unbox()
		fresh = Terminal.init({ cols: self.cols, rows: self.rows, scrollback_cap: self.scrollback_cap })
		update_cold(fresh, |c| { ..c, default_fg: old.default_fg, default_bg: old.default_bg })
	}

	set_default_colors : Terminal, { fg_r : U8, fg_g : U8, fg_b : U8, bg_r : U8, bg_g : U8, bg_b : U8 } -> Terminal
	set_default_colors = |self, { fg_r, fg_g, fg_b, bg_r, bg_g, bg_b }|
		update_cold(
			self,
			|c| {
				..c,
				default_fg: RgbColor.{ r: fg_r, g: fg_g, b: fg_b },
				default_bg: RgbColor.{ r: bg_r, g: bg_g, b: bg_b },
			},
		)

	write : Terminal, List(U8) -> Terminal
	write = |self, bytes| {
		len = bytes.len()
		init_state = if self.parser_pending {
			boxed = self.cold
			parked = { ..self, cold: empty_cold_box, parser_pending: False }
			c = boxed.unbox()
			p = c.parser
			{ parser: p, term: { ..parked, cold: Box.box({ ..c, parser: Parser.init }) } }
		} else {
			{ parser: Parser.init, term: self }
		}
		var $parser = init_state.parser
		var $term = init_state.term
		var $i = 0.U64
		while $i < len {
			byte = bytes.get($i) ?? crash "Terminal.write: byte out of bounds"
			var $handled = False
			if $parser.is_ground() {
				if can_ascii_fast_path($term, byte) {
					avail = ($term.cols - $term.cursor.col).to_u64()
					max_end = U64.min(len, $i + avail)
					var $end = $i + 1
					while $end < max_end {
						nb = bytes.get($end) ?? crash "Terminal.write: lookahead out of bounds"
						if nb >= 0x20 and nb < 0x7f {
							$end = $end + 1
						} else {
							break
						}
					}
					$term = write_ascii_run($term, { bytes, start: $i, run_len: $end - $i })
					$i = $end
					$handled = True
				} else if byte == 0x0d or byte == 0x0a {
					cr = byte == 0x0d
					has_lf = !cr or ($i + 1 < len and (bytes.get($i + 1) ?? 0) == 0x0a)
					t_cr = if (cr) { ..$term, cursor: { ..$term.cursor, col: 0, pending_wrap: False } } else $term
					$term = if (has_lf) line_feed(t_cr) else t_cr
					$i = $i + (if (cr and has_lf) 2 else 1)
					$handled = True
				} else if byte == 0x1b and $i + 1 < len and (bytes.get($i + 1) ?? 0) == '[' {
					match Style.try_parse_fast_sgr({ style: $term.style, bytes, start: $i + 2, len }) {
						Ok({ style: next_style, next_i }) => {
							synced = if ($term.active_link_id == 0) next_style else sync_hyperlink_attr(next_style, $term.active_link_id)
							$term = { ..$term, style: synced }
							$i = next_i
							$handled = True
						}
						Err(Fallback) => {}
					}
				}
			}
			if !$handled {
				{ parser: next_parser, actions } = Parser.step($parser, byte)
				$parser = next_parser
				$term = apply_step_result($term, actions)
				$i = $i + 1
			}
		}
		if $parser.is_ground() {
			$term
		} else {
			saved_parser = $parser
			with_p = update_cold($term, |c| { ..c, parser: saved_parser })
			{ ..with_p, parser_pending: True }
		}
	}

	cell_at : Terminal, { row : U32, col : U32 } -> Try(Cell, [OutOfBounds])
	cell_at = |self, { row, col }| {
		target_row = self.grid.get(row.to_u64())?
		target_cell = target_row.cells.get(col.to_u64())?
		Ok(target_cell)
	}

	encode_key : Terminal, { key : Str, mods : U8 } -> List(U8)
	encode_key = |self, { key, mods }| KeyEncoder.encode_key({ key, mods, modes: self.modes, kb_proto: self.cold.unbox().kb_proto })

	encode_paste : Terminal, List(U8) -> List(U8)
	encode_paste = |self, bytes| KeyEncoder.encode_paste({ bytes, modes: self.modes })

	encode_wheel : Terminal, { delta : I32, col : U32, row : U32 } -> List(U8)
	encode_wheel = |self, { delta, col, row }| KeyEncoder.encode_wheel({ delta, col, row, modes: self.modes })

	encode_mouse : Terminal, { button : U8, col : U32, row : U32, event_kind : KeyEncoder.MouseEventKind, mods : U8 } -> List(U8)
	encode_mouse = |self, { button, col, row, event_kind, mods }|
		KeyEncoder.encode_mouse({ button, col, row, event_kind, mods, modes: self.modes })

	take_replies : Terminal -> { terminal : Terminal, replies : List(U8) }
	take_replies = |self|
		if self.cold.unbox().pending_replies.is_empty() {
			{ terminal: self, replies: [] }
		} else {
			boxed = self.cold
			parked = { ..self, cold: empty_cold_box }
			c = boxed.unbox()
			replies = c.pending_replies
			{ terminal: { ..parked, cold: Box.box({ ..c, pending_replies: [] }) }, replies }
		}

	title_bytes : Terminal -> List(U8)
	title_bytes = |self| self.cold.unbox().title.to_utf8()

	hyperlink_at : Terminal, { abs_row : U32, col : U32 } -> List(U8)
	hyperlink_at = |self, { abs_row, col }|
		if !self.has_links {
			[]
		} else {
			total_rows = if (self.modes.is_alt_screen()) self.rows.to_u64() else self.scrollback.len() + self.rows.to_u64()
			abs_row64 = abs_row.to_u64()
			if abs_row64 >= total_rows or col >= self.cols {
				[]
			} else {
				row = row_by_abs_index(self, abs_row64)
				has_flag = match row.cells.get(col.to_u64()) {
					Ok(cell) => U16.bitwise_and(cell.attrs, Hyperlinks.attr_bit) != 0
					Err(OutOfBounds) => False
				}
				if !has_flag {
					[]
				} else {
					lookup_row = if (self.modes.is_alt_screen()) abs_row64 else self.scrollback.evicted() + abs_row64
					self.cold.unbox().hyperlinks.lookup_bytes({ screen: self.modes.screen, abs_row: lookup_row, col })
				}
			}
		}

	take_osc52 : Terminal -> { terminal : Terminal, bytes : List(U8) }
	take_osc52 = |self|
		if self.cold.unbox().pending_osc52.is_empty() {
			{ terminal: self, bytes: [0, 0, 0, 0] }
		} else {
			boxed = self.cold
			parked = { ..self, cold: empty_cold_box }
			c = boxed.unbox()
			writes = c.pending_osc52
			{ terminal: { ..parked, cold: Box.box({ ..c, pending_osc52: [] }) }, bytes: Hyperlinks.encode_osc52_writes(writes) }
		}

	prompt_marks_bytes : Terminal -> List(U8)
	prompt_marks_bytes = |self| self.cold.unbox().prompt_marks.encode_bytes()

	take_prompt_marks : Terminal -> { terminal : Terminal, bytes : List(U8) }
	take_prompt_marks = |self|
		if !self.has_osc_prune {
			{ terminal: self, bytes: [0, 0, 0, 0] }
		} else if self.cold.unbox().pending_marks.is_empty() {
			{ terminal: self, bytes: [0, 0, 0, 0] }
		} else {
			boxed = self.cold
			parked = { ..self, cold: empty_cold_box }
			c = boxed.unbox()
			pending = c.pending_marks
			next_c = { ..c, pending_marks: [] }
			has_osc_prune = next_c.hyperlinks.normal_span_count() > 0 or !next_c.prompt_marks.is_empty()
			{ terminal: { ..parked, has_osc_prune, cold: Box.box(next_c) }, bytes: PromptMarks.encode_list(pending) }
		}

	resize : Terminal, { cols : U32, rows : U32 } -> Terminal
	resize = |self, { cols: raw_cols, rows: raw_rows }| {
		next_cols = clamp_u32(raw_cols, { min: 1, max: max_cols })
		next_rows = clamp_u32(raw_rows, { min: 2, max: max_rows })
		if next_cols == self.cols and next_rows == self.rows {
			self
		} else if self.modes.is_alt_screen() {
			next_alt = Reflow.resize_alt(self.grid, { cols: next_cols, rows: next_rows })
			clamped_row = clamp_u32(self.cursor.row, { min: 0, max: next_rows - 1 })
			clamped_col = clamp_u32(self.cursor.col, { min: 0, max: next_cols - 1 })
			active_link_id = self.active_link_id
			with_cold = update_cold(
				{ ..self, grid: next_alt },
				|c| {
					hl = c.hyperlinks
					stops = c.tab_stops
					parked_c = { ..c, hyperlinks: Hyperlinks.init, tab_stops: [] }
					{
						..parked_c,
						tab_stops: resize_tab_stops(stops, next_cols),
						hyperlinks: hl.resize_alt({ rows: next_rows, cols: next_cols, active_link_id }),
						saved_cursor: Cursor.{
							row: clamp_u32(parked_c.saved_cursor.row, { min: 0, max: next_rows - 1 }),
							col: clamp_u32(parked_c.saved_cursor.col, { min: 0, max: next_cols - 1 }),
							pending_wrap: False,
						},
					}
				},
			)
			{
				..with_cold,
				cols: next_cols,
				rows: next_rows,
				cursor: Cursor.{ row: clamped_row, col: clamped_col, pending_wrap: False },
				scroll_top: 0,
				scroll_bottom: next_rows - 1,
				full_dirty: True,
			}
		} else {
			sb = self.scrollback
			grid = self.grid
			parked = { ..self, scrollback: Scrollback.init(0), grid: [] }
			res = Reflow.reflow_normal({
				scrollback: sb,
				grid,
				next_cols,
				next_rows,
				scrollback_cap: parked.scrollback_cap,
				cursor: parked.cursor,
			})
			with_cold = update_cold(
				parked,
				|c| {
					stops = c.tab_stops
					parked_c = { ..c, tab_stops: [] }
					{
						..parked_c,
						tab_stops: resize_tab_stops(stops, next_cols),
						saved_cursor: Cursor.{
							row: clamp_u32(parked_c.saved_cursor.row, { min: 0, max: next_rows - 1 }),
							col: clamp_u32(parked_c.saved_cursor.col, { min: 0, max: next_cols - 1 }),
							pending_wrap: False,
						},
					}
				},
			)
			resized = {
				..with_cold,
				cols: next_cols,
				rows: next_rows,
				scrollback: res.scrollback,
				grid: res.grid,
				cursor: res.cursor,
				scroll_top: 0,
				scroll_bottom: next_rows - 1,
				full_dirty: True,
			}
			prune_osc_state(resized, res.scrollback.evicted())
		}
	}

	extract_text : Terminal, { start_row : U32, start_col : U32, end_row : U32, end_col : U32 } -> List(U8)
	extract_text = |self, { start_row: raw_sr, start_col: raw_sc, end_row: raw_er, end_col: raw_ec }| {
		total_rows = if (self.modes.is_alt_screen()) self.rows.to_u64() else self.scrollback.len() + self.rows.to_u64()
		if total_rows == 0 {
			[]
		} else {
			max_r = (total_rows - 1).to_u32_wrap()
			max_c = self.cols - 1
			sr0 = clamp_u32(raw_sr, { min: 0, max: max_r })
			sc0 = clamp_u32(raw_sc, { min: 0, max: max_c })
			er0 = clamp_u32(raw_er, { min: 0, max: max_r })
			ec0 = clamp_u32(raw_ec, { min: 0, max: max_c })
			swapped = sr0 > er0 or (sr0 == er0 and sc0 > ec0)
			sr = if (swapped) er0 else sr0
			sc = if (swapped) ec0 else sc0
			er = if (swapped) sr0 else er0
			ec = if (swapped) sc0 else ec0

			var $out = []
			for r in sr..=er {
				row = row_by_abs_index(self, r.to_u64())
				col_start = if (r == sr) sc else 0
				raw_col_end = if (r == er) ec else max_c
				has_wide_pad = row.wrapped and row.wrap_pad == Row.WrapPad.WideCharPad and max_c > 0
				eff_end = if (has_wide_pad and raw_col_end == max_c) max_c - 1 else raw_col_end
				row_len = row.cells.len().to_u32_wrap()
				if eff_end >= col_start and col_start < row_len {
					scan_end = U32.min(eff_end, row_len - 1)
					if !row.wrapped or r == er {
						var $trimmed = col_start
						for scan in col_start..=scan_end {
							cell = row.cells.get(scan.to_u64()) ?? crash "Terminal.extract_text: trim scan index out of bounds"
							if cell.cp != ' ' or cell.width == 0 {
								$trimmed = scan + 1
							}
						}
						if $trimmed > col_start {
							for c in col_start..<$trimmed {
								cell = row.cells.get(c.to_u64()) ?? crash "Terminal.extract_text: trimmed cell index out of bounds"
								if cell.width > 0 {
									gid = cell.grapheme_id()
									$out = if gid == 0 {
										Codepoint.append_utf8($out, cell.cp)
									} else {
										self.cold.unbox().graphemes.append_utf8({ buf: $out, id: gid, fallback_cp: cell.cp })
									}
								}
							}
						}
					} else {
						for c in col_start..=scan_end {
							cell = row.cells.get(c.to_u64()) ?? crash "Terminal.extract_text: wrapped cell index out of bounds"
							if cell.width > 0 {
								gid = cell.grapheme_id()
								$out = if gid == 0 {
									Codepoint.append_utf8($out, cell.cp)
								} else {
									self.cold.unbox().graphemes.append_utf8({ buf: $out, id: gid, fallback_cp: cell.cp })
								}
							}
						}
					}
				}
				if r < er and !row.wrapped {
					$out = $out.append(10)
				}
			}
			$out
		}
	}

	find_text : Terminal, { query : List(U8), case_sensitive : Bool, max_matches : U32 } -> List(U8)
	find_text = |self, { query, case_sensitive, max_matches }|
		Search.find_bytes({
			scrollback: self.scrollback,
			grid: self.grid,
			alt_screen: self.modes.is_alt_screen(),
			cols: self.cols,
			graphemes: self.cold.unbox().graphemes,
			query,
			case_sensitive,
			max_matches,
		})

	render_words : Terminal, { scroll_offset : U32, mode : FrameCodec.RenderMode } -> { terminal : Terminal, words : List(U64) }
	render_words = |self, { scroll_offset, mode }| {
		cold = self.cold.unbox()
		view = visible_rows_for_offset(self, scroll_offset)
		emit_mode = if mode == FrameCodec.RenderMode.FullFrame or self.full_dirty or view.effective_offset > 0 {
			FrameCodec.RenderMode.FullFrame
		} else {
			FrameCodec.RenderMode.DirtyOnly
		}
		words = FrameCodec.encode_frame_words({
			cols: self.cols,
			rows: self.rows,
			cursor: self.cursor,
			modes: self.modes,
			visible_rows: view.visible_rows,
			graphemes: cold.graphemes,
			scrollback_len: self.scrollback.len().to_u32_wrap(),
			scroll_offset: view.effective_offset,
			title_seq: cold.title_seq,
			bell_seq: cold.bell_seq,
			evicted_count: self.scrollback.evicted_u32(),
			mode: emit_mode,
		})
		next_term = if view.effective_offset == 0 {
			var $grid = self.grid
			parked = { ..self, grid: [], full_dirty: False }
			grid_n = $grid.len()
			var $r = 0.U64
			while $r < grid_n {
				row = $grid.get($r) ?? crash "Terminal.render: row index out of bounds"
				if row.dirty {
					$grid = set_row_at($grid, { index: $r, row: { ..row, dirty: False } })
				}
				$r = $r + 1
			}
			{ ..parked, grid: $grid }
		} else {
			self
		}
		{ terminal: next_term, words }
	}

	render : Terminal, { scroll_offset : U32, mode : FrameCodec.RenderMode } -> { terminal : Terminal, frame : List(U8) }
	render = |self, opts| {
		res = self.render_words(opts)
		{ terminal: res.terminal, frame: FrameCodec.unpack_words(res.words) }
	}
}

## Printing ASCII with CRLF writes cells and advances cursor to row 1, col 2.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 100 }).write("Hi\r\nOK".to_utf8())
	c00 = t.cell_at({ row: 0, col: 0 })?
	c01 = t.cell_at({ row: 0, col: 1 })?
	c10 = t.cell_at({ row: 1, col: 0 })?
	c11 = t.cell_at({ row: 1, col: 1 })?
	c00.cp == 'H'
		and c01.cp == 'i'
		and c10.cp == 'O'
		and c11.cp == 'K'
		and t.cursor().row == 1
		and t.cursor().col == 2
}

## SGR 31;44 applies indexed foreground 1 and background 4 to subsequent cells.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 100 }).write("\u(001b)[31;44mA".to_utf8())
	c = t.cell_at({ row: 0, col: 0 })?
	c.cp == 'A' and c.fg == Color.Indexed(1) and c.bg == Color.Indexed(4)
}

## Multi-byte UTF-8 decodes to codepoint U+00E9 and advances cursor by one column.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 100 }).write("é".to_utf8())
	c = t.cell_at({ row: 0, col: 0 })?
	c.cp == 233 and t.cursor().col == 1
}

## FullFrame render emits the 44-byte header plus encoded row payloads.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 100 }).write("A".to_utf8())
	rendered = t.render({ scroll_offset: 0, mode: FrameCodec.RenderMode.FullFrame })
	rendered.frame.len() > 44
}

## cell_at returns Err(OutOfBounds) at or past rows or cols boundaries.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 100 })
	t.cell_at({ row: 4, col: 0 }) == Err(OutOfBounds) and t.cell_at({ row: 0, col: 10 }) == Err(OutOfBounds)
}

## Terminal.init clamps cols to 1..=1024 and rows to 2..=512.
expect [
	(0.U32, 0.U32, 1.U32, 2.U32),
	(1.U32, 1.U32, 1.U32, 2.U32),
	(800.U32, 24.U32, 800.U32, 24.U32),
	(1024.U32, 512.U32, 1024.U32, 512.U32),
	(1025.U32, 513.U32, 1024.U32, 512.U32),
	(0xffff_ffff.U32, 0xffff_ffff.U32, 1024.U32, 512.U32),
].all(
	|(rc, rr, ec, er)| {
		t = Terminal.init({ cols: rc, rows: rr, scrollback_cap: 0 })
		t.cols() == ec and t.rows() == er and t.grid_len() == er.to_u64()
	},
)

## Terminal.resize clamps cols to 1..=1024 and rows to 2..=512 on normal and alt screens.
expect {
	base = Terminal.init({ cols: 4, rows: 3, scrollback_cap: 10 }).write("ok".to_utf8())
	alt_base = base.write("\u(001b)[?1049hALT".to_utf8())
	cases = [
		(0.U32, 1.U32, 1.U32, 2.U32),
		(1025.U32, 513.U32, 1024.U32, 512.U32),
		(0xffff_ffff.U32, 0xffff_ffff.U32, 1024.U32, 512.U32),
	]
	cases.all(
		|(rc, rr, ec, er)| {
			norm = base.resize({ cols: rc, rows: rr })
			alt = alt_base.resize({ cols: rc, rows: rr })
			norm.cols() == ec
				and norm.rows() == er
				and norm.grid_len() == er.to_u64()
				and alt.cols() == ec
				and alt.rows() == er
				and alt.grid_len() == er.to_u64()
		},
	)
}

## REP (CSI b) clamps excessive repeat counts to cols * rows without U32 overflow.
expect {
	t = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 50 }).write("A\u(001b)[999999b".to_utf8())
	c30 = t.cell_at({ row: 3, col: 0 })?
	c31 = t.cell_at({ row: 3, col: 1 })?
	t.scrollback_len() == 1 and t.cursor().row == 3 and t.cursor().col == 1 and c30.cp == 'A' and c31.cp == ' '
}

## Full-height normal scroll via LF, VT, FF, IND, NEL, wrap, and CSI S pushes to scrollback.
expect {
	base = Terminal.init({ cols: 4, rows: 3, scrollback_cap: 50 })
		.write("L1\r\nL2\r\nL3".to_utf8())
	t_lf = base.write("\n".to_utf8())
	t_vt = base.write("\u(000b)".to_utf8())
	t_ff = base.write("\u(000c)".to_utf8())
	t_ind = base.write("\u(001b)D".to_utf8())
	t_nel = base.write("\u(001b)E".to_utf8())
	t_wrap = base.write("XY!".to_utf8())
	t_su = base.write("\u(001b)[2S".to_utf8())
	base.scrollback_len() == 0
		and t_lf.scrollback_len() == 1
		and t_vt.scrollback_len() == 1
		and t_ff.scrollback_len() == 1
		and t_ind.scrollback_len() == 1
		and t_nel.scrollback_len() == 1
		and t_wrap.scrollback_len() == 1
		and t_su.scrollback_len() == 2
}

## Partial top scroll region excludes LF, IND, NEL, auto-wrap, and CSI S from scrollback.
expect {
	base = Terminal.init({ cols: 4, rows: 5, scrollback_cap: 50 })
		.write("R0\r\nR1\r\nR2\r\nR3\r\nR4\u(001b)[1;3r\u(001b)[3;1H".to_utf8())
	t_lf = base.write("\n".to_utf8())
	t_ind = base.write("\u(001b)D".to_utf8())
	t_nel = base.write("\u(001b)E".to_utf8())
	t_wrap = base.write("ABCDE".to_utf8())
	t_su = base.write("\u(001b)[2S".to_utf8())
	r0 = t_lf.cell_at({ row: 0, col: 1 })?
	r3 = t_lf.cell_at({ row: 3, col: 1 })?
	r4 = t_lf.cell_at({ row: 4, col: 1 })?
	t_lf.scrollback_len() == 0
		and t_ind.scrollback_len() == 0
		and t_nel.scrollback_len() == 0
		and t_wrap.scrollback_len() == 0
		and t_su.scrollback_len() == 0
		and r0.cp == '1'
		and r3.cp == '3'
		and r4.cp == '4'
}

## Partial bottom and middle scroll regions exclude LF and CSI S from scrollback.
expect {
	base = Terminal.init({ cols: 4, rows: 5, scrollback_cap: 50 })
		.write("R0\r\nR1\r\nR2\r\nR3\r\nR4".to_utf8())
	t_bot = base.write("\u(001b)[2;5r\u(001b)[5;1H\n\u(001b)[2S".to_utf8())
	t_mid = base.write("\u(001b)[2;4r\u(001b)[4;1H\n\u(001b)[2S".to_utf8())
	r0_bot = t_bot.cell_at({ row: 0, col: 1 })?
	r0_mid = t_mid.cell_at({ row: 0, col: 1 })?
	r4_mid = t_mid.cell_at({ row: 4, col: 1 })?
	t_bot.scrollback_len() == 0
		and t_mid.scrollback_len() == 0
		and r0_bot.cp == '0'
		and r0_mid.cp == '0'
		and r4_mid.cp == '4'
}

## Delete line (CSI M) on full-height normal screen never appends to scrollback.
expect {
	base = Terminal.init({ cols: 4, rows: 4, scrollback_cap: 50 })
		.write("A0\r\nA1\r\nA2\r\nA3".to_utf8())
	after_dl = base.write("\u(001b)[1;1H\u(001b)[2M".to_utf8())
	r0 = after_dl.cell_at({ row: 0, col: 1 })?
	r1 = after_dl.cell_at({ row: 1, col: 1 })?
	r2 = after_dl.cell_at({ row: 2, col: 0 })?
	after_dl.scrollback_len() == 0 and r0.cp == '2' and r1.cp == '3' and r2.cp == ' '
}

## Alt screen and zero scrollback_cap never append to scrollback on LF or CSI S.
expect {
	alt = Terminal.init({ cols: 4, rows: 3, scrollback_cap: 50 })
		.write("\u(001b)[?1049hA\r\nB\r\nC\r\nD\u(001b)[2S".to_utf8())
	zero_cap = Terminal.init({ cols: 4, rows: 3, scrollback_cap: 0 })
		.write("A\r\nB\r\nC\r\nD\u(001b)[2S".to_utf8())
	alt.scrollback_len() == 0 and zero_cap.scrollback_len() == 0
}

## OSC 10/11 queries reply with 16-bit rgb hex using the request terminator and survive reset.
expect {
	t0 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 10 })
		.set_default_colors({ fg_r: 0x12, fg_g: 0xab, fg_b: 0x00, bg_r: 0xff, bg_g: 0x0e, bg_b: 0x55 })
		.reset()
		.write("\u(001b)]10;?\u(0007)\u(001b)]11;?\u(001b)\\".to_utf8())
	taken = t0.take_replies()
	taken.replies == "\u(001b)]10;rgb:1212/abab/0000\u(0007)\u(001b)]11;rgb:ffff/0e0e/5555\u(001b)\\".to_utf8()
}

## DECRQM reports set (1), reset (2), and unrecognized (0) for private and ANSI modes.
expect {
	t0 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 10 })
		.write("\u(001b)[?1h\u(001b)[4h\u(001b)[?1$p\u(001b)[?1004$p\u(001b)[?2004$p\u(001b)[?2026$p\u(001b)[?9999$p\u(001b)[4$p\u(001b)[99$p".to_utf8())
	taken = t0.take_replies()
	taken.replies == "\u(001b)[?1;1$y\u(001b)[?1004;2$y\u(001b)[?2004;2$y\u(001b)[?2026;2$y\u(001b)[?9999;0$y\u(001b)[4;1$y\u(001b)[99;0$y".to_utf8()
}

expect {
	t0 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 10 })
	t_on = t0.write("\u(001b)[?2026h\u(001b)[?1004h".to_utf8())
	t_inter = t_on.write("\u(001b)[?2026$l\u(001b)[?1004$l".to_utf8())
	q_on = t_inter.write("\u(001b)[?2026$p\u(001b)[?1004$p".to_utf8()).take_replies()
	t_off = t_on.write("\u(001b)[?2026l\u(001b)[?1004l".to_utf8())
	q_off = t_off.write("\u(001b)[?2026$p\u(001b)[?1004$p".to_utf8()).take_replies()
	t_reset = t_on.reset()
	t_ris = t_on.write("\u(001b)c".to_utf8())
	t0.modes().sync_output == Modes.SyncOutput.Immediate
		and t0.modes().focus_reporting == Modes.FocusReporting.Disabled
		and t_on.modes().sync_output == Modes.SyncOutput.Synchronized
		and t_on.modes().focus_reporting == Modes.FocusReporting.Enabled
		and t_inter.modes().sync_output == Modes.SyncOutput.Synchronized
		and t_inter.modes().focus_reporting == Modes.FocusReporting.Enabled
		and q_on.replies == "\u(001b)[?2026;1$y\u(001b)[?1004;1$y".to_utf8()
		and t_off.modes().sync_output == Modes.SyncOutput.Immediate
		and t_off.modes().focus_reporting == Modes.FocusReporting.Disabled
		and q_off.replies == "\u(001b)[?2026;2$y\u(001b)[?1004;2$y".to_utf8()
		and t_reset.modes().sync_output == Modes.SyncOutput.Immediate
		and t_reset.modes().focus_reporting == Modes.FocusReporting.Disabled
		and t_ris.modes().sync_output == Modes.SyncOutput.Immediate
		and t_ris.modes().focus_reporting == Modes.FocusReporting.Disabled
}

expect {
	t0 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 10 })
	t_osc = t0.write("\u(001b)]0;T0\u(0007)\u(001b)]2;T2\u(0007)\u(001b)]10;?\u(0007)".to_utf8())
	t_bel = t_osc.write("\u(0007)A\u(0007)\u(001b)[3\u(0007)1m".to_utf8())
	rendered = t_bel.render({ scroll_offset: 0, mode: FrameCodec.RenderMode.DirtyOnly })
	t_reset = t_bel.reset()
	t_ris = t_bel.write("\u(001b)c".to_utf8())
	t0.bell_seq() == 0
		and t_osc.bell_seq() == 0
		and t_osc.title_seq() == 2
		and t_bel.bell_seq() == 3
		and rendered.frame.get(36) == Ok(3)
		and rendered.frame.get(37) == Ok(0)
		and rendered.frame.get(40) == Ok(0)
		and t_reset.bell_seq() == 0
		and t_ris.bell_seq() == 0
}

## Terminal.evicted_count advances monotonically on overwrite, CSI 3 J, and reflow overflow, ignoring alt CSI 3 J.
expect {
	t0 = Terminal.init({ cols: 8, rows: 2, scrollback_cap: 3 })
		.write("L0\r\nL1\r\nL2\r\nL3\r\nL4\r\nL5\r\nL6".to_utf8())
	t_alt_clear = t0.write("\u(001b)[?1049hALT\u(001b)[3J\u(001b)[?1049l".to_utf8())
	t_clear = t_alt_clear.write("\u(001b)[3J".to_utf8())
	t_reflow = Terminal.init({ cols: 8, rows: 2, scrollback_cap: 3 })
		.write("ABCDEF\r\nGHIJKL\r\nMNOPQR\r\nSTUVWX\r\nYZ0123".to_utf8())
		.resize({ cols: 3, rows: 2 })
	t_zero = Terminal.init({ cols: 8, rows: 3, scrollback_cap: 0 })
		.write("A\r\nB\r\nC\r\nD\r\nE".to_utf8())
		.resize({ cols: 4, rows: 2 })
	t0.scrollback_len() == 3
		and t0.evicted_count() == 2
		and t_alt_clear.scrollback_len() == 3
		and t_alt_clear.evicted_count() == 2
		and t_clear.scrollback_len() == 0
		and t_clear.evicted_count() == 5
		and t_clear.reset().evicted_count() == 0
		and t_reflow.scrollback_len() == 3
		and t_reflow.evicted_count() == 5
		and t_zero.scrollback_len() == 0
		and t_zero.evicted_count() == 0
}

## Wide CJK wrap padding omits synthetic trailing blank on odd-width reflow and extract_text while keeping literal spaces.
expect {
	t_direct = Terminal.init({ cols: 5, rows: 3, scrollback_cap: 10 }).write("中界日本".to_utf8())
	t_reflow = Terminal.init({ cols: 10, rows: 3, scrollback_cap: 10 })
		.write("中界日本".to_utf8())
		.resize({ cols: 5, rows: 3 })
	t_widened = t_reflow.resize({ cols: 10, rows: 3 })
	t_spaced = Terminal.init({ cols: 10, rows: 3, scrollback_cap: 10 })
		.write("中界 日本".to_utf8())
		.resize({ cols: 5, rows: 3 })
		.resize({ cols: 10, rows: 3 })
	t_overwritten = t_direct.write("\u(001b)[1;5HX".to_utf8())
	t_direct.extract_text({ start_row: 0, start_col: 0, end_row: 1, end_col: 4 }) == "中界日本".to_utf8()
		and t_reflow.extract_text({ start_row: 0, start_col: 0, end_row: 1, end_col: 4 }) == "中界日本".to_utf8()
		and t_widened.extract_text({ start_row: 0, start_col: 0, end_row: 0, end_col: 9 }) == "中界日本".to_utf8()
		and t_spaced.extract_text({ start_row: 0, start_col: 0, end_row: 0, end_col: 9 }) == "中界 日本".to_utf8()
		and t_overwritten.extract_text({ start_row: 0, start_col: 0, end_row: 1, end_col: 4 }) == "中界X日本".to_utf8()
}

expect {
	t0 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 10 })
		.write("\u(001b)[?u\u(001b)[>1u\u(001b)[?u\u(001b)[=8;2u\u(001b)[?u\u(001b)[?1049h\u(001b)[?u\u(001b)[>4u\u(001b)[?u\u(001b)[?1049l\u(001b)[?u\u(001b)[<1u\u(001b)[?u".to_utf8())
	t0.take_replies().replies
		== "\u(001b)[?0u\u(001b)[?1u\u(001b)[?9u\u(001b)[?0u\u(001b)[?4u\u(001b)[?9u\u(001b)[?0u".to_utf8()
}

expect {
	t0 = Terminal.init({ cols: 10, rows: 4, scrollback_cap: 10 })
		.write("\u(001b)[?4m\u(001b)[>4;2m\u(001b)[?4m\u(001b)[>4;9m\u(001b)[?4m".to_utf8())
	t1 = t0.write("\u(001b)[>1u".to_utf8())
	t2 = t1.reset().write("\u(001b)[?u\u(001b)[?4m".to_utf8())
	t0.take_replies().replies == "\u(001b)[>4;0m\u(001b)[>4;2m\u(001b)[>4;2m".to_utf8()
		and t0.encode_key({ key: "i", mods: 4 }) == "\u(001b)[27;5;105~".to_utf8()
		and t1.encode_key({ key: "i", mods: 4 }) == "\u(001b)[105;5u".to_utf8()
		and t2.take_replies().replies == "\u(001b)[?0u\u(001b)[>4;0m".to_utf8()
}

expect {
	t = Terminal.init({ cols: 10, rows: 3, scrollback_cap: 10 })
		.write("e\u(0301)\u(1f468)\u(200d)\u(1f4bb)\u(1f44b)\u(1f3fd) \u(0301)".to_utf8())
	t_reflow = t.resize({ cols: 5, rows: 3 }).resize({ cols: 10, rows: 3 })
	c0 = t.cell_at({ row: 0, col: 0 })?
	c1 = t.cell_at({ row: 0, col: 1 })?
	c2 = t.cell_at({ row: 0, col: 2 })?
	c0.is_grapheme()
		and c1.width == 2
		and c1.is_grapheme()
		and c2.width == 0
		and !c2.is_grapheme()
		and t.extract_text({ start_row: 0, start_col: 0, end_row: 0, end_col: 9 }) == "e\u(0301)\u(1f468)\u(200d)\u(1f4bb)\u(1f44b)\u(1f3fd) \u(0301)".to_utf8()
		and t_reflow.extract_text({ start_row: 0, start_col: 0, end_row: 0, end_col: 9 }) == "e\u(0301)\u(1f468)\u(200d)\u(1f4bb)\u(1f44b)\u(1f3fd) \u(0301)".to_utf8()
}

expect {
	t0 = Terminal.init({ cols: 20, rows: 4, scrollback_cap: 10 })
		.write("\u(001b)[3g\u(001b)[1;4H\u(001b)H\u(001b)[1;12H\u(001b)H\r\t".to_utf8())
	t1 = t0.write("\u(001b)[I".to_utf8())
	t2 = t1.write("\u(001b)[2Z".to_utf8())
	t3 = t1.write("\u(001b)[0g\r\u(001b)[2I".to_utf8())
	t4 = t0.resize({ cols: 28, rows: 4 }).write("\r\u(001b)[3I".to_utf8())
	t0.cursor().col == 3
		and t1.cursor().col == 11
		and t2.cursor().col == 0
		and t3.cursor().col == 19
		and t4.cursor().col == 24
}

expect {
	t0 = Terminal.init({ cols: 12, rows: 3, scrollback_cap: 10 })
		.write("S0\r\nS1\r\nS2\r\nS3\u(001b)[?5h\u(001b)[?1h\u(001b)[2;3r\u(001b)[1;4H\u(001b)[3g\u(001b)[1;31;4:3;53;58;5;9m".to_utf8())
	q_on = t0.write("\u(001b)[?5$p".to_utf8()).take_replies().replies
	t1 = t0.write("\u(001b)[!p".to_utf8())
	q_off = t1.write("\u(001b)[?5$p".to_utf8()).take_replies().replies
	t2 = t1.write("\u(001b)[3;1H\n".to_utf8())
	t3 = t1.write("\r\t".to_utf8())
	t_alt = t1.write("\u(001b)[?1049h\u(001b)[?5h\u(001b)[!p".to_utf8())
	q_on == "\u(001b)[?5;1$y".to_utf8()
		and q_off == "\u(001b)[?5;2$y".to_utf8()
		and t1.modes().reverse_video == Modes.ReverseVideo.Normal
		and t1.modes().cursor_keys == Modes.CursorKeyMode.Normal
		and t1.scrollback_len() == 1
		and t1.cursor().row == 0
		and t1.cursor().col == 3
		and t2.scrollback_len() == 2
		and t3.cursor().col == 8
		and t_alt.modes().screen == Modes.ScreenBuffer.Alternate
		and t_alt.modes().reverse_video == Modes.ReverseVideo.Normal
}

expect {
	t = Terminal.init({ cols: 12, rows: 3, scrollback_cap: 5 })
		.write("\u(001b)]8;id=l1;https://ex.io\u(0007)\u(001b)[31mA\u(001b)[0mB\u(001b)]8;;\u(0007)C".to_utf8())
	c0 = t.cell_at({ row: 0, col: 0 })?
	c1 = t.cell_at({ row: 0, col: 1 })?
	c2 = t.cell_at({ row: 0, col: 2 })?
	t_over = t.write("\u(001b)[1;1HX".to_utf8())
	t_cleared = t.write("\u(001b)[2J".to_utf8())
	U16.bitwise_and(c0.attrs, 4096) == 4096
		and U16.bitwise_and(c1.attrs, 4096) == 4096
		and U16.bitwise_and(c2.attrs, 4096) == 0
		and t.hyperlink_at({ abs_row: 0, col: 0 }) == "l1\u(0000)https://ex.io".to_utf8()
		and t.hyperlink_at({ abs_row: 0, col: 1 }) == "l1\u(0000)https://ex.io".to_utf8()
		and t.hyperlink_at({ abs_row: 0, col: 2 }) == []
		and t_over.hyperlink_at({ abs_row: 0, col: 0 }) == []
		and t_over.hyperlink_at({ abs_row: 0, col: 1 }) == "l1\u(0000)https://ex.io".to_utf8()
		and t_cleared.hyperlink_at({ abs_row: 0, col: 1 }) == []
}

expect {
	t0 = Terminal.init({ cols: 12, rows: 3, scrollback_cap: 5 })
		.write("\u(001b)]52;c;?\u(0007)\u(001b)]52;c;SGk=\u(0007)\u(001b)]52;c;bad\u(0007)".to_utf8())
	replies = t0.take_replies()
	taken = replies.terminal.take_osc52()
	again = taken.terminal.take_osc52()
	replies.replies == []
		and taken.bytes == [1, 0, 0, 0, 1, 0, 'c', 2, 0, 0, 0, 'H', 'i']
		and again.bytes == [0, 0, 0, 0]
}

expect {
	t0 = Terminal.init({ cols: 12, rows: 2, scrollback_cap: 1 })
		.write("\u(001b)]133;A\u(0007)L0\r\n\u(001b)]133;D;127\u(0007)L1\r\nL2\r\nL3".to_utf8())
	retained = t0.prompt_marks_bytes()
	taken = t0.take_prompt_marks()
	again = taken.terminal.take_prompt_marks()
	t_alt = taken.terminal.write("\u(001b)[?1049h\u(001b)]133;A\u(0007)\u(001b)[?1049l".to_utf8())
	retained.len() == 24
		and retained.get(0) == Ok(1)
		and retained.get(4) == Ok('D')
		and retained.get(5) == Ok(1)
		and retained.get(8) == Ok(127)
		and retained.get(12) == Ok(1)
		and taken.bytes == retained
		and again.bytes == [0, 0, 0, 0]
		and t_alt.take_prompt_marks().bytes == [0, 0, 0, 0]
}

## Bulk ASCII fast path clears wide overlaps, sparse ul_color, updates last_cp for REP, and preserves ZWJ attachment.
expect {
	t_wide = Terminal.init({ cols: 10, rows: 2, scrollback_cap: 4 })
		.write("中AB界!".to_utf8())
		.write("\u(001b)[1;2Hxyzw".to_utf8())
	c0 = t_wide.cell_at({ row: 0, col: 0 })?
	c1 = t_wide.cell_at({ row: 0, col: 1 })?
	c4 = t_wide.cell_at({ row: 0, col: 4 })?
	c5 = t_wide.cell_at({ row: 0, col: 5 })?
	t_rep = Terminal.init({ cols: 10, rows: 2, scrollback_cap: 4 })
		.write("abc\u(001b)[2b".to_utf8())
	t_ul = Terminal.init({ cols: 6, rows: 2, scrollback_cap: 4 })
		.write("\u(001b)[4;58:2::9:8:7mABCD\u(001b)[0m\rxy".to_utf8())
	ul_frame = t_ul.render({ scroll_offset: 0, mode: FrameCodec.RenderMode.FullFrame }).frame
	t_skin = Terminal.init({ cols: 6, rows: 2, scrollback_cap: 4 })
		.write("e\u(0301)\u(1f3fd)".to_utf8())
	t_zwj = Terminal.init({ cols: 6, rows: 2, scrollback_cap: 4 })
		.write("\u(1f468)\u(200d)ABC".to_utf8())
	c0.cp == ' '
		and c1.cp == 'x'
		and c4.cp == 'w'
		and c5.cp == ' '
		and t_rep.extract_text({ start_row: 0, start_col: 0, end_row: 0, end_col: 9 }) == "abccc".to_utf8()
		and ul_frame.get(31) == Ok(4)
		and ul_frame.len() == 266
		and t_skin.cursor().col == 3
		and t_zwj.extract_text({ start_row: 0, start_col: 0, end_row: 0, end_col: 5 }) == "\u(1f468)\u(200d)ABC".to_utf8()
		and t_zwj.cursor().col == 4
}

## Sparse scrollback compaction preserves text extraction, BCE spaces, search, reflow, and fast SGR parity.
expect {
	t = Terminal.init({ cols: 20, rows: 2, scrollback_cap: 10 })
		.write("\r\nhi\r\n\u(001b)[41mbg   \u(001b)[0m\r\n01234567890123456789wrap\r\nend".to_utf8())
	extracted = t.extract_text({ start_row: 0, start_col: 0, end_row: 5, end_col: 19 })
	blank_slice = t.extract_text({ start_row: 0, start_col: 5, end_row: 0, end_col: 15 })
	short_tail = t.extract_text({ start_row: 1, start_col: 10, end_row: 1, end_col: 19 })
	bce_frame = t.render({ scroll_offset: 2, mode: FrameCodec.RenderMode.FullFrame }).frame
	search_hi = t.find_text({ query: "hi".to_utf8(), case_sensitive: True, max_matches: 10 })
	reflowed = t.resize({ cols: 10, rows: 2 })
	r_text = reflowed.extract_text({ start_row: 0, start_col: 0, end_row: 6, end_col: 9 })
	split_crlf = Terminal.init({ cols: 10, rows: 2, scrollback_cap: 4 })
		.write("A\r".to_utf8())
		.write("\nB".to_utf8())
	sgr_link = Terminal.init({ cols: 10, rows: 2, scrollback_cap: 4 })
		.write("\u(001b)]8;;https://a.test\u(0007)\u(001b)[1;4:3;38:2::1:2:3mX\u(001b)[mY".to_utf8())
	sx = sgr_link.cell_at({ row: 0, col: 0 })?
	sy = sgr_link.cell_at({ row: 0, col: 1 })?
	extracted == "\nhi\nbg\n01234567890123456789wrap\nend".to_utf8()
		and blank_slice == []
		and short_tail == []
		and bce_frame.get(44 + 5 + 4 * 16 + 8) == Ok(1)
		and bce_frame.get(44 + 5 + 4 * 16 + 9) == Ok(1)
		and search_hi.get(0) == Ok(1)
		and r_text == "\nhi\nbg\n01234567890123456789wrap\nend".to_utf8()
		and split_crlf.cursor().row == 1
		and split_crlf.cursor().col == 1
		and sx.fg == Color.Rgb(1, 2, 3)
		and U16.bitwise_and(sx.attrs, 4096) == 4096
		and sy.fg == Color.Default
		and U16.bitwise_and(sy.attrs, 4096) == 4096
}
