app [make_glue] {
	pf: platform glue,
	roc: "0.1.0",
}

import pf.AbiLayout
import pf.File
import pf.Types

type_info : Types, U64 -> _
type_info = |types, id|
	types.types.get(id) ?? crash "glue_c_abi: type id out of bounds"

c_value_type : Types, U64 -> Try(Str, [UnsupportedType(Str)])
c_value_type = |types, id|
	match type_info(types, id).repr {
		RocU8 => Ok("uint8_t")
		RocU16 => Ok("uint16_t")
		RocU32 => Ok("uint32_t")
		RocU64 => Ok("uint64_t")
		RocI8 => Ok("int8_t")
		RocI16 => Ok("int16_t")
		RocI32 => Ok("int32_t")
		RocI64 => Ok("int64_t")
		RocBox(_) => Ok("void *")
		RocList(_) => Ok("RocList")
		RocRecord(_) => Ok("StateAndBytes")
		other => Err(UnsupportedType(Str.inspect(other)))
	}

c_param_type : Types, U64 -> Try(Str, [UnsupportedType(Str)])
c_param_type = |types, id|
	match type_info(types, id).repr {
		RocList(_) => Ok("RocList *")
		RocRecord(_) => Ok("StateAndBytes *")
		_ => c_value_type(types, id)
	}

is_sret : Types, U64 -> Bool
is_sret = |types, id|
	match type_info(types, id).repr {
		RocList(_) | RocRecord(_) => True
		_ => False
	}

render_extern : Types, { ffi_symbol : Str, args : List(U64), ret : U64 } -> Try(Str, [UnsupportedType(Str)])
render_extern = |types, { ffi_symbol, args, ret }| {
	var $params = []
	ret_is_sret = is_sret(types, ret)
	if ret_is_sret {
		ret_ty = c_value_type(types, ret)?
		$params = $params.append("${ret_ty} *out_res")
	}
	var $arg_idx = 0.U64
	for arg_id in args {
		param_ty = c_param_type(types, arg_id)?
		$params = $params.append("${param_ty} arg${$arg_idx.to_str()}")
		$arg_idx = $arg_idx + 1
	}
	param_list = if ($params.len() == 0) "void" else Str.join_with($params, ", ")
	if ret_is_sret {
		Ok("extern void ${ffi_symbol}(${param_list});")
	} else {
		ret_ty = c_value_type(types, ret)?
		Ok("extern ${ret_ty} ${ffi_symbol}(${param_list});")
	}
}

find_provided_return : Types, Str -> Try({ id : U64, layout : _ }, [MissingSymbol(Str)])
find_provided_return = |types, symbol| {
	for entry in types.provides_entries {
		if entry.ffi_symbol == symbol {
			match entry.exported {
				ProvidedProcedure(proc) => {
					info = type_info(types, proc.ret)
					return Ok({ id: proc.ret, layout: info.layout })
				}
				ProvidedData(_) => {}
			}
		}
	}
	Err(MissingSymbol(symbol))
}

generate_header : Types -> Try(Str, [MissingSymbol(Str), UnexpectedRecord(Str), UnsupportedType(Str)])
generate_header = |types| {
	list_info = find_provided_return(types, "roc_alloc_bytes")?
	box_info = find_provided_return(types, "roc_create")?
	rec_info = find_provided_return(types, "roc_take_replies")?
	render_info = find_provided_return(types, "roc_render")?

	var $struct_fields = []
	var $field_asserts = []
	for field in AbiLayout.record_fields(rec_info.layout) {
		if !field.is_padding {
			field_ty = c_value_type(types, field.type_id)?
			$struct_fields = $struct_fields.append("    ${field_ty} ${field.name};")
			$field_asserts = $field_asserts.append(
				"_Static_assert(offsetof(StateAndBytes, ${field.name}) == ${field.offset32.to_str()}u, \"StateAndBytes.${field.name} offset\");",
			)
			$field_asserts = $field_asserts.append(
				"_Static_assert(sizeof(((StateAndBytes *)0)->${field.name}) == ${field.size32.to_str()}u, \"StateAndBytes.${field.name} size\");",
			)
		}
	}
	if render_info.layout.size32 != rec_info.layout.size32 or render_info.layout.alignment32 != rec_info.layout.alignment32 {
		return Err(UnexpectedRecord("roc_render"))
	}
	for field in AbiLayout.record_fields(render_info.layout) {
		if !field.is_padding {
			$field_asserts = $field_asserts.append(
				"_Static_assert(offsetof(StateAndBytes, ${field.name}) == ${field.offset32.to_str()}u, \"roc_render.${field.name} offset\");",
			)
			$field_asserts = $field_asserts.append(
				"_Static_assert(sizeof(((StateAndBytes *)0)->${field.name}) == ${field.size32.to_str()}u, \"roc_render.${field.name} size\");",
			)
		}
	}

	var $externs = []
	for entry in types.provides_entries {
		match entry.exported {
			ProvidedProcedure(proc) => {
				match type_info(types, proc.ret).repr {
					RocRecord(_) =>
						if proc.ret != rec_info.id and proc.ret != render_info.id {
							return Err(UnexpectedRecord(entry.ffi_symbol))
						}
					_ => {}
				}
				decl = render_extern(types, { ffi_symbol: entry.ffi_symbol, args: proc.args, ret: proc.ret })?
				$externs = $externs.append(decl)
			}
			ProvidedData(_) => {}
		}
	}

	lines = List.join([
		[
			"#ifndef TERMIGAN_ROC_ABI_H",
			"#define TERMIGAN_ROC_ABI_H",
			"#include <stddef.h>",
			"#include <stdint.h>",
			"",
			"typedef struct {",
			"    uint8_t *ptr;",
			"    uint32_t len;",
			"    uint32_t cap;",
			"} RocList;",
			"",
			"typedef struct {",
		],
		$struct_fields,
		[
			"} StateAndBytes;",
			"",
			"_Static_assert(sizeof(RocList) == ${list_info.layout.size32.to_str()}u, \"wasm32 RocList size\");",
			"_Static_assert(_Alignof(RocList) == ${list_info.layout.alignment32.to_str()}u, \"wasm32 RocList alignment\");",
			"_Static_assert(sizeof(void *) == ${box_info.layout.size32.to_str()}u, \"wasm32 Box pointer size\");",
			"_Static_assert(_Alignof(void *) == ${box_info.layout.alignment32.to_str()}u, \"wasm32 Box pointer alignment\");",
			"_Static_assert(sizeof(StateAndBytes) == ${rec_info.layout.size32.to_str()}u, \"wasm32 StateAndBytes size\");",
			"_Static_assert(_Alignof(StateAndBytes) == ${rec_info.layout.alignment32.to_str()}u, \"wasm32 StateAndBytes alignment\");",
		],
		$field_asserts,
		[""],
		$externs,
		[
			"",
			"#endif",
			"",
		],
	])
	Ok(Str.join_with(lines, "\n"))
}

make_glue : List(Types) -> Try(List(File), Str)
make_glue = |types_list|
	match types_list.first() {
		Err(_) => Err("glue_c_abi: compiler passed no type table")
		Ok(types) =>
			match generate_header(types) {
				Ok(content) => Ok([File.{ name: "roc_abi.h", content }])
				Err(MissingSymbol(sym)) => Err("glue_c_abi: missing required provided symbol ${sym}")
				Err(UnexpectedRecord(sym)) => Err("glue_c_abi: ${sym} returns a record type different from StateAndBytes")
				Err(UnsupportedType(repr)) => Err("glue_c_abi: unsupported FFI type ${repr}")
			}
	}
