/** Statements: declarations, if, switch, loops, assignment and return. */

import type {
  AssignmentExpression,
  Expression,
  ForStatement,
  IfStatement,
  Statement,
  SwitchStatement,
  UpdateExpression,
  VariableDeclaration,
} from 'acorn';
import { BLOCK_VOID, f64Const, Op, T, uleb } from '../wasm.js';
import { Objects } from './objects.js';
import {
  type Elem,
  isAgg,
  type Kind,
  kindType,
  type LocalBinding,
  locate,
  mayBeBool,
  no,
  type Val,
  Widen,
} from './types.js';

export abstract class Statements extends Objects {
  protected block(stmts: readonly Statement[]): number[] {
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
      const init: Elem = d.init ? this.elem(d.init) : { c: true, v: undefined };
      if (isAgg(init)) scope.set(name, { t: 'agg', value: this.pin(init, out) });
      else if (init.c && s.kind === 'const') scope.set(name, { t: 'const', v: init.v });
      else scope.set(name, this.declareLocal(name, init, s.kind === 'const', d.start, out));
    }
    return out;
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
    const cons = this.stmt(s.consequent);
    const alt = s.alternate ? this.stmt(s.alternate) : [];
    this.labels.pop();
    const elseCode = alt.length ? [Op.else, ...alt] : [];
    return [...test, Op.if, BLOCK_VOID, ...cons, ...elseCode, Op.end];
  }

  protected forStmt(s: ForStatement): number[] {
    this.scopes.push(new Map());
    let init: number[] = [];
    if (s.init)
      init = s.init.type === 'VariableDeclaration' ? this.stmt(s.init) : this.effect(s.init);
    const out = [...init, ...this.loop(s.test ?? undefined, s.body, s.update ?? undefined)];
    this.scopes.pop();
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

  protected returnValue(arg: Expression): number[] {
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
  protected evalResults(props: [string, Expression][]): number[] {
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
  protected tickResults(props: [string, Expression][]): number[] {
    for (const [key, value] of props) {
      if (!this.spec.memoryState.some((m) => m.name === key)) continue;
      const b = value.type === 'Identifier' ? this.lookup(value.name) : undefined;
      if (b?.t !== 'memory' || b.name !== key) return no(`returns a new value for memory '${key}'`);
    }
    const out: number[] = [];
    const temps = new Map<string, number>();
    for (const [key, value] of props) {
      if (!this.spec.scalarState.includes(key)) continue;
      const v = this.expr(value);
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
    if (e.type === 'AssignmentExpression') return this.assign(e, false).code;
    if (e.type === 'UpdateExpression') return this.update(e, false).code;
    const v = this.expr(e);
    return v.c ? [] : [...v.code, Op.drop];
  }

  protected assign(e: AssignmentExpression, keep: boolean): { code: number[]; val?: Val } {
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
