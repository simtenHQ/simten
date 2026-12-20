/**
 * A minimal WebAssembly binary encoder: just enough of the format to emit one
 * module of plain functions over an imported memory.
 */

export enum T {
  i32 = 0x7f,
  i64 = 0x7e,
  f64 = 0x7c,
}

export type ValType = T;

/** Opcodes used by the compiled engine. */
export const Op = {
  unreachable: 0x00,
  block: 0x02,
  loop: 0x03,
  if: 0x04,
  else: 0x05,
  end: 0x0b,
  br: 0x0c,
  br_if: 0x0d,
  return: 0x0f,
  call: 0x10,
  drop: 0x1a,
  select: 0x1b,
  local_get: 0x20,
  local_set: 0x21,
  local_tee: 0x22,
  i32_load: 0x28,
  f64_load: 0x2b,
  i32_load8_u: 0x2d,
  i32_load16_u: 0x2f,
  i32_store: 0x36,
  f64_store: 0x39,
  i32_store8: 0x3a,
  i32_store16: 0x3b,
  i32_const: 0x41,
  i64_const: 0x42,
  f64_const: 0x44,
  i32_eqz: 0x45,
  i32_eq: 0x46,
  i32_ne: 0x47,
  i32_lt_s: 0x48,
  i32_lt_u: 0x49,
  i32_gt_s: 0x4a,
  i32_gt_u: 0x4b,
  i32_le_s: 0x4c,
  i32_le_u: 0x4d,
  i32_ge_s: 0x4e,
  i32_ge_u: 0x4f,
  i64_eqz: 0x50,
  f64_eq: 0x61,
  f64_ne: 0x62,
  f64_lt: 0x63,
  f64_gt: 0x64,
  f64_le: 0x65,
  f64_ge: 0x66,
  i32_add: 0x6a,
  i32_sub: 0x6b,
  i32_mul: 0x6c,
  i32_and: 0x71,
  i32_or: 0x72,
  i32_xor: 0x73,
  i32_shl: 0x74,
  i32_shr_s: 0x75,
  i32_shr_u: 0x76,
  i64_rem_s: 0x81,
  f64_abs: 0x99,
  f64_neg: 0x9a,
  f64_ceil: 0x9b,
  f64_floor: 0x9c,
  f64_trunc: 0x9d,
  f64_add: 0xa0,
  f64_sub: 0xa1,
  f64_mul: 0xa2,
  f64_div: 0xa3,
  f64_min: 0xa4,
  f64_max: 0xa5,
  f64_copysign: 0xa6,
  i32_wrap_i64: 0xa7,
  f64_convert_i32_s: 0xb7,
  f64_convert_i32_u: 0xb8,
  f64_convert_i64_s: 0xb9,
} as const;

export const BLOCK_VOID = 0x40;

export function uleb(n: number): number[] {
  const out: number[] = [];
  do {
    let byte = n & 0x7f;
    n = Math.floor(n / 128);
    if (n !== 0) byte |= 0x80;
    out.push(byte);
  } while (n !== 0);
  return out;
}

export function sleb(n: number): number[] {
  // n is a safe integer; BigInt keeps i64 constants exact.
  let v = BigInt(n);
  const out: number[] = [];
  for (;;) {
    const byte = Number(v & 0x7fn);
    v >>= 7n;
    const done = (v === 0n && (byte & 0x40) === 0) || (v === -1n && (byte & 0x40) !== 0);
    out.push(done ? byte : byte | 0x80);
    if (done) return out;
  }
}

const f64Buf = new DataView(new ArrayBuffer(8));
export function f64Bytes(x: number): number[] {
  f64Buf.setFloat64(0, x, true);
  return Array.from({ length: 8 }, (_, i) => f64Buf.getUint8(i));
}

export const i32Const = (n: number): number[] => [Op.i32_const, ...sleb(n | 0)];
export const f64Const = (x: number): number[] => [Op.f64_const, ...f64Bytes(x)];
/** Memory access immediates: alignment (log2) and a constant offset. */
export const memArg = (align: number, offset: number): number[] => [
  ...uleb(align),
  ...uleb(offset),
];
/**
 * Truncate the f64 on the stack to i32 bits, exactly as JS ToInt32 for any
 * value below 2^63 in magnitude (i64.trunc_sat_f64_s, then wrap). Only for
 * values known to be that small, such as a checked memory index; a general
 * value goes through `FnTranslator.bits`, which handles every f64.
 */
export const truncSmallF64ToI32: number[] = [0xfc, ...uleb(6), Op.i32_wrap_i64];

export interface FuncType {
  params: ValType[];
  results: ValType[];
}

export interface FuncDef {
  type: FuncType;
  /** Locals beyond the params, in order. */
  locals: ValType[];
  body: number[];
  exportName?: string;
}

export interface ImportedFunc {
  module: string;
  name: string;
  type: FuncType;
}

function vec(items: number[][]): number[] {
  return [...uleb(items.length), ...items.flat()];
}

function section(id: number, content: number[]): number[] {
  return [id, ...uleb(content.length), ...content];
}

function str(s: string): number[] {
  const bytes = [...new TextEncoder().encode(s)];
  return [...uleb(bytes.length), ...bytes];
}

function typeKey(t: FuncType): string {
  return `${t.params.join(',')}>${t.results.join(',')}`;
}

/**
 * Build a module that imports `env.mem` (a memory of at least `memPages` pages)
 * and the given functions, and defines `funcs`. Function indices: imports
 * first, then `funcs` in order.
 */
export function buildModule(
  imports: ImportedFunc[],
  funcs: FuncDef[],
  memPages: number,
): Uint8Array<ArrayBuffer> {
  const types: FuncType[] = [];
  const typeIndex = new Map<string, number>();
  const typeOf = (t: FuncType): number => {
    const k = typeKey(t);
    let i = typeIndex.get(k);
    if (i === undefined) {
      i = types.length;
      types.push(t);
      typeIndex.set(k, i);
    }
    return i;
  };
  const importTypes = imports.map((f) => typeOf(f.type));
  const funcTypes = funcs.map((f) => typeOf(f.type));

  const typeSec = vec(
    types.map((t) => [0x60, ...vec(t.params.map((p) => [p])), ...vec(t.results.map((r) => [r]))]),
  );
  const importSec = vec([
    [...str('env'), ...str('mem'), 0x02, 0x00, ...uleb(memPages)],
    ...imports.map((f, i) => [...str(f.module), ...str(f.name), 0x00, ...uleb(importTypes[i])]),
  ]);
  const funcSec = vec(funcTypes.map((t) => uleb(t)));
  const exportSec = vec(
    funcs.flatMap((f, i) =>
      f.exportName ? [[...str(f.exportName), 0x00, ...uleb(imports.length + i)]] : [],
    ),
  );
  const codeSec = vec(
    funcs.map((f) => {
      // Run-length encode the locals by type.
      const groups: number[][] = [];
      for (const t of f.locals) {
        const last = groups[groups.length - 1];
        if (last && last[1] === t) last[0]++;
        else groups.push([1, t]);
      }
      const body = [...vec(groups.map(([n, t]) => [...uleb(n), t])), ...f.body, Op.end];
      return [...uleb(body.length), ...body];
    }),
  );

  return new Uint8Array([
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    ...section(1, typeSec),
    ...section(2, importSec),
    ...section(3, funcSec),
    ...section(7, exportSec),
    ...section(10, codeSec),
  ]);
}
