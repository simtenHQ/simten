/** The translator's state, and converting a value from one kind to another. */

import { f64Const, i32Const, Op, T, truncSmallF64ToI32, uleb } from '../wasm.js';
import {
  type Binding,
  type JsConst,
  type Kind,
  type Label,
  no,
  type ParamSource,
  type TranslateSpec,
  type Val,
} from './types.js';

export abstract class TranslatorBase {
  protected locals: T[] = [];
  protected nParams = 0;
  protected base: number;
  protected resultLocals: number[] = [];
  protected scopes: Map<string, Binding>[] = [];
  protected labels: Label[] = [];
  protected params: ParamSource[] = [];
  /** Inputs read so far. */
  protected inputsRead = new Set<string>();
  /** Inside an `if`, a `switch` or a loop that runs at run time. */
  protected branchDepth = 0;

  constructor(
    protected spec: TranslateSpec,
    protected widened: Set<number>,
    /** Lets given both booleans and numbers: f64s that may hold a boolean. */
    protected mixed: Set<number>,
  ) {
    this.base = spec.inlineBase ?? 0;
  }

  protected local(t: T): number {
    this.locals.push(t);
    return this.base + this.nParams + this.locals.length - 1;
  }

  /** A node's argument as a constant: undefined when the node doesn't set it. */
  protected argConst(key: string): JsConst {
    const arg = this.spec.args[key];
    if (arg === undefined || typeof arg === 'number' || typeof arg === 'boolean') return arg;
    if (typeof arg === 'string') return arg;
    return no(`argument '${key}' is not a number`);
  }

  protected lookup(name: string): Binding | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const b = this.scopes[i].get(name);
      if (b) return b;
    }
    return undefined;
  }

  protected as(v: Val, k: Kind): number[] {
    if (k === 'f64') return this.f64(v);
    if (v.c) {
      if (!this.constFits(v, k))
        throw new Error(`internal: constant ${String(v.v)} does not fit ${k}`);
      return i32Const(Number(v.v));
    }
    if (v.k === k) return v.code;
    return no(`internal: ${v.k} as ${k}`);
  }

  protected f64(v: Val): number[] {
    if (v.c) {
      if (typeof v.v === 'string') return no('string used as a number');
      return f64Const(Number(v.v));
    }
    switch (v.k) {
      case 'f64':
        return v.code;
      case 'i32':
        return [...v.code, Op.f64_convert_i32_s];
      default:
        return [...v.code, Op.f64_convert_i32_u];
    }
  }

  /** JS ToInt32: the 32 bits a bitwise operator works on. */
  protected bits(v: Val): number[] {
    if (v.c) {
      if (typeof v.v === 'string') return no('string used as a number');
      return i32Const(Number(v.v) | 0);
    }
    if (v.k !== 'f64') return v.code;
    // JS ToInt32 takes the value modulo 2^32. Below 2^53 truncating through
    // i64 is exact. Above it (a product of two 32-bit numbers, say) reduce
    // modulo 2^32 first: x - floor(x / 2^32) * 2^32 is exact in f64, and NaN
    // and infinities come out NaN, which truncates to 0 as ToInt32 gives.
    const t = this.local(T.f64);
    return [
      ...v.code,
      Op.local_tee,
      ...uleb(t),
      Op.f64_abs,
      ...f64Const(2 ** 53),
      Op.f64_lt,
      Op.if,
      T.i32,
      Op.local_get,
      ...uleb(t),
      ...truncSmallF64ToI32,
      Op.else,
      Op.local_get,
      ...uleb(t),
      Op.local_get,
      ...uleb(t),
      ...f64Const(2 ** -32),
      Op.f64_mul,
      Op.f64_floor,
      ...f64Const(2 ** 32),
      Op.f64_mul,
      Op.f64_sub,
      ...truncSmallF64ToI32,
      Op.end,
    ];
  }

  /** Truthiness, as an i32 that is nonzero when true. */
  protected test(v: Val): number[] {
    if (v.c) return i32Const(v.v ? 1 : 0);
    if (v.k !== 'f64') return v.code;
    const t = this.local(T.f64);
    // NaN is falsy: x !== 0 && x === x.
    return [
      ...v.code,
      Op.local_tee,
      ...uleb(t),
      ...f64Const(0),
      Op.f64_ne,
      Op.local_get,
      ...uleb(t),
      Op.local_get,
      ...uleb(t),
      Op.f64_eq,
      Op.i32_and,
    ];
  }

  protected constFits(v: Val, k: Kind): boolean {
    if (!v.c) return false;
    if (k === 'f64') return typeof v.v === 'number';
    if (k === 'bool') return typeof v.v === 'boolean';
    return (
      typeof v.v === 'number' &&
      Number.isInteger(v.v) &&
      (k === 'i32' ? (v.v | 0) === v.v : v.v >>> 0 === v.v)
    );
  }
}
