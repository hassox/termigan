import Modes

max_stack : U64
max_stack = 16

flags_mask : U32
flags_mask = 0x1f

mask_flags : U32 -> U8
mask_flags = |raw| U32.bitwise_and(raw, flags_mask).to_u8_wrap()

push_stack : List(U8), U8 -> List(U8)
push_stack = |stack, value| {
	trimmed = if stack.len() >= max_stack {
		stack.drop_first(stack.len() - max_stack + 1)
	} else {
		stack
	}
	trimmed.append(value)
}

pop_stack : List(U8), U32 -> List(U8)
pop_stack = |stack, count| {
	n = count.to_u64()
	if n >= stack.len() {
		[]
	} else {
		stack.drop_last(n)
	}
}

set_stack_top : List(U8), { masked : U8, mode : KeyboardProtocol.SetMode } -> List(U8)
set_stack_top = |stack, { masked, mode }| {
	cur = stack.last() ?? 0
	next = match mode {
		Replace => masked
		BitOr => U8.bitwise_or(cur, masked)
		BitAndNot => U8.bitwise_and(cur, U8.bitwise_xor(masked, 0x1f))
	}
	if stack.is_empty() {
		[next]
	} else {
		stack.set(stack.len() - 1, next) ?? crash "KeyboardProtocol.set_stack_top: index out of bounds"
	}
}

update_screen_stack : KeyboardProtocol, { screen : Modes.ScreenBuffer, update : List(U8) -> List(U8) } -> KeyboardProtocol
update_screen_stack = |self, { screen, update }|
	match screen {
		Normal => {
			stack = self.normal_stack
			parked = { ..self, normal_stack: [] }
			{ ..parked, normal_stack: update(stack) }
		}
		Alternate => {
			stack = self.alt_stack
			parked = { ..self, alt_stack: [] }
			{ ..parked, alt_stack: update(stack) }
		}
	}

KeyboardProtocol :: {
	normal_stack : List(U8),
	alt_stack : List(U8),
	modify_other_keys : KeyboardProtocol.ModifyOtherKeys,
}.{
	is_eq : _

	ModifyOtherKeys := [
		Off,
		ExceptionsOnly,
		AllModified,
	].{
		is_eq : _

		from_param : U32 -> Try(ModifyOtherKeys, [InvalidLevel])
		from_param = |param|
			match param {
				0 => Ok(Off)
				1 => Ok(ExceptionsOnly)
				2 => Ok(AllModified)
				_ => Err(InvalidLevel)
			}

		to_u8 : ModifyOtherKeys -> U8
		to_u8 = |self|
			match self {
				Off => 0
				ExceptionsOnly => 1
				AllModified => 2
			}
	}

	SetMode := [
		Replace,
		BitOr,
		BitAndNot,
	].{
		is_eq : _

		from_param : U32 -> Try(SetMode, [InvalidSetMode])
		from_param = |param|
			match param {
				0 | 1 => Ok(Replace)
				2 => Ok(BitOr)
				3 => Ok(BitAndNot)
				_ => Err(InvalidSetMode)
			}
	}

	default : KeyboardProtocol
	default = KeyboardProtocol.{
		normal_stack: [],
		alt_stack: [],
		modify_other_keys: KeyboardProtocol.ModifyOtherKeys.Off,
	}

	active_flags : KeyboardProtocol, Modes.ScreenBuffer -> U8
	active_flags = |self, screen|
		match screen {
			Normal => self.normal_stack.last() ?? 0
			Alternate => self.alt_stack.last() ?? 0
		}

	stack_depth : KeyboardProtocol, Modes.ScreenBuffer -> U64
	stack_depth = |self, screen|
		match screen {
			Normal => self.normal_stack.len()
			Alternate => self.alt_stack.len()
		}

	push_flags : KeyboardProtocol, { screen : Modes.ScreenBuffer, raw_flags : U32 } -> KeyboardProtocol
	push_flags = |self, { screen, raw_flags }| {
		masked = mask_flags(raw_flags)
		update_screen_stack(self, { screen, update: |stack| push_stack(stack, masked) })
	}

	pop_flags : KeyboardProtocol, { screen : Modes.ScreenBuffer, count : U32 } -> KeyboardProtocol
	pop_flags = |self, { screen, count }|
		update_screen_stack(self, { screen, update: |stack| pop_stack(stack, count) })

	set_flags : KeyboardProtocol, { screen : Modes.ScreenBuffer, raw_flags : U32, mode : KeyboardProtocol.SetMode } -> KeyboardProtocol
	set_flags = |self, { screen, raw_flags, mode }| {
		masked = mask_flags(raw_flags)
		update_screen_stack(self, { screen, update: |stack| set_stack_top(stack, { masked, mode }) })
	}

	modify_other_keys_level : KeyboardProtocol -> KeyboardProtocol.ModifyOtherKeys
	modify_other_keys_level = |self| self.modify_other_keys

	set_modify_other_keys : KeyboardProtocol, KeyboardProtocol.ModifyOtherKeys -> KeyboardProtocol
	set_modify_other_keys = |self, level| { ..self, modify_other_keys: level }

	has_disambiguate : U8 -> Bool
	has_disambiguate = |flags| U8.bitwise_and(flags, 1) != 0

	has_report_all : U8 -> Bool
	has_report_all = |flags| U8.bitwise_and(flags, 8) != 0
}

