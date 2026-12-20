/** Expressions: arithmetic, bitwise, comparisons, logic, names and Math. */

import type {
  AssignmentExpression,
  BinaryExpression,
  CallExpression,
  Expression,
  MemberExpression,
  PrivateIdentifier,
  SequenceExpression,
  Super,
  TemplateLiteral,
  UnaryExpression,
  UpdateExpression,
} from 'acorn';
import { f64Const, i32Const, Op, T, uleb } from '../wasm.js';
import { TranslatorBase } from './base.js';
import { bitwiseWidth, constKind, foldBinary, PURE_MATH, valW } from './fold.js';
import {
  type Agg,
  type Binding,
  type Elem,
  isAgg,
  isInt,
  type JsConst,
  type Kind,
  kindType,
  locate,
  mayBeBool,
  no,
  type Val,
} from './types.js';

export abstract class Expressions extends TranslatorBase {
  // Defined by the layers above: objects, and the statements that assign.
  protected abstract elem(e: Expression): Elem;
  protected abstract selectVal(a: Agg): Val;
  protected abstract assign(e: AssignmentExpression, keep: boolean): { code: number[]; val?: Val };
  protected abstract update(e: UpdateExpression, keep: boolean): { code: number[]; val?: Val };
  protected abstract effect(e: Expression): number[];

  protected expr(e: Expression): Val {
    try {
      return this.exprOf(e);
    } catch (err) {
      throw locate(err, e);
    }
  }

