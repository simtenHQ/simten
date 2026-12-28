/**
 * insertWire and removeWire: add or take out a wire in a circuit's source,
 * the way a person would type it.
 *
 *   connect: ({ nodes: { a, n1 } }) => [        connect: ({ nodes: { a, n1 } }) => [
 *     a.out.to(n1.a),                       →     a.out.to(n1.a, n1.b),
 *   ],                                          ],
 *
 * A wire from a source that already has a `.to(…)` joins it; otherwise it
 * gets a line of its own. Like `insertNode`, these edit the text in place and
 * say why when they can't, rather than guess.
 */

import { tooWide } from '@simten/core/internal';
import type { WireEnd } from '../canvas/wiring';
import {
  appendTo,
  commaBetween,
  connectParam,
  findCircuit,
  findProp,
  finish,
  freeName,
  isBindable,
  keyName,
  lineStart,
  type N,
  type Parsed,
  parenAfter,
  parseSource,
  type SourceChange,
  type TextEdit,
  unwrapDefault,
} from './circuit-source';

/**
 * One end of a wire: a node's port, or (with `node: ''`) one of the circuit's
 * own ports, written `inputs.x` as a source and `outputs.x` as a target.
 * The same type the canvas reports wires drawn on it with.
 */
export type { WireEnd };

export type InsertWireFailure =
  | 'syntax'
  | 'no-circuit'
  | 'ambiguous'
  | 'no-connect'
  | 'unsupported'
  | 'driven'
  | 'exists'
  | 'width';

export type RemoveWireFailure =
  | 'syntax'
  | 'no-circuit'
  | 'ambiguous'
  | 'no-connect'
  | 'unsupported'
  | 'not-found';

export type WireResult<F extends string> =
  | (SourceChange & { ok: true })
  | { ok: false; reason: F; message: string };

export interface WireOptions {
  /** The circuit whose `connect` to change, by the name in `circuit('Name', …)`. */
  into?: string;
  /**
   * A port's width in bits, or undefined when it isn't known yet (a node
   * added since the last compile, say). With it, a wire from a wider output
   * into a narrower input is refused, since it can't compile. `portWidths`
   * from `@simten/react` makes one from a compiled circuit.
   */
  widthOf?: (end: WireEnd, side: 'from' | 'to') => number | undefined;
}

const COMMON = {
  'no-circuit': 'There’s no circuit(…) here to wire.',
  ambiguous: 'There’s more than one circuit here, so wire it by hand.',
  'no-connect': 'This circuit has no connect: … to put the wire in.',
  unsupported: 'This connect isn’t written as a list of wires, so wire it by hand.',
} as const;

const fail = <F extends string>(reason: F, message: string): WireResult<F> => ({
  ok: false,
  reason,
  message,
});

/** How `connect`'s parameter names things, so wires can be read and written. */
interface Names {
  /** The `{ a, b }` in `nodes: { a, b }`, if nodes are destructured. */
  nodesPattern: N | null;
  /** Node name → the local name it's destructured as. */
  locals: Map<string, string>;
  /** The local name of `nodes` when it's taken whole, as in `({ nodes }) =>`. */
  nodesWhole: string | null;
  /** The local names of `inputs` and `outputs` when they're taken whole, as in `({ inputs }) =>`. */
  inputs: string | null;
  outputs: string | null;
  /** The `{ a, b }` in `inputs: { a, b }` and `outputs: { … }`, if they're destructured. */
  inputsPattern: N | null;
  outputsPattern: N | null;
  /** Port name → the local name it's destructured as, for each side. */
  inputLocals: Map<string, string>;
  outputLocals: Map<string, string>;
  /** A destructured port's local name → the port, as a wire end. */
  ports: Map<string, WireEnd>;
}

/** A wire as written: `source.to(…targets)`, one element of `connect`'s array. */
interface WrittenWire {
  element: N;
  source: WireEnd | null;
  args: N[];
  targets: (WireEnd | null)[];
}

interface Connect {
  /** `connect`'s parameter, when it's a `{ … }` pattern. */
  param: N | null;
  names: Names;
  array: N;
  wires: WrittenWire[];
}

