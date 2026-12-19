/**
 * Translate an `eval` or `onTick` to a WebAssembly function, following the
 * simulator's JavaScript semantics exactly or not at all.
 *
 * Numbers are f64 by default, like JavaScript. A value is carried as a 32-bit
 * integer only where JavaScript itself has one: the result of a bitwise
 * operator, a comparison, or a port input (ports hold unsigned 32-bit values).
 * Anything the translator can't follow exactly throws `Untranslatable`, and the
 * engine runs that part through the interpreter's own wrapper instead.
 */

import {
  type AssignmentExpression,
  type BinaryExpression,
  type CallExpression,
  type Expression,
  type ForStatement,
  type Function as FunctionNode,
  type IfStatement,
  type MemberExpression,
  type ObjectExpression,
  type Pattern,
  type PrivateIdentifier,
  parse,
  type Statement,
  type SwitchStatement,
  type TemplateLiteral,
  type UnaryExpression,
  type UpdateExpression,
  type VariableDeclaration,
} from 'acorn';
import type { BehaviorFn } from '../../circuit/behavior.js';
import {
  BLOCK_VOID,
  type FuncDef,
  f64Const,
  i32Const,
  memArg,
  Op,
  T,
  truncSmallF64ToI32,
  uleb,
} from './wasm.js';

export class Untranslatable extends Error {}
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
const bitLength = (n: number) => (n <= 0 ? 0 : Math.floor(Math.log2(n)) + 1);
const constW = (v: JsConst): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffffff
    ? bitLength(v)
    : typeof v === 'boolean'
      ? 1
      : undefined;
const valW = (v: Val): number | undefined =>
  v.c ? constW(v.v) : v.k === 'bool' ? 1 : v.k === 'u32' ? (v.w ?? 32) : v.w;
const no = (why: string): never => {
  throw new Untranslatable(why);
};

type Kind = 'f64' | 'i32' | 'u32' | 'bool';
type JsConst = number | boolean | string | undefined;
/**
 * `w`, when known: the value is a non-negative integer below 2^w.
 * `u`: an f64 whose NaN stands for undefined (an unset argument, a read past
 * the end), which `??`, `typeof` and equality have to tell apart from a number.
 */
type Val = { c: true; v: JsConst } | { c: false; k: Kind; code: number[]; w?: number; u?: boolean };

type Binding =
  | { t: 'const'; v: JsConst }
  | { t: 'local'; idx: number; k: Kind; decl?: number; w?: number; u?: boolean }
  | ({ t: 'memory'; local: number; name: string } & MemorySpec)
  | { t: 'agg'; value: Agg }
  | { t: 'val'; v: Val };

/** A constant-shaped array or object whose leaves are values; `select` is one picked at runtime. */
type Agg =
  | { agg: 'array'; items: Elem[] }
  | { agg: 'object'; fields: Map<string, Elem> }
  | { agg: 'select'; idx: Val; options: Elem[] };
type Elem = Val | Agg;
const isAgg = (e: Elem): e is Agg => 'agg' in e;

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
}

export interface Translated {
  /** What to pass for each param, in order. Inputs are i32, scalar state f64, memory a byte address. */
  params: ParamSource[];
  /** eval: one i32 (the output's bits) per output. onTick: one f64 per scalar state key. */
  func: FuncDef;
  /** With `inlineBase`: the body to wrap in a block, the caller's locals it uses from the base, and where results land. */
  inline?: { body: number[]; locals: T[]; results: number[] };
}

/** Math functions whose result depends only on their arguments, folded when those are constant. */
const PURE_MATH = new Set([
  'abs',
  'acos',
  'acosh',
  'asin',
  'asinh',
  'atan',
  'atan2',
  'atanh',
  'cbrt',
  'ceil',
  'clz32',
  'cos',
  'cosh',
  'exp',
  'expm1',
  'floor',
  'fround',
  'hypot',
  'imul',
  'log',
  'log10',
  'log1p',
  'log2',
  'max',
  'min',
  'pow',
  'round',
  'sign',
  'sin',
  'sinh',
  'sqrt',
  'tan',
  'tanh',
  'trunc',
]);

const kindType = (k: Kind): T => (k === 'f64' ? T.f64 : T.i32);
const isInt = (k: Kind) => k !== 'f64';

/** Retry marker: a `let` needs a wider kind than its initializer gave it. */
class Widen extends Error {
  constructor(readonly decl: number) {
    super('widen');
  }
}

export function translate(spec: TranslateSpec): Translated {
  const src = `(${String(spec.fn)})`;
  let program: ReturnType<typeof parse>;
  try {
    program = parse(src, { ecmaVersion: 'latest' });
  } catch {
    return no('source does not parse (a method or a native function)');
  }
  const stmt = program.body[0];
  if (stmt?.type !== 'ExpressionStatement') return no('not a function');
  const fn = stmt.expression;
  if (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression') {
    return no('not a function expression');
  }
  const widened = new Set<number>();
  for (let attempt = 0; attempt < 32; attempt++) {
    try {
      return new FnTranslator(spec, widened).run(fn);
    } catch (e) {
      if (e instanceof Widen) widened.add(e.decl);
      else throw e;
    }
  }
  return no('local kinds did not settle');
}

type Label = 'if' | 'block' | 'break' | 'continue' | 'loop';
type LocalBinding = Extract<Binding, { t: 'local' }>;

class FnTranslator {
  private locals: T[] = [];
  private nParams = 0;
  private base: number;
  private resultLocals: number[] = [];
  private scopes: Map<string, Binding>[] = [];
  private labels: Label[] = [];
  private params: ParamSource[] = [];

  constructor(
    private spec: TranslateSpec,
    private widened: Set<number>,
  ) {
    this.base = spec.inlineBase ?? 0;
  }

  private local(t: T): number {
    this.locals.push(t);
    return this.base + this.nParams + this.locals.length - 1;
  }

