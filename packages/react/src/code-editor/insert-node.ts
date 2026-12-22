/**
 * insertNode: add a node to a circuit's source, the way a person would type it.
 *
 *   nodes: { a: Switch, result: Led }          nodes: { a: Switch, result: Led, nand1: Nand }
 *   connect: ({ nodes: { a, result } }) =>  →  connect: ({ nodes: { a, result, nand1 } }) =>
 *
 * It reads the source with acorn and edits the text in place, so the person's
 * own formatting, comments and trailing commas survive. When it can't be sure
 * where the node goes (the code doesn't parse, there's no circuit, or there
 * are several and none is the default export) it says why and changes nothing.
 */

import { type Node as AcornNode, type Comment, parse, type Token, tokTypes } from 'acorn';
import { isCircuitFactory } from './circuits';

/** One text change, as offsets into the source it was computed from. */
export interface NodeEdit {
  start: number;
  end: number;
  text: string;
}

export type InsertNodeFailure = 'syntax' | 'no-circuit' | 'ambiguous' | 'no-nodes';

export type InsertNodeResult =
  | {
      ok: true;
      /** The new node's name, such as `nand1`. */
      name: string;
      /** The entry added to `nodes`, such as `nand1: Nand` or `dFlipFlop1: DFlipFlop()`. */
      entry: string;
      /** Non-overlapping edits in source order, as offsets into the original source. */
      edits: NodeEdit[];
      /** The source with the edits applied. */
      source: string;
      /** Where the new `nand1: Nand` entry starts in `source`. */
      offset: number;
    }
  | { ok: false; reason: InsertNodeFailure; message: string };

export interface InsertNodeOptions {
  /** The circuit to add the node into, by the name in `circuit('Name', …)`. */
  into?: string;
}

const MESSAGES: Record<InsertNodeFailure, string> = {
  syntax: 'Fix the error in your code first, then add the node.',
  'no-circuit': 'There’s no circuit(…) here to add the node to.',
  ambiguous: 'There’s more than one circuit here, so add the node by hand.',
  'no-nodes': 'This circuit has no nodes: { … } to add the node to.',
};

const fail = (reason: InsertNodeFailure): InsertNodeResult => ({
  ok: false,
  reason,
  message: MESSAGES[reason],
});

// acorn's node type is loose; this reads the few fields we need by name.
interface N extends AcornNode {
  [key: string]: unknown;
}
const isNode = (v: unknown): v is N =>
  typeof v === 'object' && v !== null && typeof (v as N).type === 'string';

function walk(node: N, visit: (n: N, parent: N | null) => void, parent: N | null = null): void {
  visit(node, parent);
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) {
      for (const c of v) if (isNode(c)) walk(c, visit, node);
    } else if (isNode(v)) walk(v, visit, node);
  }
}

function keyName(prop: N): string | null {
  if (prop.type !== 'Property' || prop.computed) return null;
  const key = prop.key as N;
  if (key.type === 'Identifier') return key.name as string;
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
  return null;
}

const findProp = (obj: N, name: string): N | undefined =>
  (obj.properties as N[]).find((p) => keyName(p) === name);

function circuitNameOf(call: N): string | null {
  const first = (call.arguments as N[])[0];
  return first?.type === 'Literal' && typeof first.value === 'string' ? first.value : null;
}

interface CircuitCall {
  call: N;
  exportedDefault: boolean;
}

/** Every `circuit('Name', { … })` call in the program. */
function circuitCalls(program: N): CircuitCall[] {
  const found: CircuitCall[] = [];
  walk(program, (n, parent) => {
    if (n.type !== 'CallExpression') return;
    const callee = n.callee as N;
    const args = n.arguments as N[];
    if (callee.type !== 'Identifier' || callee.name !== 'circuit') return;
    if (args[1]?.type !== 'ObjectExpression') return;
    found.push({ call: n, exportedDefault: parent?.type === 'ExportDefaultDeclaration' });
  });
  return found;
}

const unwrapDefault = (n: N | undefined): N | undefined =>
  n?.type === 'AssignmentPattern' ? (n.left as N) : n;

/** The `{ a, b }` in `connect: ({ nodes: { a, b } }) => …`, if it's written that way. */
function connectNodesPattern(options: N): N | null {
  const fn = findProp(options, 'connect')?.value as N | undefined;
  if (fn?.type !== 'ArrowFunctionExpression' && fn?.type !== 'FunctionExpression') return null;
  const param = unwrapDefault((fn.params as N[])[0]);
  if (param?.type !== 'ObjectPattern') return null;
  const value = unwrapDefault(findProp(param, 'nodes')?.value as N | undefined);
  return value?.type === 'ObjectPattern' ? value : null;
}

function freeName(circuit: string, taken: Set<string>): string {
  // `Mux2` numbers as `mux2_1`, since `mux21` reads as twenty-one.
  const lowered = circuit.charAt(0).toLowerCase() + circuit.slice(1);
  const stem = /\d$/.test(lowered) ? `${lowered}_` : lowered;
  for (let i = 1; ; i++) if (!taken.has(`${stem}${i}`)) return `${stem}${i}`;
}

function lineEnd(src: string, at: number): number {
  const i = src.indexOf('\n', at);
  return i === -1 ? src.length : i;
}

/** The end of the line at `at`, moved past a block comment that runs over it. */
function lineEndOutside(src: string, comments: Comment[], at: number): number {
  let end = lineEnd(src, at);
  for (let c = comments.find((x) => x.start < end && x.end > end); c; ) {
    end = lineEnd(src, c.end);
    c = comments.find((x) => x.start < end && x.end > end);
  }
  return end;
}