/** Node name → the local name it's destructured as, from `nodes: { a, b: local }`. */
function readLocals(pattern: N): Map<string, string> {
  const locals = new Map<string, string>();
  for (const p of pattern.properties as N[]) {
    const key = keyName(p);
    const value = unwrapDefault(p.value as N | undefined);
    if (key && value?.type === 'Identifier') locals.set(key, value.name as string);
  }
  return locals;
}

function readNames(param: N | undefined): Names {
  const names: Names = {
    nodesPattern: null,
    locals: new Map(),
    nodesWhole: null,
    inputs: null,
    outputs: null,
    inputsPattern: null,
    outputsPattern: null,
    inputLocals: new Map(),
    outputLocals: new Map(),
    ports: new Map(),
  };
  if (param?.type !== 'ObjectPattern') return names;
  for (const prop of param.properties as N[]) {
    const key = keyName(prop);
    const value = unwrapDefault(prop.value as N | undefined);
    if (key === 'nodes' && value?.type === 'ObjectPattern') {
      names.nodesPattern = value;
      names.locals = readLocals(value);
    } else if ((key === 'inputs' || key === 'outputs') && value?.type === 'ObjectPattern') {
      const locals = readLocals(value);
      if (key === 'inputs') {
        names.inputsPattern = value;
        names.inputLocals = locals;
      } else {
        names.outputsPattern = value;
        names.outputLocals = locals;
      }
      for (const [port, local] of locals) names.ports.set(local, { node: '', port });
    } else if (value?.type === 'Identifier') {
      const local = value.name as string;
      if (key === 'nodes') names.nodesWhole = local;
      if (key === 'inputs') names.inputs = local;
      if (key === 'outputs') names.outputs = local;
    }
  }
  return names;
}

/**
 * Which port an expression like `n1.out`, `nodes.n1.out`, `inputs.a`, or `a`
 * from `inputs: { a }`, names.
 */
function readEnd(expr: N, names: Names, byLocal: Map<string, string>): WireEnd | null {
  if (expr.type === 'Identifier') return names.ports.get(expr.name as string) ?? null;
  if (expr.type !== 'MemberExpression' || expr.computed) return null;
  const port = expr.property as N;
  if (port.type !== 'Identifier') return null;
  const object = expr.object as N;
  if (object.type === 'Identifier') {
    const name = object.name as string;
    if (name === names.inputs || name === names.outputs) {
      return { node: '', port: port.name as string };
    }
    const node = byLocal.get(name);
    return node ? { node, port: port.name as string } : null;
  }
  if (
    object.type === 'MemberExpression' &&
    !object.computed &&
    (object.object as N).type === 'Identifier' &&
    ((object.object as N).name as string) === names.nodesWhole &&
    (object.property as N).type === 'Identifier'
  ) {
    return { node: (object.property as N).name as string, port: port.name as string };
  }
  return null;
}

/** The array `connect` returns, written as `=> [ … ]` or `{ return [ … ]; }`. */
function connectArray(fn: N): N | null {
  const body = fn.body as N;
  if (body.type === 'ArrayExpression') return body;
  if (body.type !== 'BlockStatement') return null;
  const last = (body.body as N[]).at(-1);
  const value = last?.type === 'ReturnStatement' ? (last.argument as N | null) : null;
  return value?.type === 'ArrayExpression' ? value : null;
}

function readConnect(options: N): Connect | 'no-connect' | 'unsupported' {
  if (!findProp(options, 'connect')) return 'no-connect';
  const found = connectParam(options);
  if (!found) return 'unsupported';
  const array = connectArray(found.fn);
  if (!array) return 'unsupported';
  const param = found.param?.type === 'ObjectPattern' ? found.param : null;
  if (found.param && !param) return 'unsupported';
  const names = readNames(found.param);
  const byLocal = new Map([...names.locals].map(([node, local]) => [local, node]));
  const wires: WrittenWire[] = [];
  for (const element of array.elements as (N | null)[]) {
    if (element?.type !== 'CallExpression') continue;
    const callee = element.callee as N;
    if (callee.type !== 'MemberExpression' || callee.computed) continue;
    if ((callee.property as N).name !== 'to') continue;
    const args = element.arguments as N[];
    wires.push({
      element,
      source: readEnd(callee.object as N, names, byLocal),
      args,
      targets: args.map((a) => readEnd(a, names, byLocal)),
    });
  }
  return { param, names, array, wires };
}

