/** Statements: declarations, if, switch, loops, assignment and return. */

import type {
  AssignmentExpression,
  Expression,
  ForStatement,
  IfStatement,
  MemberExpression,
  Statement,
  SwitchStatement,
  UpdateExpression,
  VariableDeclaration,
} from 'acorn';
import { BLOCK_VOID, f64Const, i32Const, Op, T, uleb } from '../wasm.js';
import { foldBinary } from './fold.js';
import { Objects } from './objects.js';
import {
  type Agg,
  type Elem,
  isAgg,
  isVal,
  type Kind,
  kindType,
  LOOP_LIMIT,
  type LocalBinding,
  locate,
  mayBeBool,
  no,
  type Val,
  Widen,
} from './types.js';

export abstract class Statements extends Objects {
  /** Lets, by where they are declared, that nothing assigns after their initializer. */
  private fixed = new Set<number>();
  /** Objects declared from a literal in this function, with the fields added since. */
  private built = new Map<Agg, Map<string, LocalBinding>>();

  protected block(stmts: readonly Statement[]): number[] {
    // A let nothing in its block assigns again holds its first value, as a
    // const does (minifiers write const as let).
    const assigned = assignedNames(stmts);
    for (const st of stmts) {
      if (st.type !== 'VariableDeclaration' || st.kind !== 'let') continue;
      for (const d of st.declarations)
        if (d.id.type === 'Identifier' && !assigned.has(d.id.name)) this.fixed.add(d.start);
    }
    this.scopes.push(new Map());
    const out = stmts.flatMap((s) => this.stmt(s));
    this.scopes.pop();
    return out;
  }

  protected stmt(s: Statement): number[] {
    try {
      return this.stmtOf(s);
    } catch (err) {
      throw locate(err, s);
    }
  }

