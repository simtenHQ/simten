/** Constant arrays and objects, `.map` over them, and an element picked at run time. */

import type {
  CallExpression,
  Expression,
  MemberExpression,
  ObjectExpression,
  PrivateIdentifier,
} from 'acorn';
import { f64Const, Op, T, uleb } from '../wasm.js';
import { MemoryAccess } from './memory.js';
import {
  type Agg,
  type Binding,
  type Elem,
  isAgg,
  type JsConst,
  kindType,
  mayBeBool,
  no,
  type Val,
} from './types.js';

/** A non-computed property key's name. */
export function propertyKey(key: Expression | PrivateIdentifier): string {
  if (key.type === 'Identifier') return key.name;
  if (key.type === 'Literal') return String(key.value);
  return no('property key');
}

export abstract class Objects extends MemoryAccess {
  /** An expression that may be an array or object of values. */
  protected elem(e: Expression): Elem {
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

  /** `memory[i]`, `io.field`, `arr[k]`, `obj.field`, or `arr[i]` picked at run time. */
  protected memberElem(e: MemberExpression): Elem {
    if (e.object.type === 'Super') return no('super');
    if (this.ref(e.object)?.t === 'memory') return this.memoryLoad(e);
    const field = this.ref(e);
    if (field) return field.t === 'agg' ? field.value : this.bindingVal(field);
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
  protected mapCall(e: CallExpression): Elem | undefined {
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

  protected member(obj: Agg, key: JsConst): Elem {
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
  protected selectVal(a: Agg): Val {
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
    const leaves = (o: Elem): Val[] =>
      isAgg(o) ? (o.agg === 'select' ? o.options.flatMap(leaves) : []) : [o];
    const b = a.options.flatMap(leaves).some(mayBeBool);
    return { c: false, k: 'f64', u: true, b, code: [...code, ...chain(0)] };
  }

  /** Evaluate an aggregate's runtime leaves once, into locals. */
  protected pin(a: Agg, out: number[]): Agg {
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

  protected objectProps(o: ObjectExpression): [string, Expression][] {
    return o.properties.map((p) => {
      if (p.type !== 'Property' || p.computed || p.kind !== 'init')
        return no('spread or computed key');
      return [propertyKey(p.key), p.value as Expression];
    });
  }
}