const same = (a: WireEnd | null, b: WireEnd) => a?.node === b.node && a.port === b.port;

/** Find the circuit and read its `connect`, or say why not. */
function prepare(
  source: string,
  into: string | undefined,
): { parsed: Parsed; connect: Connect; options: N } | keyof typeof COMMON | 'syntax' {
  const parsed = parseSource(source);
  if (!parsed) return 'syntax';
  const found = findCircuit(parsed.program, into);
  if ('fail' in found) return found.fail;
  const connect = readConnect(found.options);
  if (typeof connect === 'string') return connect;
  return { parsed, connect, options: found.options };
}

type Side = 'inputs' | 'outputs';

/** Names a wire adds to `connect`'s parameter: `inputs`/`outputs` whole, or ports to a pattern. */
interface Added {
  params: string[];
  inputs: string[];
  outputs: string[];
}

const addOnce = (list: string[], name: string) => {
  if (!list.includes(name)) list.push(name);
};

/** Every name `connect`'s parameter binds, so a port added to it doesn't clash. */
function boundNames(names: Names): Set<string> {
  const bound = [
    ...names.locals.values(),
    ...names.inputLocals.values(),
    ...names.outputLocals.values(),
    names.nodesWhole,
    names.inputs,
    names.outputs,
  ];
  return new Set(bound.filter((n): n is string => n !== null));
}

/**
 * How code names the circuit's own `port` on `side`: through `inputs` taken
 * whole, by its local name in `inputs: { a }`, or added to that pattern, or
 * else through `inputs` added to the parameter. Null with no parameter to add to.
 * A port added to a pattern under a name it can't bind (`in`, or one a node
 * already has) gets a local of its own, `in: in1`.
 */
function writePort(
  names: Names,
  hasParam: boolean,
  port: string,
  side: Side,
  added: Added,
  bound: Set<string>,
): string | null {
  const whole = names[side];
  if (whole) return `${whole}.${port}`;
  const local = (side === 'inputs' ? names.inputLocals : names.outputLocals).get(port);
  if (local) return local;
  if (names[`${side}Pattern`]) {
    const name = isBindable(port) && !bound.has(port) ? port : freeName(port, bound);
    bound.add(name);
    addOnce(added[side], name === port ? port : `${port}: ${name}`);
    return name;
  }
  if (!hasParam) return null;
  addOnce(added.params, side);
  return `${side}.${port}`;
}

/**
 * Add a wire from `from` to `to` in a circuit's `connect`. It joins the
 * source's existing `.to(…)` if there is one, and otherwise adds a line.
 * Names it needs that `connect` doesn't destructure yet (a node added by
 * hand, or `inputs`) are added to its parameter.
 *
 * Refused when `to` already has a driver (an input takes one), when `from`
 * is wider than `to` (given `widthOf`), when this
 * exact wire is already there, or when `connect` isn't a list of wires.
 */