function indentAt(src: string, at: number): string {
  const start = src.lastIndexOf('\n', at - 1) + 1;
  return /^[ \t]*/.exec(src.slice(start))?.[0] ?? '';
}

/** The indent unit the file uses: tabs if it only indents with tabs. */
const indentUnit = (src: string) => (/^\t+\S/m.test(src) && !/^ +\S/m.test(src) ? '\t' : '  ');

/**
 * The edits that put `entry` in an object, and which of them carries the
 * entry text, with the entry's index in that edit's text.
 */
interface Placement {
  edits: NodeEdit[];
  carrier: NodeEdit;
  at: number;
}

function place(start: number, end: number, before: string, entry: string, after = ''): Placement {
  const carrier = { start, end, text: before + entry + after };
  return { edits: [carrier], carrier, at: before.length };
}

/**
 * Append `entry` to an object literal or pattern, matching its layout: on its
 * own line when the entries are one per line, inline when the last one shares
 * a line with the closing brace.
 */
interface Lexed {
  src: string;
  tokens: Token[];
  comments: Comment[];
}

function appendTo({ src, tokens, comments }: Lexed, obj: N, entry: string): Placement {
  const open = obj.start;
  const close = obj.end - 1; // the `}`
  const items = obj.properties as N[];
  const last = items[items.length - 1];

  if (!last) {
    if (!src.slice(open, close).includes('\n')) return place(open + 1, close, ' ', entry, ' ');
    const before = `\n${indentAt(src, open)}${indentUnit(src)}`;
    return place(open + 1, open + 1, before, entry, ',');
  }

  // A rest element has to stay last, so the entry goes in front of it.
  if (last.type === 'RestElement') return place(last.start, last.start, '', entry, ', ');

  const comma = tokens.find(
    (t) => t.type === tokTypes.comma && t.start >= last.end && t.end <= close,
  );
  const afterLast = comma?.end ?? last.end;

  // The `}` is on the last entry's line: carry on along that line.
  if (!src.slice(afterLast, close).includes('\n')) {
    return comma
      ? place(comma.end, comma.end, ' ', entry, ',')
      : place(last.end, last.end, ', ', entry);
  }

  // One per line: a new line after the last entry, and after any comment on it.
  const at = lineEndOutside(src, comments, afterLast);
  const p = place(at, at, `\n${indentAt(src, last.start)}`, entry, comma ? ',' : '');
  if (!comma) p.edits.unshift({ start: last.end, end: last.end, text: ',' });
  return p;
}

function apply(src: string, edits: NodeEdit[]): string {
  let out = '';
  let from = 0;
  for (const e of edits) {
    out += src.slice(from, e.start) + e.text;
    from = e.end;
  }
  return out + src.slice(from);
}

/**
 * Add a node of `circuit` (such as `'Nand'`) to a circuit in `source`, and
 * destructure it in `connect` so it's ready to wire. The node is named after
 * its circuit: `nand1`, then `nand2`, and so on. A standard-library circuit that
 * takes options is written as a call, `dFlipFlop1: DFlipFlop()`.
 *
 * Without `into` it picks the `export default circuit(…)`, or the only
 * circuit there is. Plain JavaScript only: TypeScript annotations read as a
 * syntax error.
 */
export function insertNode(
  source: string,
  circuit: string,
  { into }: InsertNodeOptions = {},
): InsertNodeResult {
  const lexed: Lexed = { src: source, tokens: [], comments: [] };
  let program: N;
  try {
    program = parse(source, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      onToken: lexed.tokens,
      onComment: lexed.comments,
      allowHashBang: true,
    }) as unknown as N;
  } catch {
    return fail('syntax');
  }

  const calls = circuitCalls(program);
  let target: CircuitCall | undefined;
  if (into !== undefined) {
    target = calls.find((c) => circuitNameOf(c.call) === into);
  } else {
    target = calls.find((c) => c.exportedDefault) ?? (calls.length === 1 ? calls[0] : undefined);
    if (!target && calls.length > 1) return fail('ambiguous');
  }
  if (!target) return fail('no-circuit');

  const options = (target.call.arguments as N[])[1] as N;
  const nodes = findProp(options, 'nodes')?.value as N | undefined;
  if (nodes?.type !== 'ObjectExpression') return fail('no-nodes');

  // Every name in the file is off limits, not just the node keys, so the new
  // node can't shadow a helper or a given circuit.
  const taken = new Set<string>();
  walk(program, (n) => {
    if (n.type === 'Identifier') taken.add(n.name as string);
    const k = keyName(n);
    if (k) taken.add(k);
  });
  const name = freeName(circuit, taken);

  // A circuit that takes options is written as a call, `DFlipFlop()`.
  const entry = `${name}: ${circuit}${isCircuitFactory(circuit) ? '()' : ''}`;
  const node = appendTo(lexed, nodes, entry);
  const pattern = connectNodesPattern(options);
  const edits = [...node.edits, ...(pattern ? appendTo(lexed, pattern, name).edits : [])];
  edits.sort((a, b) => a.start - b.start);

  // The entry moves along by however much every edit ahead of its own grew the text.
  let offset = node.carrier.start + node.at;
  for (const e of edits) {
    if (e === node.carrier) break;
    offset += e.text.length - (e.end - e.start);
  }

  return { ok: true, name, entry, edits, source: apply(source, edits), offset };
}
