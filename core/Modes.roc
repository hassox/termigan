Modes := {
	cursor_visibility : Modes.CursorVisibility,
	screen : Modes.ScreenBuffer,
	cursor_keys : Modes.CursorKeyMode,
	paste_mode : Modes.PasteMode,
	wrap_mode : Modes.WrapMode,
	origin_mode : Modes.OriginMode,
	edit_mode : Modes.EditMode,
	g0_charset : Modes.Charset,
	g1_charset : Modes.Charset,
	active_charset : Modes.CharsetSlot,
	mouse_mode : Modes.MouseMode,
	mouse_encoding : Modes.MouseEncoding,
	cursor_style : Modes.CursorStyle,
	sync_output : Modes.SyncOutput,
	focus_reporting : Modes.FocusReporting,
	reverse_video : Modes.ReverseVideo,
}.{
	is_eq : _

	CursorVisibility := [Visible, Hidden].{
		is_eq : _
	}

	ScreenBuffer := [Normal, Alternate].{
		is_eq : _
	}

	CursorKeyMode := [Normal, Application].{
		is_eq : _
	}

	PasteMode := [Raw, Bracketed].{
		is_eq : _
	}

	WrapMode := [Wrap, NoWrap].{
		is_eq : _
	}

	OriginMode := [Absolute, ScrollRegion].{
		is_eq : _
	}

	EditMode := [Replace, Insert].{
		is_eq : _
	}

	Charset := [Ascii, DecLineDrawing].{
		is_eq : _
	}

	CharsetSlot := [G0, G1].{
		is_eq : _
	}

	MouseMode := [
		Off,
		Click,
		ButtonMotion,
		AnyMotion,
	].{
		is_eq : _

		is_active : MouseMode -> Bool
		is_active = |self|
			match self {
				Off => False
				Click | ButtonMotion | AnyMotion => True
			}

		tracks_motion : MouseMode -> Bool
		tracks_motion = |self|
			match self {
				Off | Click => False
				ButtonMotion | AnyMotion => True
			}
	}

	MouseEncoding := [Legacy, Sgr].{
		is_eq : _
	}

	SyncOutput := [Immediate, Synchronized].{
		is_eq : _
	}

	FocusReporting := [Disabled, Enabled].{
		is_eq : _
	}

	ReverseVideo := [Normal, Reversed].{
		is_eq : _
	}

	CursorStyle := [
		Default,
		BlinkingBlock,
		SteadyBlock,
		BlinkingUnderline,
		SteadyUnderline,
		BlinkingBar,
		SteadyBar,
	].{
		is_eq : _

		from_param : U32 -> CursorStyle
		from_param = |param|
			match param {
				0 => Default
				1 => BlinkingBlock
				2 => SteadyBlock
				3 => BlinkingUnderline
				4 => SteadyUnderline
				5 => BlinkingBar
				6 => SteadyBar
				_ => SteadyBlock
			}

		to_byte : CursorStyle -> U8
		to_byte = |self|
			match self {
				Default => 0
				BlinkingBlock => 1
				SteadyBlock => 2
				BlinkingUnderline => 3
				SteadyUnderline => 4
				BlinkingBar => 5
				SteadyBar => 6
			}
	}

	default : Modes
	default = Modes.{
		cursor_visibility: Modes.CursorVisibility.Visible,
		screen: Modes.ScreenBuffer.Normal,
		cursor_keys: Modes.CursorKeyMode.Normal,
		paste_mode: Modes.PasteMode.Raw,
		wrap_mode: Modes.WrapMode.Wrap,
		origin_mode: Modes.OriginMode.Absolute,
		edit_mode: Modes.EditMode.Replace,
		g0_charset: Modes.Charset.Ascii,
		g1_charset: Modes.Charset.Ascii,
		active_charset: Modes.CharsetSlot.G0,
		mouse_mode: Modes.MouseMode.Off,
		mouse_encoding: Modes.MouseEncoding.Legacy,
		cursor_style: Modes.CursorStyle.SteadyBlock,
		sync_output: Modes.SyncOutput.Immediate,
		focus_reporting: Modes.FocusReporting.Disabled,
		reverse_video: Modes.ReverseVideo.Normal,
	}

	active_charset_kind : Modes -> Modes.Charset
	active_charset_kind = |self|
		match self.active_charset {
			G0 => self.g0_charset
			G1 => self.g1_charset
		}

	is_alt_screen : Modes -> Bool
	is_alt_screen = |self|
		match self.screen {
			Alternate => True
			Normal => False
		}

	is_auto_wrap : Modes -> Bool
	is_auto_wrap = |self|
		match self.wrap_mode {
			Wrap => True
			NoWrap => False
		}
}