export function insertWire(
  source: string,
  from: WireEnd,
  to: WireEnd,
  { into, widthOf }: WireOptions = {},
): WireResult<InsertWireFailure> {
  const ready = prepare(source, into);
  if (ready === 'syntax')
    return fail('syntax', 'Fix the error in your code first, then add the wire.');
  if (typeof ready === 'string') return fail(ready, COMMON[ready]);
  const { parsed, connect } = ready;
  const { names } = connect;

  // Names to add to `connect`'s parameter, gathered so each list gets one edit.
  const newLocals: string[] = [];
  const added: Added = { params: [], inputs: [], outputs: [] };
  const bound = boundNames(names);
  const write = (end: WireEnd, side: Side): string | null => {
    if (end.node === '') return writePort(names, !!connect.param, end.port, side, added, bound);
    const local = names.locals.get(end.node);
    if (local) return `${local}.${end.port}`;
    if (names.nodesWhole) return `${names.nodesWhole}.${end.node}.${end.port}`;
    if (!names.nodesPattern) return null;
    addOnce(newLocals, end.node);
    return `${end.node}.${end.port}`;
  };
  const src = write(from, 'inputs');
  const dst = write(to, 'outputs');
  if (!src || !dst) return fail('unsupported', COMMON.unsupported);

  for (const wire of connect.wires) {
    if (!wire.targets.some((t) => same(t, to))) continue;
    if (same(wire.source, from)) return fail('exists', 'That wire is already there.');
    const callee = wire.element.callee as N;
    const driver = parsed.src.slice((callee.object as N).start, (callee.object as N).end);
    return fail(
      'driven',
      `${dst} is already driven by ${driver}, and an input can only have one driver. Delete that wire first.`,
    );
  }

  const fromWidth = widthOf?.(from, 'from');
  const toWidth = widthOf?.(to, 'to');
  if (fromWidth !== undefined && toWidth !== undefined && fromWidth > toWidth) {
    return fail('width', tooWide(src, dst, fromWidth, toWidth));
  }

  const joining = connect.wires.find((w) => same(w.source, from));
  let placement: ReturnType<typeof appendTo>;
  if (joining) {
    // The `(…)` of `source.to(…)`, as a list to append to.
    const callee = joining.element.callee as N;
    const open = parenAfter(parsed.tokens, callee.end);
    if (!open) return fail('unsupported', COMMON.unsupported);
    const args = {
      type: 'ArrayExpression',
      start: open.start,
      end: joining.element.end,
      elements: joining.args,
    } as unknown as N;
    placement = appendTo(parsed, args, dst);
  } else {
    placement = appendTo(parsed, connect.array, `${src}.to(${dst})`);
  }

  const edits: TextEdit[] = [...placement.edits];
  if (newLocals.length > 0 && names.nodesPattern) {
    edits.push(...appendTo(parsed, names.nodesPattern, newLocals.join(', ')).edits);
  }
  if (added.params.length > 0 && connect.param) {
    edits.push(...appendTo(parsed, connect.param, added.params.join(', ')).edits);
  }
  for (const side of ['inputs', 'outputs'] as const) {
    const pattern = names[`${side}Pattern`];
    if (added[side].length > 0 && pattern) {
      edits.push(...appendTo(parsed, pattern, added[side].join(', ')).edits);
    }
  }
  return { ok: true, ...finish(source, edits, placement) };
}

/** Take one target out of a `.to(…)` with several: up to the next one, or back to the one before. */
function cutTarget(wire: WrittenWire, to: WireEnd): TextEdit {
  const i = wire.targets.findIndex((t) => same(t, to));
  const arg = wire.args[i] as N;
  const next = wire.args[i + 1];
  if (next) return { start: arg.start, end: next.start, text: '' };
  return { start: (wire.args[i - 1] as N).end, end: arg.end, text: '' };
}

/**
 * Take one item out of a list, a wire from `connect`'s array or a property
 * from `nodes: { … }` or its destructuring: its line, with any comment on it,
 * when it has a line of its own, and otherwise just it and a comma.
 */
function cutLine({ src, tokens }: Parsed, array: N, el: N): TextEdit {
  const items = (array.elements ?? array.properties) as (N | null)[];
  const elements = items.filter((e): e is N => e !== null);
  const i = elements.indexOf(el);
  const next = elements[i + 1];
  const prev = elements[i - 1];
  const comma = commaBetween(tokens, el.end, next?.start ?? array.end - 1);
  const afterComma = comma?.end ?? el.end;
  const lineFrom = lineStart(src, el.start);
  const newline = src.indexOf('\n', afterComma);
  const lineTo = newline === -1 ? src.length : newline;
  const rest = src.slice(afterComma, lineTo).trim();
  if (!src.slice(lineFrom, el.start).trim() && (!rest || rest.startsWith('//'))) {
    return { start: lineFrom, end: newline === -1 ? src.length : newline + 1, text: '' };
  }
  if (next) return { start: el.start, end: next.start, text: '' };
  if (prev) return { start: prev.end, end: afterComma, text: '' };
  return { start: el.start, end: afterComma, text: '' };
}

