/** Reading and writing memory: in bounds, at the memory's width, marking the page written. */

import type { AssignmentExpression, Expression, MemberExpression } from 'acorn';
import {
  BLOCK_VOID,
  f64Const,
  i32Const,
  memArg,
  Op,
  T,
  truncSmallF64ToI32,
  uleb,
} from '../wasm.js';
import { Expressions } from './expressions.js';
import { valW } from './fold.js';
import { type Binding, type MemorySpec, mayBeBool, NarrowFail, no, type Val } from './types.js';

const log2Bytes = { 1: 0, 2: 1, 4: 2, 8: 3 } as const;
const storeOp = (bytes: MemorySpec['bytes']): number =>
  bytes === 1
    ? Op.i32_store8
    : bytes === 2
      ? Op.i32_store16
      : bytes === 4
        ? Op.i32_store
        : Op.f64_store;
const loadOp = (bytes: MemorySpec['bytes']): number =>
  bytes === 1
    ? Op.i32_load8_u
    : bytes === 2
      ? Op.i32_load16_u
      : bytes === 4
        ? Op.i32_load
        : Op.f64_load;

export abstract class MemoryAccess extends Expressions {
  protected memoryOf(m: MemberExpression): Extract<Binding, { t: 'memory' }> {
    if (!m.computed || m.object.type === 'Super') return no('property access');
    const b = this.ref(m.object);
    if (b?.t !== 'memory') return no('indexes something that is not a memory');
    return b;
  }

  protected memoryLoad(e: MemberExpression): Val {
    const mem = this.memoryOf(e);
    const idx = this.expr(e.property as Expression);
    const narrow = mem.bytes !== 8;
    const shift = log2Bytes[mem.bytes];
    const load = (i32Index: number[]) => [
      Op.local_get,
      ...uleb(mem.local),
      ...i32Index,
      ...i32Const(shift),
      Op.i32_shl,
      Op.i32_add,
      loadOp(mem.bytes),
      ...memArg(shift, 0),
    ];
    if (isUnsigned(idx)) {
      // An unsigned index: inside the memory reads the word, past it reads 0.
      const a = this.local(T.i32);
      const t = narrow ? T.i32 : T.f64;
      return {
        c: false,
        k: narrow ? 'u32' : 'f64',
        w: narrow ? mem.width : undefined,
        code: [
          ...idx.code,
          Op.local_tee,
          ...uleb(a),
          ...i32Const(mem.depth),
          Op.i32_lt_u,
          Op.if,
          t,
          ...load([Op.local_get, ...uleb(a)]),
          Op.else,
          ...(narrow ? i32Const(0) : f64Const(0)),
          Op.end,
        ],
      };
    }
    // Anything else: a non-negative integer reads the word (or 0 past the
    // end); a negative or fractional index is not an address, so `undefined`.
    const a = this.local(T.f64);
    const word = narrow
      ? [...load([Op.local_get, ...uleb(a), ...truncSmallF64ToI32]), Op.f64_convert_i32_u]
      : load([Op.local_get, ...uleb(a), ...truncSmallF64ToI32]);
    return {
      c: false,
      k: 'f64',
      u: true,
      code: [
        ...this.f64(idx),
        Op.local_tee,
        ...uleb(a),
        ...f64Const(0),
        Op.f64_ge,
        Op.local_get,
        ...uleb(a),
        Op.local_get,
        ...uleb(a),
        Op.f64_trunc,
        Op.f64_eq,
        Op.i32_and,
        Op.if,
        T.f64,
        Op.local_get,
        ...uleb(a),
        ...f64Const(mem.depth),
        Op.f64_lt,
        Op.if,
        T.f64,
        ...word,
        Op.else,
        ...f64Const(0),
        Op.end,
        Op.else,
        ...f64Const(Number.NaN),
        Op.end,
      ],
    };
  }

  protected memoryStore(target: MemberExpression, e: AssignmentExpression, keep: boolean) {
    if (this.spec.role !== 'onTick') return no('eval writes memory');
    if (keep) return no('memory write used as a value');
    const mem = this.memoryOf(target);
    if (e.operator !== '=') return no('compound memory write');
    const idx = this.expr(target.property as Expression);
    const rhs = this.expr(e.right);
    // JavaScript would keep `true` in the memory; a word can only hold 1.
    if (mayBeBool(rhs)) return no(`writes a value that may be a boolean to '${mem.name}'`);
    const narrow = mem.bytes !== 8;
    if (narrow) {
      // A narrow word holds the value exactly only if it is a non-negative integer that fits.
      const w = valW(rhs);
      if (w === undefined || w > mem.width)
        throw new NarrowFail(`a write to '${mem.name}' may not fit ${mem.width} bits`);
    }
    const value = narrow ? this.bits(rhs) : this.f64(rhs);
    const store = storeOp(mem.bytes);
    const shift = log2Bytes[mem.bytes];
    // Only an integer index inside the memory is stored; JavaScript would grow
    // the Map past its depth, which a fixed block of memory can't mirror.
    const val = this.local(narrow ? T.i32 : T.f64);
    const p = this.local(T.i32);
    const dirty = this.spec.dirtyPages;
    const mark = dirty
      ? [
          Op.local_get,
          ...uleb(p),
          ...i32Const(dirty.memoriesBase),
          Op.i32_sub,
          ...i32Const(12),
          Op.i32_shr_u,
          ...i32Const(dirty.dirtyBase),
          Op.i32_add,
          ...i32Const(1),
          Op.i32_store8,
          ...memArg(0, 0),
        ]
      : [];
    // Store at the word's byte address, then mark its page.
    const addr = (i32Index: number[]) => [
      Op.local_get,
      ...uleb(mem.local),
      ...i32Index,
      ...i32Const(shift),
      Op.i32_shl,
      Op.i32_add,
      Op.local_tee,
      ...uleb(p),
    ];
    const write = [Op.local_get, ...uleb(val), store, ...memArg(shift, 0), ...mark];
    // The index first, then the value, as JavaScript evaluates them.
    if (isUnsigned(idx)) {
      const a = this.local(T.i32);
      return {
        code: [
          ...idx.code,
          Op.local_set,
          ...uleb(a),
          ...value,
          Op.local_set,
          ...uleb(val),
          Op.local_get,
          ...uleb(a),
          ...i32Const(mem.depth),
          Op.i32_lt_u,
          Op.if,
          BLOCK_VOID,
          ...addr([Op.local_get, ...uleb(a)]),
          ...write,
          Op.end,
        ],
      };
    }
    const a = this.local(T.f64);
    return {
      code: [
        ...this.f64(idx),
        Op.local_set,
        ...uleb(a),
        ...value,
        Op.local_set,
        ...uleb(val),
        Op.local_get,
        ...uleb(a),
        ...f64Const(0),
        Op.f64_ge,
        Op.local_get,
        ...uleb(a),
        ...f64Const(mem.depth),
        Op.f64_lt,
        Op.i32_and,
        Op.local_get,
        ...uleb(a),
        Op.local_get,
        ...uleb(a),
        Op.f64_trunc,
        Op.f64_eq,
        Op.i32_and,
        Op.if,
        BLOCK_VOID,
        ...addr([Op.local_get, ...uleb(a), ...truncSmallF64ToI32]),
        ...write,
        Op.end,
      ],
    };
  }
}

/** A runtime integer known to be non-negative: u32, or i32 with a known width below 32. */
function isUnsigned(v: Val): v is Extract<Val, { c: false }> {
  return !v.c && (v.k === 'u32' || (v.k === 'i32' && v.w !== undefined && v.w < 32));
}