  private lookup(name: string): Binding | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const b = this.scopes[i].get(name);
      if (b) return b;
    }
    return undefined;
  }

  run(fn: FunctionNode): Translated {
    if (fn.async || fn.generator) no('async or generator');
    if (fn.params.length > 1) no('more than one parameter');
    const top = new Map<string, Binding>();
    const prologue: number[] = [];
    const paramTypes: T[] = [];
    this.bindParams(fn, { top, paramTypes, prologue });
    // onTick may leave its one scalar state out of the result, which keeps the
    // old value, so it always receives that value.
    if (this.spec.role === 'onTick') {
      for (const key of this.spec.scalarState) {
        if (this.params.some((p) => p.from === 'state' && p.name === key)) continue;
        paramTypes.push(T.f64);
        this.params.push({ from: 'state', name: key });
      }
    }
    this.nParams = paramTypes.length;
    this.scopes = [top];
    const results =
      this.spec.role === 'eval'
        ? this.spec.outputNames.map(() => T.i32)
        : this.spec.scalarState.map(() => T.f64);
    if (this.spec.inlineBase !== undefined) this.resultLocals = results.map((t) => this.local(t));

    const body: number[] = [
      ...prologue,
      ...(fn.body.type === 'BlockStatement'
        ? [...this.block(fn.body.body), Op.unreachable]
        : this.returnValue(fn.body)),
    ];

    return {
      params: this.params,
      func: { type: { params: paramTypes, results }, locals: this.locals, body },
      inline:
        this.spec.inlineBase === undefined
          ? undefined
          : { body, locals: [...paramTypes, ...this.locals], results: this.resultLocals },
    };
  }

  /** The destructured parameter, `{ a, b, width: w = 8 }`: one binding per name. */
  private bindParams(
    fn: FunctionNode,
    into: { top: Map<string, Binding>; paramTypes: T[]; prologue: number[] },
  ): void {
    const param = fn.params[0];
    if (!param) return;
    if (param.type !== 'ObjectPattern') throw new Untranslatable('parameter is not destructured');
    for (const p of param.properties) {
      if (p.type !== 'Property' || p.computed)
        throw new Untranslatable('rest or computed parameter');
      let target: Pattern = p.value;
      let fallback: Expression | undefined;
      if (target.type === 'AssignmentPattern') {
        fallback = target.right;
        target = target.left;
      }
      if (target.type !== 'Identifier') throw new Untranslatable('nested destructuring');
      this.bindParam(propertyKey(p.key), target.name, fallback, into);
    }
  }

  /**
   * Bind one destructured name: state wins over an input, an input over an
   * argument, as the simulator merges them. Memory, state, inputs and runtime
   * arguments become parameters; any other argument is a constant.
   */
  private bindParam(
    key: string,
    name: string,
    fallback: Expression | undefined,
    into: { top: Map<string, Binding>; paramTypes: T[]; prologue: number[] },
  ): void {
    const { top, paramTypes } = into;
    const addParam = (type: T, from: ParamSource['from']) => {
      const idx = this.base + paramTypes.length;
      paramTypes.push(type);
      this.params.push({ from, name: key });
      return idx;
    };
    const mem = this.spec.memoryState.find((m) => m.name === key);
    if (mem) {
      top.set(name, { t: 'memory', local: addParam(T.i32, 'memory'), ...mem, name: key });
    } else if (this.spec.scalarState.includes(key)) {
      top.set(name, { t: 'local', idx: addParam(T.f64, 'state'), k: 'f64' });
    } else if (this.spec.inputNames.includes(key)) {
      // A port wins over an argument of the same name, as in the interpreter.
      const w = this.spec.inputWidths?.[key];
      top.set(name, { t: 'local', idx: addParam(T.i32, 'input'), k: 'u32', w });
    } else if (this.spec.runtimeArgs?.includes(key)) {
      const idx = addParam(T.f64, 'arg');
      // Unset, it arrives as NaN; a default replaces that, so only without one can it be undefined.
      top.set(name, { t: 'local', idx, k: 'f64', u: !fallback });
      if (fallback) into.prologue.push(...this.runtimeDefault(idx, fallback, top));
    } else {
      top.set(name, { t: 'const', v: this.constArg(key, fallback, top) });
    }
  }

  /** An absent runtime argument arrives as NaN, standing for undefined; its default replaces it. */
  private runtimeDefault(idx: number, fallback: Expression, top: Map<string, Binding>): number[] {
    this.scopes = [top];
    const d = this.expr(fallback);
    if (!d.c || typeof d.v !== 'number') return no('non-numeric default for a runtime argument');
    // biome-ignore format: one WebAssembly instruction per row
    return [
      Op.local_get, ...uleb(idx), Op.local_get, ...uleb(idx), Op.f64_ne,
      Op.if, BLOCK_VOID, ...f64Const(d.v), Op.local_set, ...uleb(idx), Op.end,
    ];
  }

  /** An argument folded in as a constant, or its default when the node doesn't set it. */
  private constArg(
    key: string,
    fallback: Expression | undefined,
    top: Map<string, Binding>,
  ): JsConst {
    const arg = this.spec.args[key];
    if (arg === undefined) {
      if (!fallback) return undefined;
      this.scopes = [top];
      const d = this.expr(fallback);
      return d.c ? d.v : no('non-constant default');
    }
    if (typeof arg === 'number' || typeof arg === 'boolean' || typeof arg === 'string') return arg;
    return no(`argument '${key}' is not a number`);
  }

  // ── statements ──────────────────────────────────────────────────────────

  private block(stmts: readonly Statement[]): number[] {
    this.scopes.push(new Map());
    const out = stmts.flatMap((s) => this.stmt(s));
    this.scopes.pop();
    return out;
  }

  private stmt(s: Statement): number[] {
    switch (s.type) {
      case 'BlockStatement':
        return this.block(s.body);
      case 'EmptyStatement':
        return [];
      case 'ExpressionStatement':
        return this.effect(s.expression);
      case 'VariableDeclaration':
        return this.varDecl(s);
      case 'IfStatement':
        return this.ifStmt(s);
      case 'ReturnStatement':
        if (!s.argument) return no('bare return');
        return this.returnValue(s.argument);
      case 'SwitchStatement':
        return this.switchStmt(s);
      case 'BreakStatement':
        if (s.label) no('labelled break');
        return [Op.br, ...uleb(this.depthOf('break'))];
      case 'ContinueStatement':
        if (s.label) no('labelled continue');
        return [Op.br, ...uleb(this.depthOf('continue'))];
      case 'ForStatement':
        return this.forStmt(s);
      case 'WhileStatement':
        return this.loop(s.test, s.body, undefined);
      default:
        return no(`statement ${s.type}`);
    }
  }

  private varDecl(s: VariableDeclaration): number[] {
    const out: number[] = [];
    const scope = this.scopes[this.scopes.length - 1];
    for (const d of s.declarations) {
      if (d.id.type !== 'Identifier') return no('destructuring declaration');
      const name = d.id.name;
      const init: Elem = d.init ? this.elem(d.init) : { c: true, v: undefined };
      if (isAgg(init)) scope.set(name, { t: 'agg', value: this.pin(init, out) });
      else if (init.c && s.kind === 'const') scope.set(name, { t: 'const', v: init.v });
      else scope.set(name, this.declareLocal(name, init, s.kind === 'const', d.start, out));
    }
    return out;
  }

  /** A variable held in a local: a `let`, or a `const` known only at run time. */
  private declareLocal(
    name: string,
    init: Val,
    isConst: boolean,
    decl: number,
    out: number[],
  ): LocalBinding {
    if (!init.c && init.u && !isConst)
      return no(`let '${name}' starts from a value that may be undefined`);
    let k: Kind = init.c ? (typeof init.v === 'boolean' ? 'bool' : 'f64') : init.k;
    if (!isConst && this.widened.has(decl)) k = 'f64';
    const idx = this.local(kindType(k));
    out.push(...this.as(init, k), Op.local_set, ...uleb(idx));
    // A const keeps what is known about its value; a let may be given anything later.
    const known = isConst && !init.c ? { w: init.w, u: init.u } : {};
    return { t: 'local', idx, k, decl: isConst ? undefined : decl, ...known };
  }

  private ifStmt(s: IfStatement): number[] {
    const test = this.test(this.expr(s.test));
    this.labels.push('if');
    const cons = this.stmt(s.consequent);
    const alt = s.alternate ? this.stmt(s.alternate) : [];
    this.labels.pop();
    const elseCode = alt.length ? [Op.else, ...alt] : [];
    return [...test, Op.if, BLOCK_VOID, ...cons, ...elseCode, Op.end];
  }

  private forStmt(s: ForStatement): number[] {
    this.scopes.push(new Map());
    let init: number[] = [];
    if (s.init)
      init = s.init.type === 'VariableDeclaration' ? this.stmt(s.init) : this.effect(s.init);
    const out = [...init, ...this.loop(s.test ?? undefined, s.body, s.update ?? undefined)];
    this.scopes.pop();
    return out;
  }

  private depthOf(kind: 'break' | 'continue'): number {
    for (let i = this.labels.length - 1; i >= 0; i--) {
      if (this.labels[i] === kind) return this.labels.length - 1 - i;
    }
    return no(`${kind} outside a loop or switch`);
  }

  private loop(
    test: Expression | undefined,
    body: Statement,
    update: Expression | undefined,
  ): number[] {
    this.labels.push('break', 'loop');
    const testCode = test ? [...this.test(this.expr(test)), Op.i32_eqz, Op.br_if, ...uleb(1)] : [];
    this.labels.push('continue');
    const bodyCode = this.stmt(body);
    this.labels.pop();
    const updateCode = update ? this.effect(update) : [];
    this.labels.pop();
    this.labels.pop();
    return [
      Op.block,
      BLOCK_VOID,
      Op.loop,
      BLOCK_VOID,
      ...testCode,
      Op.block,
      BLOCK_VOID,
      ...bodyCode,
      Op.end,
      ...updateCode,
      Op.br,
      ...uleb(0),
      Op.end,
      Op.end,
    ];
  }

  private switchStmt(s: SwitchStatement): number[] {
    const disc = this.expr(s.discriminant);
    const n = s.cases.length;
    // The discriminant, held in a local of its own kind.
    let discVal: Val = disc;
    const pre: number[] = [];
    if (!disc.c) {
      const idx = this.local(kindType(disc.k));
      pre.push(...disc.code, Op.local_set, ...uleb(idx));
      discVal = { c: false, k: disc.k, code: [Op.local_get, ...uleb(idx)] };
    }
    // Blocks: $end, then one per case, innermost first in dispatch.
    this.labels.push('break');
    for (let i = 0; i < n; i++) this.labels.push('block');
    const dispatch: number[] = [];
    let defaultIndex = -1;
    s.cases.forEach((c, i) => {
      if (!c.test) {
        defaultIndex = i;
        return;
      }
      const eq = this.binary('===', discVal, this.expr(c.test));
      if (eq.c) {
        if (eq.v) dispatch.push(Op.br, ...uleb(i));
      } else {
        dispatch.push(...this.test(eq), Op.br_if, ...uleb(i));
      }
    });
    dispatch.push(Op.br, ...uleb(defaultIndex >= 0 ? defaultIndex : n));
    const out: number[] = [...pre, Op.block, BLOCK_VOID];
    for (let i = 0; i < n; i++) out.push(Op.block, BLOCK_VOID);
    out.push(...dispatch);
    this.scopes.push(new Map());
    for (let i = 0; i < n; i++) {
      out.push(Op.end);
      this.labels.pop();
      for (const st of s.cases[i].consequent) out.push(...this.stmt(st));
    }
    this.scopes.pop();
    out.push(Op.end);
    this.labels.pop();
    return out;
  }

  private returnValue(arg: Expression): number[] {
    if (arg.type !== 'ObjectExpression')
      return no('returns something other than an object literal');
    const props = this.objectProps(arg);
    const out = this.spec.role === 'eval' ? this.evalResults(props) : this.tickResults(props);
    if (this.spec.inlineBase === undefined) {
      out.push(Op.return);
    } else {
      for (let k = this.resultLocals.length - 1; k >= 0; k--)
        out.push(Op.local_set, ...uleb(this.resultLocals[k]));
      out.push(Op.br, ...uleb(this.labels.length));
    }
    return out;
  }

  /** eval's outputs, evaluated in source order and returned in output order. */
  private evalResults(props: [string, Expression][]): number[] {
    const out: number[] = [];
    const temps = new Map<string, number>();
    for (const [key, value] of props) {
      const v = this.expr(value);
      const idx = this.local(T.i32);
      out.push(...this.bits(v), Op.local_set, ...uleb(idx));
      temps.set(key, idx);
    }
    for (const name of this.spec.outputNames) {
      const idx = temps.get(name);
      if (idx === undefined) return no(`return leaves out output '${name}'`);
      out.push(Op.local_get, ...uleb(idx));
    }
    return out;
  }

  /** onTick's next scalar state; memory must come back as the memory it was given. */
  private tickResults(props: [string, Expression][]): number[] {
    for (const [key, value] of props) {
      if (!this.spec.memoryState.some((m) => m.name === key)) continue;
      const b = value.type === 'Identifier' ? this.lookup(value.name) : undefined;
      if (b?.t !== 'memory' || b.name !== key) return no(`returns a new value for memory '${key}'`);
    }
    const out: number[] = [];
    const temps = new Map<string, number>();
    for (const [key, value] of props) {
      if (!this.spec.scalarState.includes(key)) continue;
      const idx = this.local(T.f64);
      out.push(...this.f64(this.expr(value)), Op.local_set, ...uleb(idx));
      temps.set(key, idx);
    }
    for (const name of this.spec.scalarState) {
      const idx = temps.get(name);
      if (idx !== undefined) out.push(Op.local_get, ...uleb(idx));
      // One scalar state field left out keeps its value.
      else if (this.spec.scalarState.length === 1) out.push(...this.findStateParam(name));
      else return no(`return leaves out state '${name}'`);
    }
    return out;
  }

  private findStateParam(name: string): number[] {
    const i = this.params.findIndex((p) => p.from === 'state' && p.name === name);
    return i >= 0
      ? [Op.local_get, ...uleb(this.base + i)]
      : no(`state '${name}' is not a parameter`);
  }

  private objectProps(o: ObjectExpression): [string, Expression][] {
    return o.properties.map((p) => {
      if (p.type !== 'Property' || p.computed || p.kind !== 'init')
        return no('spread or computed key');
      return [propertyKey(p.key), p.value as Expression];
    });
  }

  /** An expression evaluated for its effect: assignments and updates. */
  private effect(e: Expression): number[] {
    if (e.type === 'AssignmentExpression') return this.assign(e, false).code;
    if (e.type === 'UpdateExpression') return this.update(e, false).code;
    const v = this.expr(e);
    return v.c ? [] : [...v.code, Op.drop];
  }

  // ── assignment ──────────────────────────────────────────────────────────

  private assign(e: AssignmentExpression, keep: boolean): { code: number[]; val?: Val } {
    const target = e.left;
    if (target.type === 'MemberExpression') return this.memoryStore(target, e, keep);
    if (target.type !== 'Identifier') return no('assignment target');
    const b = this.lookup(target.name);
    if (b?.t !== 'local')
      return no(`assigns to '${target.name}' (a constant, an argument or memory)`);
    const rhs = this.expr(e.right);
    const value: Val =
      e.operator === '='
        ? rhs
        : this.binary(
            e.operator.slice(0, -1),
            { c: false, k: b.k, code: [Op.local_get, ...uleb(b.idx)] },
            rhs,
          );
    return this.storeLocal(b, value, keep);
  }

  private storeLocal(b: Extract<Binding, { t: 'local' }>, value: Val, keep: boolean) {
    if (b.u) return no('assigns to an argument that may be undefined');
    if (!value.c && value.u) return no('assigns a value that may be undefined');
    if (!value.c && value.k !== b.k && b.k !== 'f64') {
      if (b.decl === undefined) return no('parameter reassigned with a different kind');
      throw new Widen(b.decl);
    }
    if (value.c && b.k !== 'f64') {
      const v = value.v;
      const fits =
        b.k === 'bool'
          ? typeof v === 'boolean'
          : typeof v === 'number' &&
            Number.isInteger(v) &&
            (b.k === 'i32' ? (v | 0) === v : v >>> 0 === v);
      if (!fits) {
        if (b.decl === undefined) return no('parameter reassigned with a different kind');
        throw new Widen(b.decl);
      }
    }
    const code = [...this.as(value, b.k), keep ? Op.local_tee : Op.local_set, ...uleb(b.idx)];
    return { code, val: { c: false as const, k: b.k, code } };
  }

  private update(e: UpdateExpression, keep: boolean): { code: number[]; val?: Val } {
    if (e.argument.type !== 'Identifier') return no('update of a non-variable');
    const b = this.lookup(e.argument.name);
    if (b?.t !== 'local') return no('update of a constant');
    if (b.k !== 'f64') {
      if (b.decl === undefined) return no('update of a parameter');
      throw new Widen(b.decl);
    }
    if (keep && !e.prefix) return no('postfix update used as a value');
    const code = [
      Op.local_get,
      ...uleb(b.idx),
      ...f64Const(1),
      e.operator === '++' ? Op.f64_add : Op.f64_sub,
    ];
    return this.storeLocal(b, { c: false, k: 'f64', code }, keep);
  }

  private memoryStore(target: MemberExpression, e: AssignmentExpression, keep: boolean) {
    if (this.spec.role !== 'onTick') return no('eval writes memory');
    if (keep) return no('memory write used as a value');
    const mem = this.memoryOf(target);
    if (e.operator !== '=') return no('compound memory write');
    const idx = this.expr(target.property as Expression);
    const rhs = this.expr(e.right);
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
    if (!idx.c && idx.k === 'u32') {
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

  // ── arrays and objects ──────────────────────────────────────────────────

  /** An expression that may be an array or object of values. */
  private elem(e: Expression): Elem {
    switch (e.type) {
      case 'ArrayExpression':
        return {
          agg: 'array',
          items: e.elements.map((x) =>
            x && x.type !== 'SpreadElement' ? this.elem(x) : no('hole or spread'),
          ),
        };
      case 'ObjectExpression':
        return {
          agg: 'object',
          fields: new Map(this.objectProps(e).map(([k, v]) => [k, this.elem(v)])),
        };
      case 'Identifier': {
        const b = this.lookup(e.name);
        return b?.t === 'agg' ? b.value : this.expr(e);
      }
      case 'MemberExpression':
        return this.memberElem(e);
      case 'CallExpression':
        return this.mapCall(e) ?? this.expr(e);
      default:
        return this.expr(e);
    }
  }

  /** `memory[i]`, `arr[k]`, `obj.field`, or `arr[i]` picked at run time. */
  private memberElem(e: MemberExpression): Elem {
    if (e.object.type === 'Identifier' && this.lookup(e.object.name)?.t === 'memory')
      return this.memoryLoad(e);
    if (e.object.type === 'Super') return no('super');
    const obj = this.elem(e.object);
    if (!isAgg(obj)) return no('property of a number');
    if (!e.computed) {
      if (e.property.type !== 'Identifier') return no('property name');
      return this.member(obj, e.property.name);
    }
    const key = this.expr(e.property as Expression);
    if (key.c) return this.member(obj, key.v);
    if (obj.agg !== 'array') return no('runtime key into an object');
    return { agg: 'select', idx: key, options: obj.items };
  }

  /** `arr.map(x => expr)` over a constant-shaped array, expanded element by element. */
  private mapCall(e: CallExpression): Elem | undefined {
    const c = e.callee;
    const isMap =
      c.type === 'MemberExpression' &&
      !c.computed &&
      c.property.type === 'Identifier' &&
      c.property.name === 'map';
    if (!isMap) return undefined;
    const arr = this.elem(c.object as Expression);
    const f = e.arguments[0];
    if (!isAgg(arr) || arr.agg !== 'array') return no('.map of a non-array');
    if (!f || (f.type !== 'ArrowFunctionExpression' && f.type !== 'FunctionExpression'))
      return no('.map callback');
    const [param] = f.params;
    if (f.body.type === 'BlockStatement' || f.params.length !== 1 || param.type !== 'Identifier')
      return no('.map callback is not a one-parameter expression');
    const body = f.body;
    const items = arr.items.map((item) => {
      const binding: Binding = isAgg(item) ? { t: 'agg', value: item } : { t: 'val', v: item };
      this.scopes.push(new Map([[param.name, binding]]));
      const r = this.elem(body);
      this.scopes.pop();
      return r;
    });
    return { agg: 'array', items };
  }

  private member(obj: Agg, key: JsConst): Elem {
    switch (obj.agg) {
      case 'array': {
        if (typeof key !== 'number' || !Number.isInteger(key) || key < 0)
          return no(`array key ${String(key)}`);
        return obj.items[key] ?? { c: true, v: undefined };
      }
      case 'object':
        return obj.fields.get(String(key)) ?? { c: true, v: undefined };
      case 'select':
        return {
          agg: 'select',
          idx: obj.idx,
          options: obj.options.map((o) =>
            isAgg(o) ? this.member(o, key) : no('property of a number'),
          ),
        };
    }
  }

  /** An element picked by a runtime index: a chain of comparisons; past the end is undefined. */
  private selectVal(a: Agg): Val {
    if (a.agg !== 'select') return no('array or object used as a value');
    const t = this.local(T.f64);
    const code = [...this.f64(a.idx), Op.local_set, ...uleb(t)];
    const chain = (k: number): number[] => {
      if (k >= a.options.length) return f64Const(Number.NaN);
      const o = a.options[k];
      const v = isAgg(o) ? this.selectVal(o) : o;
      return [
        Op.local_get,
        ...uleb(t),
        ...f64Const(k),
        Op.f64_eq,
        Op.if,
        T.f64,
        ...this.f64(v),
        Op.else,
        ...chain(k + 1),
        Op.end,
      ];
    };
    return { c: false, k: 'f64', u: true, code: [...code, ...chain(0)] };
  }

  /** Evaluate an aggregate's runtime leaves once, into locals. */
  private pin(a: Agg, out: number[]): Agg {
    const leaf = (e: Elem): Elem => {
      if (isAgg(e)) return this.pin(e, out);
      if (e.c) return e;
      const idx = this.local(kindType(e.k));
      out.push(...e.code, Op.local_set, ...uleb(idx));
      return { c: false, k: e.k, code: [Op.local_get, ...uleb(idx)] };
    };
    switch (a.agg) {
      case 'array':
        return { agg: 'array', items: a.items.map(leaf) };
      case 'object':
        return { agg: 'object', fields: new Map([...a.fields].map(([k, v]) => [k, leaf(v)])) };
      case 'select':
        return { agg: 'select', idx: leaf(a.idx) as Val, options: a.options.map(leaf) };
    }
  }

  private memoryOf(m: MemberExpression): Extract<Binding, { t: 'memory' }> {
    if (!m.computed || m.object.type !== 'Identifier') return no('property access');
    const b = this.lookup(m.object.name);
    if (b?.t !== 'memory') return no(`indexes '${m.object.name}', which is not a memory`);
    return b;
  }

  // ── expressions ─────────────────────────────────────────────────────────

  private expr(e: Expression): Val {
    switch (e.type) {
      case 'Literal':
        if (
          typeof e.value === 'number' ||
          typeof e.value === 'boolean' ||
          typeof e.value === 'string'
        )
          return { c: true, v: e.value };
        return no('literal');
      case 'Identifier':
        return this.identifier(e.name);
      case 'TemplateLiteral':
        return this.template(e);
      case 'UnaryExpression':
        return this.unary(e.operator, this.expr(e.argument));
      case 'BinaryExpression':
        if (e.left.type === 'PrivateIdentifier') return no('private name');
        return this.typeofTest(e) ?? this.binary(e.operator, this.expr(e.left), this.expr(e.right));
      case 'LogicalExpression':
        return this.logical(e.operator, e.left, e.right);
      case 'ConditionalExpression': {
        const t = this.expr(e.test);
        if (t.c) return this.expr(t.v ? e.consequent : e.alternate);
        return this.choose(this.test(t), this.expr(e.consequent), this.expr(e.alternate));
      }
      case 'MemberExpression': {
        const v = this.elem(e);
        return isAgg(v) ? this.selectVal(v) : v;
      }
      case 'CallExpression':
        return this.call(e);
      case 'AssignmentExpression':
        return this.assign(e, true).val ?? no('assignment value');
      case 'UpdateExpression':
        return this.update(e, true).val ?? no('update value');
      case 'ArrayExpression':
      case 'ObjectExpression':
        return no('array or object used as a value');
      default:
        return no(`expression ${e.type}`);
    }
  }

  private identifier(name: string): Val {
    if (name === 'undefined') return { c: true, v: undefined };
    const b = this.lookup(name);
    if (!b) return no(`unknown name '${name}'`);
    switch (b.t) {
      case 'const':
        return { c: true, v: b.v };
      case 'memory':
        return no('memory used as a value');
      case 'agg':
        return no('array or object used as a value');
      case 'val':
        return b.v;
      default:
        return { c: false, k: b.k, code: [Op.local_get, ...uleb(b.idx)], w: b.w, u: b.u };
    }
  }

  /** A template literal of constants folds to a string (used for computed names). */
  private template(e: TemplateLiteral): Val {
    const parts = e.expressions.map((x) => this.expr(x as Expression));
    let s = e.quasis[0].value.cooked ?? '';
    parts.forEach((p, i) => {
      if (!p.c) no('template with a runtime value');
      s += String(p.c ? p.v : '') + (e.quasis[i + 1].value.cooked ?? '');
    });
    return { c: true, v: s };
  }

  private memoryLoad(e: MemberExpression): Val {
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
    if (!idx.c && idx.k === 'u32') {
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

  private call(e: CallExpression): Val {
    const callee = e.callee;
    if (
      callee.type !== 'MemberExpression' ||
      callee.computed ||
      callee.object.type !== 'Identifier' ||
      callee.object.name !== 'Math' ||
      callee.property.type !== 'Identifier' ||
      this.lookup('Math')
    ) {
      return no('calls a function');
    }
    const args = e.arguments.map((a) => (a.type === 'SpreadElement' ? no('spread') : this.expr(a)));
    const name = callee.property.name;
    if (args.every((a) => a.c)) {
      // Only pure functions fold; Math.random() must not become one number.
      if (!PURE_MATH.has(name)) return no(`Math.${name}`);
      const f = (Math as unknown as Record<string, (...xs: unknown[]) => number>)[name];
      return { c: true, v: f(...args.map((a) => (a.c ? a.v : 0))) };
    }
    const one = (op: number): Val => {
      if (args.length !== 1) no(`Math.${name} arity`);
      return { c: false, k: 'f64', code: [...this.f64(args[0]), op] };
    };
    switch (name) {
      case 'floor':
        return one(Op.f64_floor);
      case 'ceil':
        return one(Op.f64_ceil);
      case 'trunc':
        return one(Op.f64_trunc);
      case 'abs':
        return one(Op.f64_abs);
      case 'imul':
        if (args.length !== 2) no('Math.imul arity');
        return {
          c: false,
          k: 'i32',
          code: [...this.bits(args[0]), ...this.bits(args[1]), Op.i32_mul],
        };
      case 'min':
      case 'max': {
        if (args.length < 1) no(`Math.${name} arity`);
        const code = this.f64(args[0]);
        for (const a of args.slice(1))
          code.push(...this.f64(a), name === 'min' ? Op.f64_min : Op.f64_max);
        return { c: false, k: 'f64', code };
      }
      default:
        return no(`Math.${name}`);
    }
  }

  /**
   * `typeof x === 'number'` where x may be undefined: whether it is NaN, which
   * stands for undefined there. Anything else folds as usual.
   */
  private typeofTest(e: BinaryExpression): Val | undefined {
    if (!['===', '!==', '==', '!='].includes(e.operator)) return undefined;
    const sides = [e.left, e.right];
    const t = sides.findIndex((x) => x.type === 'UnaryExpression' && x.operator === 'typeof');
    const lit = sides[1 - t];
    if (t < 0 || lit.type !== 'Literal' || typeof lit.value !== 'string') return undefined;
    const x = this.expr((sides[t] as UnaryExpression).argument);
    if (x.c || !x.u) return undefined;
    const negate = e.operator.startsWith('!');
    if (lit.value !== 'number' && lit.value !== 'undefined') return { c: true, v: negate };
    const t1 = this.local(T.f64);
    // x === x: a number. Compared with 'undefined', the reverse.
    const isNumber = [...x.code, Op.local_tee, ...uleb(t1), Op.local_get, ...uleb(t1), Op.f64_eq];
    const wantNumber = (lit.value === 'number') !== negate;
    return { c: false, k: 'bool', code: wantNumber ? isNumber : [...isNumber, Op.i32_eqz] };
  }

  private unary(op: string, a: Val): Val {
    if (a.c) {
      const v = a.v;
      switch (op) {
        case '-':
          return { c: true, v: -Number(v) };
        case '+':
          return { c: true, v: Number(v) };
        case '~':
          return { c: true, v: ~Number(v) };
        case '!':
          return { c: true, v: !v };
        case 'typeof':
          return { c: true, v: typeof v };
        case 'void':
          return { c: true, v: undefined };
        default:
          return no(`unary ${op}`);
      }
    }
    switch (op) {
      case '-':
        return { c: false, k: 'f64', code: [...this.f64(a), Op.f64_neg] };
      case '+':
        return { c: false, k: 'f64', code: this.f64(a) };
      case '~':
        return { c: false, k: 'i32', code: [...this.bits(a), ...i32Const(-1), Op.i32_xor] };
      case '!':
        return { c: false, k: 'bool', code: [...this.test(a), Op.i32_eqz] };
      case 'typeof':
        if (a.u)
          return no(
            "typeof of a value that may be undefined, other than compared with 'number' or 'undefined'",
          );
        return { c: true, v: a.k === 'bool' ? 'boolean' : 'number' };
      default:
        return no(`unary ${op}`);
    }
  }

  private binary(op: string, a: Val, b: Val): Val {
    if (a.c && b.c) return { c: true, v: foldBinary(op, a.v, b.v) };
    switch (op) {
      case '+':
      case '-':
      case '*':
      case '/':
        return this.arithmetic(op, a, b);
      case '%':
        return this.remainder(a, b);
      case '**':
        return no('** with a runtime operand');
      case '&':
      case '|':
      case '^':
      case '<<':
      case '>>':
      case '>>>':
        return this.bitwise(op, a, b);
      case '<':
      case '>':
      case '<=':
      case '>=':
        return this.compare(op, a, b);
      case '===':
      case '!==':
      case '==':
      case '!=':
        return this.equality(op, a, b);
      default:
        return no(`binary ${op}`);
    }
  }

  private arithmetic(op: '+' | '-' | '*' | '/', a: Val, b: Val): Val {
    const isString = (v: Val) => v.c && typeof v.v === 'string';
    if (isString(a) || isString(b)) return no('string arithmetic');
    const o = { '+': Op.f64_add, '-': Op.f64_sub, '*': Op.f64_mul, '/': Op.f64_div }[op];
    return { c: false, k: 'f64', code: [...this.f64(a), ...this.f64(b), o] };
  }

  /** JS % on integers below 2^53 is exact; i64 remainder matches it, and a zero divisor gives NaN. */
  private remainder(a: Val, b: Val): Val {
    if (!this.isIntegral(a) || !this.isIntegral(b))
      return no('% of a value that may be fractional');
    const y = this.local(T.f64);
    const toI64 = [0xfc, 6]; // i64.trunc_sat_f64_s
    // biome-ignore format: one WebAssembly instruction per row
    const code = [
      ...this.f64(b), Op.local_tee, ...uleb(y), ...f64Const(0), Op.f64_eq,
      Op.if, T.f64, ...f64Const(Number.NaN),
      Op.else, ...this.f64(a), ...toI64, Op.local_get, ...uleb(y), ...toI64, Op.i64_rem_s, Op.f64_convert_i64_s,
      Op.end,
    ];
    return { c: false, k: 'f64', code };
  }

  private bitwise(op: '&' | '|' | '^' | '<<' | '>>' | '>>>', a: Val, b: Val): Val {
    const o = {
      '&': Op.i32_and,
      '|': Op.i32_or,
      '^': Op.i32_xor,
      '<<': Op.i32_shl,
      '>>': Op.i32_shr_s,
      '>>>': Op.i32_shr_u,
    }[op];
    const code = [...this.bits(a), ...this.bits(b), o];
    return { c: false, k: op === '>>>' ? 'u32' : 'i32', code, w: bitwiseWidth(op, a, b) };
  }

  private equality(op: '===' | '!==' | '==' | '!=', a: Val, b: Val): Val {
    const ka = a.c ? constKind(a.v) : a.k;
    const kb = b.c ? constKind(b.v) : b.k;
    if (ka === 'other' || kb === 'other') return no('equality with a string or undefined');
    if ((!a.c && a.u && !b.c) || (!b.c && b.u && !a.c))
      return no('compares a value that may be undefined with another value known only at run time');
    if (op.length === 3 && (ka === 'bool') !== (kb === 'bool')) {
      // An f64 may hold a boolean (a let given both); only a known number is never === a boolean.
      if (ka === 'f64' && !a.c) return no('compares a boolean with a value that may be one');
      if (kb === 'f64' && !b.c) return no('compares a boolean with a value that may be one');
      return { c: true, v: op === '!==' };
    }
    return this.compare(op.startsWith('!') ? '!=' : '==', a, b);
  }

  private isIntegral(v: Val): boolean {
    return v.c ? typeof v.v === 'number' && Number.isInteger(v.v) : isInt(v.k);
  }

  private compare(op: string, a: Val, b: Val): Val {
    const ka = a.c ? undefined : a.k;
    const kb = b.c ? undefined : b.k;
    // Both sides the same signedness of 32-bit integer: compare as integers.
    const intKind = (k: Kind | undefined): 's' | 'u' | undefined =>
      k === 'i32' ? 's' : k === 'u32' || k === 'bool' ? 'u' : undefined;
    let mode: 's' | 'u' | 'f' = 'f';
    const sa = intKind(ka);
    const sb = intKind(kb);
    const fitsConst = (c: Val, m: 's' | 'u') =>
      c.c &&
      typeof c.v === 'number' &&
      Number.isInteger(c.v) &&
      (m === 's' ? (c.v | 0) === c.v : c.v >>> 0 === c.v);
    if (sa && sb && sa === sb) mode = sa;
    else if (sa && b.c && fitsConst(b, sa)) mode = sa;
    else if (sb && a.c && fitsConst(a, sb)) mode = sb;
    if (mode === 'f') {
      const o = {
        '<': Op.f64_lt,
        '>': Op.f64_gt,
        '<=': Op.f64_le,
        '>=': Op.f64_ge,
        '==': Op.f64_eq,
        '!=': Op.f64_ne,
      }[op];
      if (o === undefined) return no(`compare ${op}`);
      return { c: false, k: 'bool', code: [...this.f64(a), ...this.f64(b), o] };
    }
    const s = mode === 's';
    const o = {
      '<': s ? Op.i32_lt_s : Op.i32_lt_u,
      '>': s ? Op.i32_gt_s : Op.i32_gt_u,
      '<=': s ? Op.i32_le_s : Op.i32_le_u,
      '>=': s ? Op.i32_ge_s : Op.i32_ge_u,
      '==': Op.i32_eq,
      '!=': Op.i32_ne,
    }[op];
    if (o === undefined) return no(`compare ${op}`);
    return { c: false, k: 'bool', code: [...this.bits(a), ...this.bits(b), o] };
  }

  private logical(op: string, left: Expression, right: Expression): Val {
    const a = this.expr(left);
    if (op === '??') {
      if (a.c) return a.v === undefined ? this.expr(right) : a;
      if (!a.u) return a; // a runtime number is never null or undefined
      // NaN stands for undefined here.
      const t = this.local(T.f64);
      const held: Val = { c: false, k: 'f64', code: [Op.local_get, ...uleb(t)] };
      const isUndefined = [
        ...a.code,
        Op.local_tee,
        ...uleb(t),
        Op.local_get,
        ...uleb(t),
        Op.f64_ne,
      ];
      return this.choose(isUndefined, this.expr(right), held);
    }
    if (a.c) {
      const truthy = Boolean(a.v);
      if (op === '&&') return truthy ? this.expr(right) : a;
      return truthy ? a : this.expr(right);
    }
    const b = this.expr(right);
    const k: Kind = !b.c && b.k === a.k ? a.k : this.constFits(b, a.k) ? a.k : 'f64';
    const tmp = this.local(kindType(k));
    const held: Val = { c: false, k, code: [Op.local_get, ...uleb(tmp)] };
    const code = [
      ...this.as(a, k),
      Op.local_set,
      ...uleb(tmp),
      ...this.test(held),
      Op.if,
      kindType(k),
    ];
    if (op === '&&') code.push(...this.as(b, k), Op.else, Op.local_get, ...uleb(tmp));
    else code.push(Op.local_get, ...uleb(tmp), Op.else, ...this.as(b, k));
    code.push(Op.end);
    return { c: false, k, code };
  }

  private constFits(v: Val, k: Kind): boolean {
    if (!v.c) return false;
    if (k === 'f64') return typeof v.v === 'number';
    if (k === 'bool') return typeof v.v === 'boolean';
    return (
      typeof v.v === 'number' &&
      Number.isInteger(v.v) &&
      (k === 'i32' ? (v.v | 0) === v.v : v.v >>> 0 === v.v)
    );
  }

  private choose(test: number[], a: Val, b: Val): Val {
    let k: Kind;
    if (!a.c && !b.c) k = a.k === b.k ? a.k : 'f64';
    else if (!a.c) k = this.constFits(b, a.k) ? a.k : 'f64';
    else if (!b.c) k = this.constFits(a, b.k) ? b.k : 'f64';
    else
      k =
        typeof a.v === 'boolean' && typeof b.v === 'boolean' ? 'bool' : this.intConstKind(a.v, b.v);
    const wa = valW(a);
    const wb = valW(b);
    const mayBeUndefined = (v: Val) => (v.c ? v.v === undefined : v.u === true);
    return {
      c: false,
      k,
      w: wa !== undefined && wb !== undefined ? Math.max(wa, wb) : undefined,
      u: k === 'f64' && (mayBeUndefined(a) || mayBeUndefined(b)) ? true : undefined,
      code: [...test, Op.if, kindType(k), ...this.as(a, k), Op.else, ...this.as(b, k), Op.end],
    };
  }

  /** Two constants on either side of a ?: stay integers when both fit. */
  private intConstKind(a: JsConst, b: JsConst): Kind {
    const u = (x: JsConst) => typeof x === 'number' && Number.isInteger(x) && x >>> 0 === x;
    return u(a) && u(b) ? 'u32' : 'f64';
  }

  // ── conversions ─────────────────────────────────────────────────────────

  private as(v: Val, k: Kind): number[] {
    if (k === 'f64') return this.f64(v);
    if (v.c) {
      if (!this.constFits(v, k))
        throw new Error(`internal: constant ${String(v.v)} does not fit ${k}`);
      return i32Const(Number(v.v));
    }
    if (v.k === k) return v.code;
    return no(`internal: ${v.k} as ${k}`);
  }

  private f64(v: Val): number[] {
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
  private bits(v: Val): number[] {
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
  private test(v: Val): number[] {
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
}

/** Bits known to bound a bitwise result: `x & 0xff` fits 8, `x >>> 0` fits 32. */
function bitwiseWidth(op: string, a: Val, b: Val): number | undefined {
  const wa = valW(a);
  const wb = valW(b);
  // The operators work on signed 32-bit values, so a 32-bit operand may come
  // out negative: only '>>>' gives an unsigned 32-bit result.
  const below31 = (x: number | undefined) => (x !== undefined && x < 32 ? x : undefined);
  const na = below31(wa);
  const nb = below31(wb);
  let w: number | undefined;
  if (op === '&') w = na !== undefined && nb !== undefined ? Math.min(na, nb) : (na ?? nb);
  else if ((op === '|' || op === '^') && na !== undefined && nb !== undefined) w = Math.max(na, nb);
  else if (op === '>>>') w = b.c && typeof b.v === 'number' ? 32 - (b.v & 31) : 32;
  else if (op === '>>') w = na;
  return w;
}

/** A non-computed property key's name. */
function propertyKey(key: Expression | PrivateIdentifier): string {
  if (key.type === 'Identifier') return key.name;
  if (key.type === 'Literal') return String(key.value);
  return no('property key');
}

function constKind(v: JsConst): Kind | 'other' {
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'number') return 'f64';
  return 'other';
}

function foldBinary(op: string, a: JsConst, b: JsConst): JsConst {
  const x = a as number;
  const y = b as number;
  switch (op) {
    case '+':
      return (a as string) + (b as string);
    case '-':
      return x - y;
    case '*':
      return x * y;
    case '/':
      return x / y;
    case '%':
      return x % y;
    case '**':
      return x ** y;
    case '&':
      return x & y;
    case '|':
      return x | y;
    case '^':
      return x ^ y;
    case '<<':
      return x << y;
    case '>>':
      return x >> y;
    case '>>>':
      return x >>> y;
    case '<':
      return x < y;
    case '>':
      return x > y;
    case '<=':
      return x <= y;
    case '>=':
      return x >= y;
    case '===':
      return a === b;
    case '!==':
      return a !== b;
    case '==':
      return a === b || (typeof a !== typeof b && Number(a) === Number(b));
    case '!=':
      return !(a === b || (typeof a !== typeof b && Number(a) === Number(b)));
    default:
      return no(`fold ${op}`);
  }
}