/**
 * Take the wire from `from` to `to` out of a circuit's `connect`: the target
 * from its `.to(…)`, or the whole line when it was the only one.
 */
export function removeWire(
  source: string,
  from: WireEnd,
  to: WireEnd,
  { into }: WireOptions = {},
): WireResult<RemoveWireFailure> {
  const ready = prepare(source, into);
  if (ready === 'syntax') {
    return fail('syntax', 'Fix the error in your code first, then delete the wire.');
  }
  if (typeof ready === 'string') return fail(ready, COMMON[ready]);
  const { parsed, connect } = ready;

  const wire = connect.wires.find(
    (w) => same(w.source, from) && w.targets.some((t) => same(t, to)),
  );
  if (!wire) {
    return fail('not-found', 'That wire isn’t written as a .to(…) here, so delete it by hand.');
  }

  const cut =
    wire.args.length > 1 ? cutTarget(wire, to) : cutLine(parsed, connect.array, wire.element);
  return { ok: true, ...finish(source, [cut], cut.start) };
}

export type RemoveNodeFailure =
  | 'syntax'
  | 'no-circuit'
  | 'ambiguous'
  | 'no-connect'
  | 'unsupported'
  | 'not-found';

/** A wire's targets with those into `node` taken out, written back as they were. */
function dropTargets(src: string, wire: WrittenWire, node: string): TextEdit {
  const kept = wire.args.filter((_, i) => wire.targets[i]?.node !== node);
  const first = wire.args[0] as N;
  const last = wire.args.at(-1) as N;
  return {
    start: first.start,
    end: last.end,
    text: kept.map((a) => src.slice(a.start, a.end)).join(', '),
  };
}

/** Edits that don't overlap: cuts running into each other become one. */
function merged(edits: TextEdit[]): TextEdit[] {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  const out: TextEdit[] = [];
  for (const e of sorted) {
    const prev = out.at(-1);
    if (prev && e.start < prev.end && !prev.text && !e.text) {
      prev.end = Math.max(prev.end, e.end);
    } else out.push({ ...e });
  }
  return out;
}

/**
 * Take the node called `name` out of a circuit: its entry in `nodes`, its
 * name in `connect`'s destructuring, every wire from it, and it as a target
 * of any wire into it (the wire stays for its other targets). One change, so
 * one undo puts it all back.
 */
export function removeNode(
  source: string,
  name: string,
  { into }: Pick<WireOptions, 'into'> = {},
): WireResult<RemoveNodeFailure> {
  const ready = prepare(source, into);
  if (ready === 'syntax') {
    return fail('syntax', 'Fix the error in your code first, then delete the node.');
  }
  if (typeof ready === 'string') {
    return fail(
      ready,
      ready === 'unsupported'
        ? 'This connect isn’t written as a list of wires, so delete the node by hand.'
        : COMMON[ready],
    );
  }
  const { parsed, connect, options } = ready;
  const nodes = findProp(options, 'nodes')?.value as N | undefined;
  const entry =
    nodes?.type === 'ObjectExpression'
      ? (nodes.properties as N[]).find((p) => keyName(p) === name)
      : undefined;
  if (!nodes || !entry) return fail('not-found', `There’s no ${name} in nodes to delete.`);

  const edits: TextEdit[] = [cutLine(parsed, nodes, entry)];
  const pattern = connect.names.nodesPattern;
  const local = pattern && (pattern.properties as N[]).find((p) => keyName(p) === name);
  if (pattern && local) edits.push(cutLine(parsed, pattern, local));
  for (const wire of connect.wires) {
    const into = wire.targets.filter((t) => t?.node === name).length;
    if (wire.source?.node === name || (into > 0 && into === wire.targets.length)) {
      edits.push(cutLine(parsed, connect.array, wire.element));
    } else if (into > 0) {
      edits.push(dropTargets(source, wire, name));
    }
  }
  const all = merged(edits);
  return { ok: true, ...finish(source, all, (all[0] as TextEdit).start) };
}
