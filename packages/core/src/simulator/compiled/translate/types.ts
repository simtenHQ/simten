/** The translator's shared types: values, bindings, the spec it takes and what it returns. */

import type { Expression } from 'acorn';
import type { BehaviorFn } from '../../../circuit/behavior.js';
import { type FuncDef, T } from '../wasm.js';

/**
 * Code the translator can't follow exactly. `at` is the source offset of the
 * innermost expression or statement it was translating; `translate` turns it
 * into a line and column of the function's source, and adds the line to the
 * message.
 */
export class Untranslatable extends Error {
  at?: number;
  line?: number;
  column?: number;
}

/** Give an Untranslatable the position of `node`, unless a deeper node already did. */
export function locate(err: unknown, node: { start: number }): unknown {
  if (err instanceof Untranslatable && err.at === undefined) err.at = node.start;
  return err;
}
/** A memory write that can't be shown to fit the memory's width: store that memory at 8 bytes a word instead. */
export class NarrowFail extends Untranslatable {}

export interface MemorySpec {
  name: string;
  depth: number;
  /** Data width in bits. */
  width: number;
  /** Bytes per word: 1, 2 or 4 store the word at its width; 8 stores any JS number. */
  bytes: 1 | 2 | 4 | 8;
}

export const no = (why: string): never => {
  throw new Untranslatable(why);
};

export type Kind = 'f64' | 'i32' | 'u32' | 'bool';
export type JsConst = number | boolean | string | undefined;
/**
 * `w`, when known: the value is a non-negative integer below 2^w.
 * `u`: an f64 whose NaN stands for undefined (an unset argument, a read past
 * the end), which `??`, `typeof` and equality have to tell apart from a number.
 * `b`: an f64 that may be a boolean in JavaScript (a let given both, or a `?:`
 * between them). Arithmetic treats `true` as 1, but `===` and `typeof` don't.
 */
export type Val =
  | { c: true; v: JsConst }
  | { c: false; k: Kind; code: number[]; w?: number; u?: boolean; b?: boolean };

export type Binding =
  | { t: 'const'; v: JsConst }
  /** `input`: the port a parameter holds, so reading it counts as reading that input. */
  | {
      t: 'local';
      idx: number;
      k: Kind;
      decl?: number;
      w?: number;
      u?: boolean;
      b?: boolean;
      input?: string;
    }
  | ({ t: 'memory'; local: number; name: string } & MemorySpec)
  | { t: 'agg'; value: Agg }
  | { t: 'val'; v: Val }
  /** The parameter taken whole, `(io) => ...`: its fields are read as `io.name` or `io[name]`. */
  | { t: 'params'; name: string };

/** A constant-shaped array or object whose leaves are values; `select` is one picked at runtime. */
export type Agg =
  | { agg: 'array'; items: Elem[] }
  | { agg: 'object'; fields: Map<string, Elem> }
  | { agg: 'select'; idx: Val; options: Elem[] };
export type Elem = Val | Agg;
export const isAgg = (e: Elem): e is Agg => 'agg' in e;
/** A value already translated, as opposed to source still to translate. */
export const isVal = (e: Expression | Val): e is Val => 'c' in e;

export interface ParamSource {
  /** `arg`: an argument that can change while running (a Switch's `value`), passed as an f64. */
  from: 'input' | 'state' | 'memory' | 'arg';
  name: string;
}

export interface TranslateSpec {
  fn: BehaviorFn;
  role: 'eval' | 'onTick';
  inputNames: readonly string[];
  args: Readonly<Record<string, unknown>>;
  scalarState: readonly string[];
  memoryState: readonly MemorySpec[];
  /** Port widths in bits, so a value read from a port is known to fit them. */
  inputWidths?: Readonly<Record<string, number>>;
  /** eval: output port names. */
  outputNames: readonly string[];
  /** Translate for inlining: params and locals start at this local index, and a return sets the result locals. */
  inlineBase?: number;
  /** Arguments read at run time instead of folded in as constants. */
  runtimeArgs?: readonly string[];
  /**
   * Memory writes mark their 4 KB page dirty: byte `dirtyBase + ((address - memoriesBase) >> 12)`
   * is set to 1, so a snapshot copies only the pages that changed.
   */
  dirtyPages?: { dirtyBase: number; memoriesBase: number };
  /**
   * The imported function a run-time loop calls when it has turned LOOP_LIMIT
   * times in one call, which throws. Without it the loop traps.
   */
  loopGuard?: number;
}

/** Turns a loop known only at run time may make in one call before it counts as endless. */
export const LOOP_LIMIT = 10_000_000;

export interface Translated {
  /** What to pass for each param, in order. Inputs are i32, scalar state f64, memory a byte address. */
  params: ParamSource[];
  /** eval: one i32 (the output's bits) per output. onTick: one f64 per scalar state key. */
  func: FuncDef;
  /** With `inlineBase`: the body to wrap in a block, the caller's locals it uses from the base, and where results land. */
  inline?: { body: number[]; locals: T[]; results: number[] };
  /** The inputs the code reads. The engine orders parts by these. */
  reads: string[];
}

export const kindType = (k: Kind): T => (k === 'f64' ? T.f64 : T.i32);
export const isInt = (k: Kind) => k !== 'f64';

/**
 * Retry marker: a `let` needs a wider kind than its initializer gave it, and
 * with `mayBeBool`, it is given both booleans and numbers.
 */
export class Widen extends Error {
  constructor(
    readonly decl: number,
    readonly mayBeBool = false,
  ) {
    super('widen');
  }
}

/** Whether a value may be a boolean in JavaScript, where it would differ from 0 or 1. */
export const mayBeBool = (v: Val): boolean =>
  v.c ? typeof v.v === 'boolean' : v.k === 'bool' || v.b === true;

export type Label = 'if' | 'block' | 'break' | 'continue' | 'loop';
export type LocalBinding = Extract<Binding, { t: 'local' }>;