  private exprOf(e: Expression): Val {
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
      case 'SequenceExpression':
        return this.sequence(e);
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

  /** `a, b, c`: every part but the last for its effect, then the last's value. */
  private sequence(e: SequenceExpression): Val {
    const lead = e.expressions.slice(0, -1).flatMap((x) => this.effect(x));
    const last = this.expr(e.expressions[e.expressions.length - 1]);
    if (lead.length === 0) return last;
    if (!last.c) return { ...last, code: [...lead, ...last.code] };
    // A constant after effects keeps its kind: a boolean, an integer, or else an f64.
    const v = last.v;
    const k: Kind =
      typeof v === 'boolean'
        ? 'bool'
        : typeof v !== 'number' || Object.is(v, -0)
          ? 'f64'
          : v >>> 0 === v
            ? 'u32'
            : (v | 0) === v
              ? 'i32'
              : 'f64';
    return {
      c: false,
      k,
      w: k === 'u32' ? valW(last) : undefined,
      code: [...lead, ...this.as(last, k)],
    };
  }

  protected identifier(name: string): Val {
    const b = this.lookup(name);
    // The global constants, which minifiers write for what they fold.
    if (!b && name in GLOBAL_CONSTANTS) return { c: true, v: GLOBAL_CONSTANTS[name] };
    if (!b)
      return no(
        `unknown name '${name}': an eval or onTick sees only its argument, so destructure '${name}' from it`,
      );
    return this.bindingVal(b);
  }

  /** A binding read as a value. Reading a parameter that holds a port counts as reading that input. */
  protected bindingVal(b: Binding): Val {
    switch (b.t) {
      case 'const':
        return { c: true, v: b.v };
      case 'memory':
        return no('memory used as a value');
      case 'agg':
        return no('array or object used as a value');
      case 'params':
        return no('the parameter used as a value');
      case 'val':
        return b.v;
      case 'local':
        if (b.input) this.inputsRead.add(b.input);
        return { c: false, k: b.k, code: [Op.local_get, ...uleb(b.idx)], w: b.w, u: b.u, b: b.b };
    }
  }

  /** What a name, or a field of the whole parameter (`io.key`, `io[key]`), refers to. */
  protected ref(e: Expression | Super): Binding | undefined {
    if (e.type === 'Identifier') return this.lookup(e.name);
    if (e.type !== 'MemberExpression' || e.object.type !== 'Identifier') return undefined;
    const obj = this.lookup(e.object.name);
    if (obj?.t !== 'params') return undefined;
    const key = this.keyOf(e);
    // Inputs, state and memory are bound up front; any other name is an argument.
    const name = `${obj.name}.${key}`;
    const bound = this.lookup(name);
    if (bound) return bound;
    const arg: Binding = { t: 'const', v: this.argConst(key) };
    this.scopes[0].set(name, arg);
    return arg;
  }

  /** A member's key: `o.k`, or `o[expr]` with `expr` known when the circuit is built. */
  protected keyOf(e: MemberExpression): string {
    if (!e.computed) {
      if (e.property.type !== 'Identifier') return no('property name');
      return e.property.name;
    }
    const k = this.expr(e.property as Expression);
    return k.c ? String(k.v) : no('a field name known only at run time');
  }

  /** A template literal of constants folds to a string (used for computed names). */
  protected template(e: TemplateLiteral): Val {
    const parts = e.expressions.map((x) => this.expr(x as Expression));
    let s = e.quasis[0].value.cooked ?? '';
    parts.forEach((p, i) => {
      if (!p.c) no('template with a runtime value');
      s += String(p.c ? p.v : '') + (e.quasis[i + 1].value.cooked ?? '');
    });
    return { c: true, v: s };
  }

  protected call(e: CallExpression): Val {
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
  protected typeofTest(e: BinaryExpression): Val | undefined {
    if (!['===', '!==', '==', '!='].includes(e.operator)) return undefined;
    const sides = [e.left, e.right];
    const t = sides.findIndex((x) => x.type === 'UnaryExpression' && x.operator === 'typeof');
    const text = t < 0 ? undefined : stringLiteral(sides[1 - t]);
    if (text === undefined) return undefined;
    const x = this.expr((sides[t] as UnaryExpression).argument);
    if (x.c || !x.u) return undefined;
    const negate = e.operator.startsWith('!');
    if (text !== 'number' && text !== 'undefined') return { c: true, v: negate };
    const t1 = this.local(T.f64);
    // x === x: a number. Compared with 'undefined', the reverse.
    const isNumber = [...x.code, Op.local_tee, ...uleb(t1), Op.local_get, ...uleb(t1), Op.f64_eq];
    const wantNumber = (text === 'number') !== negate;
    return { c: false, k: 'bool', code: wantNumber ? isNumber : [...isNumber, Op.i32_eqz] };
  }

  protected unary(op: string, a: Val): Val {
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
        // A boolean or an integer is already the number `+` gives (minifiers write `+!x`).
        if (a.k === 'bool') return { c: false, k: 'i32', code: a.code, w: 1 };
        if (a.k !== 'f64') return a;
        return { c: false, k: 'f64', code: this.f64(a) };
      case '~':
        return { c: false, k: 'i32', code: [...this.bits(a), ...i32Const(-1), Op.i32_xor] };
      case '!':
        return { c: false, k: 'bool', code: [...this.test(a), Op.i32_eqz] };
      case 'typeof':
        if (a.b) return no('typeof of a value that may be a boolean or a number');
        if (a.u)
          return no(
            "typeof of a value that may be undefined, other than compared with 'number' or 'undefined'",
          );
        return { c: true, v: a.k === 'bool' ? 'boolean' : 'number' };
      default:
        return no(`unary ${op}`);
    }
  }

  protected binary(op: string, a: Val, b: Val): Val {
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

  protected arithmetic(op: '+' | '-' | '*' | '/', a: Val, b: Val): Val {
    const isString = (v: Val) => v.c && typeof v.v === 'string';
    if (isString(a) || isString(b)) return no('string arithmetic');
    const o = { '+': Op.f64_add, '-': Op.f64_sub, '*': Op.f64_mul, '/': Op.f64_div }[op];
    return { c: false, k: 'f64', code: [...this.f64(a), ...this.f64(b), o] };
  }

  /** JS % on integers below 2^53 is exact; i64 remainder matches it, and a zero divisor gives NaN. */
  protected remainder(a: Val, b: Val): Val {
    if (!this.isIntegral(a) || !this.isIntegral(b))
      return no('% of a value that may be fractional');
    const x = this.local(T.f64);
    const y = this.local(T.f64);
    const toI64 = [0xfc, 6]; // i64.trunc_sat_f64_s
    // The result takes the dividend's sign, so a zero from a negative dividend is -0.
    // biome-ignore format: one WebAssembly instruction per row
    const code = [
      ...this.f64(a), Op.local_set, ...uleb(x),
      ...this.f64(b), Op.local_tee, ...uleb(y), ...f64Const(0), Op.f64_eq,
      Op.if, T.f64, ...f64Const(Number.NaN),
      Op.else,
        Op.local_get, ...uleb(x), ...toI64, Op.local_get, ...uleb(y), ...toI64, Op.i64_rem_s, Op.f64_convert_i64_s,
        Op.local_get, ...uleb(x), Op.f64_copysign,
      Op.end,
    ];
    return { c: false, k: 'f64', code };
  }

  protected bitwise(op: '&' | '|' | '^' | '<<' | '>>' | '>>>', a: Val, b: Val): Val {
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

  protected equality(op: '===' | '!==' | '==' | '!=', a: Val, b: Val): Val {
    const against = this.undefinedTest(op, a, b) ?? this.undefinedTest(op, b, a);
    if (against) return against;
    const ka = a.c ? constKind(a.v) : a.k;
    const kb = b.c ? constKind(b.v) : b.k;
    if (ka === 'other' || kb === 'other') return no('equality with a string or undefined');
    if ((!a.c && a.u && !b.c) || (!b.c && b.u && !a.c))
      return no('compares a value that may be undefined with another value known only at run time');
    if (op.length === 3 && ((!a.c && a.b) || (!b.c && b.b)))
      return no('=== on a value that may be a boolean or a number');
    // A boolean is never === a number. (An f64 that may hold a boolean, `b`, was refused above.)
    if (op.length === 3 && (ka === 'bool') !== (kb === 'bool')) return { c: true, v: op === '!==' };
    return this.compare(op.startsWith('!') ? '!=' : '==', a, b);
  }

  /**
   * `x === undefined` with `x` known only at run time: false for a value that
   * can't be undefined (a port, any integer), and whether it is NaN for one
   * whose NaN stands for undefined.
   */
  private undefinedTest(op: string, x: Val, other: Val): Val | undefined {
    if (x.c || !other.c || other.v !== undefined) return undefined;
    const negate = op.startsWith('!');
    if (!x.u) return { c: true, v: negate };
    const t = this.local(T.f64);
    const isUndefined = [...x.code, Op.local_tee, ...uleb(t), Op.local_get, ...uleb(t), Op.f64_ne];
    return { c: false, k: 'bool', code: negate ? [...isUndefined, Op.i32_eqz] : isUndefined };
  }

  protected isIntegral(v: Val): boolean {
    if (v.c) return typeof v.v === 'boolean' || (typeof v.v === 'number' && Number.isInteger(v.v));
    return isInt(v.k);
  }

  protected compare(op: string, a: Val, b: Val): Val {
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

  protected logical(op: string, left: Expression, right: Expression): Val {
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
    return { c: false, k, code, b: k === 'f64' && (mayBeBool(a) || mayBeBool(b)) };
  }

  protected choose(test: number[], a: Val, b: Val): Val {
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
      b: k === 'f64' && (mayBeBool(a) || mayBeBool(b)) ? true : undefined,
      code: [...test, Op.if, kindType(k), ...this.as(a, k), Op.else, ...this.as(b, k), Op.end],
    };
  }

  /** Two constants on either side of a ?: stay integers when both fit. */
  protected intConstKind(a: JsConst, b: JsConst): Kind {
    const u = (x: JsConst) => typeof x === 'number' && Number.isInteger(x) && x >>> 0 === x;
    return u(a) && u(b) ? 'u32' : 'f64';
  }
}

const GLOBAL_CONSTANTS: Record<string, JsConst> = {
  undefined: undefined,
  NaN: Number.NaN,
  Infinity: Number.POSITIVE_INFINITY,
};

/** A string written as a literal: `'number'`, or a template with nothing in it, `` `number` ``. */
function stringLiteral(e: Expression | PrivateIdentifier): string | undefined {
  if (e.type === 'Literal') return typeof e.value === 'string' ? e.value : undefined;
  if (e.type === 'TemplateLiteral' && e.expressions.length === 0)
    return e.quasis[0].value.cooked ?? undefined;
  return undefined;
}