expect {
	kp = KeyboardProtocol.default
	kp.active_flags(Normal) == 0
		and kp.active_flags(Alternate) == 0
		and kp.stack_depth(Normal) == 0
		and kp.stack_depth(Alternate) == 0
		and kp.modify_other_keys_level() == Off
}

expect {
	var $kp = KeyboardProtocol.default
	for i in 1..=20.U32 {
		$kp = $kp.push_flags({ screen: Normal, raw_flags: i })
	}
	after_15 = $kp.pop_flags({ screen: Normal, count: 15 })
	after_16 = $kp.pop_flags({ screen: Normal, count: 16 })
	$kp.stack_depth(Normal) == 16
		and $kp.active_flags(Normal) == 20
		and after_15.stack_depth(Normal) == 1
		and after_15.active_flags(Normal) == 5
		and after_16.stack_depth(Normal) == 0
		and after_16.active_flags(Normal) == 0
}

expect {
	kp1 = KeyboardProtocol.default
		.push_flags({ screen: Normal, raw_flags: 0xff })
		.push_flags({ screen: Alternate, raw_flags: 8 })
	kp2 = kp1.set_flags({ screen: Normal, raw_flags: 20, mode: BitAndNot })
	kp3 = kp2.set_flags({ screen: Alternate, raw_flags: 1, mode: BitOr })
	kp4 = kp3.pop_flags({ screen: Normal, count: 99 })
	kp1.active_flags(Normal) == 31
		and kp2.active_flags(Normal) == 11
		and kp2.active_flags(Alternate) == 8
		and kp3.active_flags(Alternate) == 9
		and kp3.stack_depth(Alternate) == 1
		and kp4.active_flags(Normal) == 0
		and kp4.active_flags(Alternate) == 9
}

expect [
	(0, Ok(KeyboardProtocol.ModifyOtherKeys.Off)),
	(1, Ok(KeyboardProtocol.ModifyOtherKeys.ExceptionsOnly)),
	(2, Ok(KeyboardProtocol.ModifyOtherKeys.AllModified)),
	(3, Err(InvalidLevel)),
].all(|(param, expected)| KeyboardProtocol.ModifyOtherKeys.from_param(param) == expected)

expect [
	(0, Ok(KeyboardProtocol.SetMode.Replace)),
	(1, Ok(KeyboardProtocol.SetMode.Replace)),
	(2, Ok(KeyboardProtocol.SetMode.BitOr)),
	(3, Ok(KeyboardProtocol.SetMode.BitAndNot)),
	(4, Err(InvalidSetMode)),
].all(|(param, expected)| KeyboardProtocol.SetMode.from_param(param) == expected)