  private stmtOf(s: Statement): number[] {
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

  protected varDecl(s: VariableDeclaration): number[] {
    const out: number[] = [];
    const scope = this.scopes[this.scopes.length - 1];
    for (const d of s.declarations) {
      if (d.id.type !== 'Identifier') return no('destructuring declaration');
      const name = d.id.name;
      const aliased = d.init ? this.ref(d.init) : undefined;
      if (aliased?.t === 'memory') {
        // `const store = io.store`: another name for the same memory.
        if (s.kind !== 'const') return no(`memory '${aliased.name}' named by a let`);
        scope.set(name, aliased);
        continue;
      }
      const init: Elem = d.init ? this.elem(d.init) : { c: true, v: undefined };
      if (isAgg(init)) scope.set(name, { t: 'agg', value: this.declareAgg(init, d.init, out) });
      else {
        const isConst = s.kind === 'const' || this.fixed.has(d.start);
        if (init.c && isConst) scope.set(name, { t: 'const', v: init.v });
        else scope.set(name, this.declareLocal(name, init, isConst, d.start, out));
      }
    }
    return out;
  }

  /**
   * An array or object given a name. An object declared from a literal here
   * can have fields added later (see `fieldStore`); naming one again, `const
   * a = obj`, is the same object, as in JavaScript.
   */
  private declareAgg(init: Agg, source: Expression | null | undefined, out: number[]): Agg {
    if (this.built.has(init)) return init;
    const value = this.pin(init, out);
    if (source?.type === 'ObjectExpression') this.built.set(value, new Map());
    return value;
  }

  /** A variable held in a local: a `let`, or a `const` known only at run time. */
  protected declareLocal(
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
    if (isConst) {
      const known = init.c ? {} : { w: init.w, u: init.u, b: init.b };
      return { t: 'local', idx, k, ...known };
    }
    const b = k === 'f64' && (this.mixed.has(decl) || mayBeBool(init));
    return { t: 'local', idx, k, decl, b };
  }

  protected ifStmt(s: IfStatement): number[] {
    const test = this.test(this.expr(s.test));
    this.labels.push('if');
    this.branchDepth++;
    const cons = this.stmt(s.consequent);
    const alt = s.alternate ? this.stmt(s.alternate) : [];
    this.branchDepth--;
    this.labels.pop();
    const elseCode = alt.length ? [Op.else, ...alt] : [];
    return [...test, Op.if, BLOCK_VOID, ...cons, ...elseCode, Op.end];
  }

  protected forStmt(s: ForStatement): number[] {
    const unrolled = this.unrolled(s);
    if (unrolled) return unrolled;
    this.scopes.push(new Map());
    let init: number[] = [];
    if (s.init)
      init = s.init.type === 'VariableDeclaration' ? this.stmt(s.init) : this.effect(s.init);
    const out = [...init, ...this.loop(s.test ?? undefined, s.body, s.update ?? undefined)];
    this.scopes.pop();
    return out;
  }

  /**
   * `for (let i = a; i < b; i++)` with `a` and `b` known when the circuit is
   * built, at most MAX_UNROLL turns, and nothing in the body assigning `i`:
   * one copy of the body per value of `i`, with `i` a constant in each, as
   * synthesis unrolls a Verilog `for`. Names built from `i` then fold.
   */
  private unrolled(s: ForStatement): number[] | undefined {
    const loop = countingLoop(s);
    if (!loop) return undefined;
    const start = this.expr(loop.start);
    const bound = this.expr(loop.bound);
    if (!start.c || !bound.c || typeof start.v !== 'number' || typeof bound.v !== 'number')
      return undefined;
    const values: number[] = [];
    for (let v = start.v; foldBinary(loop.test, v, bound.v); v += loop.step) {
      if (values.length === MAX_UNROLL) return undefined;
      values.push(v);
    }
    // One block to break out of; inside it, one per turn to continue out of.
    this.labels.push('break');
    const out: number[] = [Op.block, BLOCK_VOID];
    for (const v of values) {
      this.scopes.push(new Map([[loop.name, { t: 'const', v }]]));
      this.labels.push('continue');
      // `i < n && a && b`: the rest of the test, checked in order before each turn.
      const stop: number[] = [];
      let ends = false;
      for (const x of loop.more) {
        const more = this.expr(x);
        if (more.c && !more.v) {
          ends = true;
          break;
        }
        if (!more.c)
          stop.push(...this.test(more), Op.i32_eqz, Op.br_if, ...uleb(this.depthOf('break')));
      }
      if (ends) stop.push(Op.br, ...uleb(this.depthOf('break')));
      out.push(Op.block, BLOCK_VOID, ...stop, ...this.stmt(s.body), Op.end);
      this.labels.pop();
      this.scopes.pop();
    }
    this.labels.pop();
    out.push(Op.end);
    return out;
  }

  protected depthOf(kind: 'break' | 'continue'): number {
    for (let i = this.labels.length - 1; i >= 0; i--) {
      if (this.labels[i] === kind) return this.labels.length - 1 - i;
    }
    return no(`${kind} outside a loop or switch`);
  }

  protected loop(
    test: Expression | undefined,
    body: Statement,
    update: Expression | undefined,
  ): number[] {
    this.labels.push('break', 'loop');
    // Count the turns: past LOOP_LIMIT the loop is taken to be endless.
    const turns = this.local(T.i32);
    const stop =
      this.spec.loopGuard === undefined
        ? [Op.unreachable]
        : [Op.call, ...uleb(this.spec.loopGuard)];
    // biome-ignore format: one WebAssembly instruction per row
    const guard = [
      Op.local_get, ...uleb(turns), ...i32Const(1), Op.i32_add, Op.local_tee, ...uleb(turns),
      ...i32Const(LOOP_LIMIT), Op.i32_gt_u,
      Op.if, BLOCK_VOID, ...stop, Op.end,
    ];
    const testCode = test ? [...this.test(this.expr(test)), Op.i32_eqz, Op.br_if, ...uleb(1)] : [];
    this.labels.push('continue');
    this.branchDepth++;
    const bodyCode = this.stmt(body);
    this.labels.pop();
    const updateCode = update ? this.effect(update) : [];
    this.branchDepth--;
    this.labels.pop();
    this.labels.pop();
    return [
      ...i32Const(0),
      Op.local_set,
      ...uleb(turns),
      Op.block,
      BLOCK_VOID,
      Op.loop,
      BLOCK_VOID,
      ...guard,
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

  protected switchStmt(s: SwitchStatement): number[] {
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
    this.branchDepth++;
    for (let i = 0; i < n; i++) {
      out.push(Op.end);
      this.labels.pop();
      for (const st of s.cases[i].consequent) out.push(...this.stmt(st));
    }
    this.branchDepth--;
    this.scopes.pop();
    out.push(Op.end);
    this.labels.pop();
    return out;
  }

  protected returnValue(arg: Expression): number[] {
    // `return x = 1, {…}` and `return c ? {…} : {…}`, as minifiers write them.
    if (arg.type === 'SequenceExpression') {
      const lead = arg.expressions.slice(0, -1).flatMap((x) => this.effect(x));
      return [...lead, ...this.returnValue(arg.expressions[arg.expressions.length - 1])];
    }
    if (arg.type === 'ConditionalExpression') {
      const t = this.expr(arg.test);
      if (t.c) return this.returnValue(t.v ? arg.consequent : arg.alternate);
      this.labels.push('if');
      const yes = this.returnValue(arg.consequent);
      const no_ = this.returnValue(arg.alternate);
      this.labels.pop();
      return [...this.test(t), Op.if, BLOCK_VOID, ...yes, Op.else, ...no_, Op.end];
    }
    const props = this.returned(arg);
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

  /** What a return gives, field by field: an object literal, or an object built here. */
  private returned(arg: Expression): [string, Expression | Val][] {
    if (arg.type === 'ObjectExpression') return this.objectProps(arg);
    const b = arg.type === 'Identifier' ? this.lookup(arg.name) : undefined;
    if (b?.t !== 'agg' || b.value.agg !== 'object')
      return no('returns something other than an object');
    return [...b.value.fields].map(([k, v]) => [k, isAgg(v) ? no(`'${k}' is not a number`) : v]);
  }

  /** eval's outputs, evaluated in source order and returned in output order. */
  protected evalResults(props: [string, Expression | Val][]): number[] {
    const out: number[] = [];
    const temps = new Map<string, number>();
    for (const [key, value] of props) {
      const v = isVal(value) ? value : this.expr(value);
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
  protected tickResults(props: [string, Expression | Val][]): number[] {
    for (const [key, value] of props) {
      if (!this.spec.memoryState.some((m) => m.name === key)) continue;
      const b = isVal(value) ? undefined : this.ref(value);
      if (b?.t !== 'memory' || b.name !== key) return no(`returns a new value for memory '${key}'`);
    }
    const out: number[] = [];
    const temps = new Map<string, number>();
    for (const [key, value] of props) {
      if (!this.spec.scalarState.includes(key)) continue;
      const v = isVal(value) ? value : this.expr(value);
      // JavaScript would keep `true` as the state; an f64 can only hold 1.
      if (mayBeBool(v)) return no(`returns a value that may be a boolean for state '${key}'`);
      const idx = this.local(T.f64);
      out.push(...this.f64(v), Op.local_set, ...uleb(idx));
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

  protected findStateParam(name: string): number[] {
    const i = this.params.findIndex((p) => p.from === 'state' && p.name === name);
    return i >= 0
      ? [Op.local_get, ...uleb(this.base + i)]
      : no(`state '${name}' is not a parameter`);
  }

  /** An expression evaluated for its effect: assignments and updates. */
  protected effect(e: Expression): number[] {
    switch (e.type) {
      case 'AssignmentExpression':
        return this.assign(e, false).code;
      case 'UpdateExpression':
        return this.update(e, false).code;
      case 'SequenceExpression':
        return e.expressions.flatMap((x) => this.effect(x));
      // `a && (x = 1)` and `c ? f() : g()` as statements, as minifiers write `if`.
      case 'LogicalExpression':
        if (e.operator === '??') break;
        return this.when(e.left, e.operator === '||', e.right, undefined);
      case 'ConditionalExpression':
        return this.when(e.test, false, e.consequent, e.alternate);
    }
    const v = this.expr(e);
    return v.c ? [] : [...v.code, Op.drop];
  }

  /** `then` for its effect when `test` is truthy (falsy with `unless`), else `otherwise`. */
  private when(
    test: Expression,
    unless: boolean,
    then: Expression,
    otherwise: Expression | undefined,
  ): number[] {
    const t = this.expr(test);
    if (t.c) {
      const pick = Boolean(t.v) !== unless ? then : otherwise;
      return pick ? this.effect(pick) : [];
    }
    this.labels.push('if');
    this.branchDepth++;
    const yes = this.effect(then);
    const no_ = otherwise ? this.effect(otherwise) : [];
    this.branchDepth--;
    this.labels.pop();
    const cond = unless ? [...this.test(t), Op.i32_eqz] : this.test(t);
    return [...cond, Op.if, BLOCK_VOID, ...yes, ...(no_.length ? [Op.else, ...no_] : []), Op.end];
  }

  protected assign(e: AssignmentExpression, keep: boolean): { code: number[]; val?: Val } {
    if (e.operator === '&&=' || e.operator === '||=' || e.operator === '??=')
      return this.logicalAssign(e, keep);
    const target = e.left;
    if (target.type === 'MemberExpression') {
      if (target.object.type !== 'Super' && this.ref(target.object)?.t === 'memory')
        return this.memoryStore(target, e, keep);
      return this.fieldStore(target, e, keep);
    }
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

  /**
   * `x &&= y`, `x ||= y`, `x ??= y`: the assignment when `x` is truthy, falsy
   * or nullish, as minifiers write `if (x) x = y`.
   */
  private logicalAssign(e: AssignmentExpression, keep: boolean): { code: number[]; val?: Val } {
    if (keep) return no('a logical assignment used as a value');
    const current = e.left as Expression;
    const plain: AssignmentExpression = { ...e, operator: '=' };
    if (e.operator !== '??=')
      return { code: this.when(current, e.operator === '||=', plain, undefined) };
    // Assigns only when `x` is null or undefined, which a value known not to be never is.
    const now = this.expr(current);
    if (now.c ? now.v !== undefined : !now.u) return { code: [] };
    return no('??= on a value that may be undefined');
  }

  /**
   * `obj.key = value` on an object declared from a literal in this function.
   * A field is added where it is first set, which must not be inside a branch
   * or a loop run at run time (it could be read there while still unset); a
   * field the literal declared can't be reassigned.
   */
  private fieldStore(target: MemberExpression, e: AssignmentExpression, keep: boolean) {
    if (keep) return no('a field assignment used as a value');
    const b = target.object.type === 'Identifier' ? this.lookup(target.object.name) : undefined;
    const fields = b?.t === 'agg' ? this.built.get(b.value) : undefined;
    if (!fields || b?.t !== 'agg' || b.value.agg !== 'object')
      return no('assigns a field of something other than an object declared here');
    const key = this.keyOf(target);
    const rhs = this.expr(e.right);
    let field = fields.get(key);
    if (!field) {
      if (b.value.fields.has(key))
        return no(`reassigns '${key}', which the object was declared with`);
      if (e.operator !== '=') return no(`'${key}' is updated before it is set`);
      if (this.branchDepth > 0) return no(`'${key}' is first set inside a branch or a loop`);
      field = this.addField(b.value, fields, key, rhs, e.start);
      return this.storeLocal(field, rhs, false);
    }
    const value =
      e.operator === '=' ? rhs : this.binary(e.operator.slice(0, -1), this.bindingVal(field), rhs);
    return this.storeLocal(field, value, false);
  }

  /** A new field of a built object: a local of the kind its first value has, widened like a let. */
  private addField(
    obj: Extract<Agg, { agg: 'object' }>,
    fields: Map<string, LocalBinding>,
    key: string,
    first: Val,
    decl: number,
  ): LocalBinding {
    const given: Kind = first.c ? (typeof first.v === 'boolean' ? 'bool' : 'f64') : first.k;
    const k = this.widened.has(decl) ? 'f64' : given;
    const b = k === 'f64' && (this.mixed.has(decl) || mayBeBool(first));
    const field: LocalBinding = { t: 'local', idx: this.local(kindType(k)), k, decl, b };
    fields.set(key, field);
    obj.fields.set(key, { c: false, k, b, code: [Op.local_get, ...uleb(field.idx)] });
    return field;
  }

  protected storeLocal(b: LocalBinding, value: Val, keep: boolean) {
    if (b.u) return no('assigns to an argument that may be undefined');
    if (!value.c && value.u) return no('assigns a value that may be undefined');
    const misfit = kindMisfit(b, value);
    if (misfit) {
      if (b.decl === undefined) return no('parameter reassigned with a different kind');
      throw new Widen(b.decl, misfit === 'boolean');
    }
    const code = [...this.as(value, b.k), keep ? Op.local_tee : Op.local_set, ...uleb(b.idx)];
    return { code, val: { c: false as const, k: b.k, code } };
  }

  protected update(e: UpdateExpression, keep: boolean): { code: number[]; val?: Val } {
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
}

/**
 * Why a value can't be stored in a local as it is: the local needs a wider
 * kind, or it would hold both booleans and numbers (an f64 that remembers it
 * may hold a boolean).
 */
function kindMisfit(b: LocalBinding, value: Val): 'wider' | 'boolean' | undefined {
  const isBool = mayBeBool(value);
  if (b.k === 'bool' ? !isBool : isBool && !b.b) return 'boolean';
  if (b.k === 'f64') return undefined;
  if (!value.c) return value.k === b.k ? undefined : 'wider';
  const v = value.v;
  const fits =
    b.k === 'bool'
      ? typeof v === 'boolean'
      : typeof v === 'number' &&
        Number.isInteger(v) &&
        (b.k === 'i32' ? (v | 0) === v : v >>> 0 === v);
  return fits ? undefined : 'wider';
}

/** A counting loop this long or shorter, with its bounds known when the circuit is built, is unrolled. */
const MAX_UNROLL = 64;

/** `for (let i = start; i < bound; i += step)`: its counter, bounds, comparison and step. */
/** Each for statement's counting shape, worked out once (an unrolled loop's copies ask again). */
const shapes = new WeakMap<ForStatement, ReturnType<typeof loopShape>>();

function countingLoop(s: ForStatement): ReturnType<typeof loopShape> {
  if (!shapes.has(s)) shapes.set(s, loopShape(s));
  return shapes.get(s);
}

function loopShape(s: ForStatement):
  | {
      name: string;
      start: Expression;
      bound: Expression;
      test: string;
      step: number;
      more: Expression[];
    }
  | undefined {
  const init = s.init;
  if (init?.type !== 'VariableDeclaration' || init.kind === 'const') return undefined;
  if (init.declarations.length !== 1) return undefined;
  const [d] = init.declarations;
  if (d.id.type !== 'Identifier' || !d.init) return undefined;
  const name = d.id.name;
  // `i < n`, or `i < n && a && b` (a minifier moves early `break`s into the test).
  const more: Expression[] = [];
  let test = s.test;
  while (test?.type === 'LogicalExpression' && test.operator === '&&') {
    more.unshift(test.right);
    test = test.left;
  }
  if (test?.type !== 'BinaryExpression' || test.left.type !== 'Identifier') return undefined;
  if (test.left.name !== name || !['<', '<=', '>', '>=', '!=='].includes(test.operator))
    return undefined;
  const step = stepOf(s.update, name);
  if (step === undefined || mentions(test.right, name)) return undefined;
  if (assignedNames([s.body]).has(name) || assignedNames(more).has(name)) return undefined;
  return { name, start: d.init, bound: test.right, test: test.operator, step, more };
}

/** `i++`, `i--`, `i += n`, `i -= n`: how much each turn adds. */
function stepOf(u: Expression | null | undefined, name: string): number | undefined {
  if (
    u?.type === 'UpdateExpression' &&
    u.argument.type === 'Identifier' &&
    u.argument.name === name
  )
    return u.operator === '++' ? 1 : -1;
  if (
    u?.type !== 'AssignmentExpression' ||
    u.left.type !== 'Identifier' ||
    u.left.name !== name ||
    u.right.type !== 'Literal' ||
    typeof u.right.value !== 'number' ||
    u.right.value === 0
  )
    return undefined;
  if (u.operator === '+=') return u.right.value;
  if (u.operator === '-=') return -u.right.value;
  return undefined;
}

/** Whether the name appears anywhere in `node`. */
function mentions(node: unknown, name: string): boolean {
  return someNode(node, (n) => n.type === 'Identifier' && n.name === name);
}

/** Names assigned in each list of statements, worked out once per list. */
const assignedIn = new WeakMap<object, Set<string>>();

/**
 * The names `nodes` assign or update, other than inside a block or loop that
 * declares its own (a minifier reuses short names for nested loops): one walk,
 * kept for the next time the same statements are asked about.
 */
function assignedNames(nodes: readonly unknown[]): Set<string> {
  const known = assignedIn.get(nodes);
  if (known) return known;
  const found = new Set<string>();
  const walk = (node: unknown, shadowed: ReadonlySet<string>): void => {
    if (Array.isArray(node)) {
      for (const n of node) walk(n, shadowed);
      return;
    }
    if (node === null || typeof node !== 'object') return;
    const n = node as AnyNode;
    const own = declaredBy(n);
    const inner = own.length ? new Set([...shadowed, ...own]) : shadowed;
    const target =
      n.type === 'AssignmentExpression'
        ? n.left
        : n.type === 'UpdateExpression'
          ? n.argument
          : undefined;
    if (target?.type === 'Identifier' && target.name && !inner.has(target.name))
      found.add(target.name);
    for (const key in n) {
      const v = (n as Record<string, unknown>)[key];
      if (v !== null && typeof v === 'object') walk(v, inner);
    }
  };
  walk(nodes, new Set());
  assignedIn.set(nodes, found);
  return found;
}

/** The names a block, loop or switch declares with its own `let` or `const`. */
function declaredBy(n: AnyNode): string[] {
  const names = (stmts: unknown): string[] =>
    Array.isArray(stmts)
      ? stmts.flatMap((st: AnyNode | null | undefined) =>
          st?.type === 'VariableDeclaration' && st.kind !== 'var'
            ? (st.declarations ?? []).flatMap((d) => (d.id?.name ? [d.id.name] : []))
            : [],
        )
      : [];
  if (n.type === 'ForStatement' || n.type === 'ForOfStatement' || n.type === 'ForInStatement')
    return names([n.init ?? n.left]);
  if (n.type === 'BlockStatement') return names(n.body);
  if (n.type === 'SwitchStatement') return (n.cases ?? []).flatMap((c) => names(c.consequent));
  return [];
}

type AnyNode = {
  type: string;
  name?: string;
  kind?: string;
  left?: AnyNode;
  argument?: AnyNode;
  init?: AnyNode | null;
  body?: unknown;
  cases?: { consequent: unknown }[];
  declarations?: { id?: { name?: string } }[];
};

/** Whether `test` holds for any node in `node`. */
function someNode(node: unknown, test: (n: AnyNode) => boolean): boolean {
  if (Array.isArray(node)) return node.some((n) => someNode(n, test));
  if (node === null || typeof node !== 'object') return false;
  const n = node as AnyNode;
  if (typeof n.type === 'string' && test(n)) return true;
  return Object.values(node).some((v) => typeof v === 'object' && someNode(v, test));
}
