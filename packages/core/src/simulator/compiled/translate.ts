/**
 * Translate an `eval` or `onTick` to a WebAssembly function, following the
 * simulator's JavaScript semantics exactly or not at all.
 *
 * Numbers are f64 by default, like JavaScript. A value is carried as a 32-bit
 * integer only where JavaScript itself has one: the result of a bitwise
 * operator, a comparison, or a port input (ports hold unsigned 32-bit values).
 * Anything the translator can't follow exactly throws `Untranslatable`, which
 * the engine reports as a CompileError naming the part and the line.
 *
 * The translator is one class built in layers, each in `translate/` and each
 * extending the one before: `base` (locals, scopes, converting between kinds),
 * `expressions`, `memory`, `objects` (constant arrays and objects) and
 * `statements`. This file parses the function and binds its parameter.
 */

import { type Expression, type Function as FunctionNode, type Pattern, parse } from 'acorn';
import { propertyKey } from './translate/objects.js';
import { Statements } from './translate/statements.js';
import {
  type Binding,
  type JsConst,
  no,
  type ParamSource,
  type Translated,
  type TranslateSpec,
  Untranslatable,
  Widen,
} from './translate/types.js';
import { BLOCK_VOID, f64Const, Op, T, uleb } from './wasm.js';

export type { MemorySpec, ParamSource, Translated, TranslateSpec } from './translate/types.js';
export { LOOP_LIMIT, NarrowFail, Untranslatable } from './translate/types.js';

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
  const mixed = new Set<number>();
  for (let attempt = 0; attempt < 32; attempt++) {
    try {
      return new FnTranslator(spec, widened, mixed).run(fn);
    } catch (e) {
      if (e instanceof Untranslatable) throw withLine(e, src);
      if (!(e instanceof Widen)) throw e;
      widened.add(e.decl);
      if (e.mayBeBool) mixed.add(e.decl);
    }
  }
  return no('local kinds did not settle');
}

/** Line and column (from 1) of an error's position in the function's source; `src` adds one '('. */
function withLine(e: Untranslatable, src: string): Untranslatable {
  if (e.at === undefined || e.line !== undefined) return e;
  const before = src.slice(1, e.at);
  e.line = before.split('\n').length;
  e.column = before.length - before.lastIndexOf('\n');
  e.message = `${e.message} (line ${e.line})`;
  return e;
}

class FnTranslator extends Statements {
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
      // Every path returns; the end is never reached, which `unreachable` tells the validator.
      ...(fn.body.type === 'BlockStatement' ? this.block(fn.body.body) : this.returnValue(fn.body)),
      Op.unreachable,
    ];

    return {
      params: this.params,
      reads: [...this.inputsRead],
      func: { type: { params: paramTypes, results }, locals: this.locals, body },
      inline:
        this.spec.inlineBase === undefined
          ? undefined
          : { body, locals: [...paramTypes, ...this.locals], results: this.resultLocals },
    };
  }

  /**
   * The parameter: destructured, `{ a, b, width: w = 8 }`, one binding per
   * name; or taken whole, `io`, with every input, state field and memory bound
   * as `io.name` (any other field it reads is an argument, bound when read).
   */
  protected bindParams(
    fn: FunctionNode,
    into: { top: Map<string, Binding>; paramTypes: T[]; prologue: number[] },
  ): void {
    const param = fn.params[0];
    if (!param) return;
    if (param.type === 'Identifier') {
      into.top.set(param.name, { t: 'params', name: param.name });
      const { memoryState, scalarState, inputNames, runtimeArgs = [] } = this.spec;
      const keys = new Set([
        ...memoryState.map((m) => m.name),
        ...scalarState,
        ...inputNames,
        ...runtimeArgs,
      ]);
      for (const key of keys) this.bindParam(key, `${param.name}.${key}`, undefined, into);
      return;
    }
    if (param.type !== 'ObjectPattern')
      throw new Untranslatable('the parameter is neither destructured nor one name');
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
  protected bindParam(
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
      top.set(name, { t: 'local', idx: addParam(T.i32, 'input'), k: 'u32', w, input: key });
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
  protected runtimeDefault(idx: number, fallback: Expression, top: Map<string, Binding>): number[] {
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
  protected constArg(
    key: string,
    fallback: Expression | undefined,
    top: Map<string, Binding>,
  ): JsConst {
    const arg = this.argConst(key);
    if (arg !== undefined || !fallback) return arg;
    this.scopes = [top];
    const d = this.expr(fallback);
    return d.c ? d.v : no('non-constant default');
  }
}
