/**
 * Reading and editing circuit source as text, for `insertNode`, `insertWire`
 * and `removeWire`.
 *
 * Source is parsed with acorn and changed with text edits at the parsed
 * positions, so a person's own formatting, comments and trailing commas
 * survive. Anything these helpers can't place for certain is reported, never
 * guessed.
 */

import { type Node as AcornNode, type Comment, parse, type Token, tokTypes } from 'acorn';

/** One text change, as offsets into the source it was computed from. */
export interface TextEdit {
  start: number;
  end: number;
  text: string;
}

/** A change to circuit source, ready to apply. */
export interface SourceChange {
  /** Non-overlapping edits in source order, as offsets into the original source. */
  edits: TextEdit[];
  /** The source with the edits applied. */
  source: string;
  /** Where the change is in `source`: the start of what was added, or where something was removed. */
  offset: number;
}

// acorn's node type is loose; this reads the few fields we need by name.
export interface N extends AcornNode {
  [key: string]: unknown;
}
const isNode = (v: unknown): v is N =>
  typeof v === 'object' && v !== null && typeof (v as N).type === 'string';

export function walk(
  node: N,
  visit: (n: N, parent: N | null) => void,
  parent: N | null = null,
): void {
  visit(node, parent);
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) {
      for (const c of v) if (isNode(c)) walk(c, visit, node);
    } else if (isNode(v)) walk(v, visit, node);
  }
}

export function keyName(prop: N): string | null {
  if (prop.type !== 'Property' || prop.computed) return null;
  const key = prop.key as N;
  if (key.type === 'Identifier') return key.name as string;
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
  return null;
}

export const findProp = (obj: N, name: string): N | undefined =>
  (obj.properties as N[]).find((p) => keyName(p) === name);

export const unwrapDefault = (n: N | undefined): N | undefined =>
  n?.type === 'AssignmentPattern' ? (n.left as N) : n;

/** Source with its tokens and comments, which placing an edit needs. */
export interface Parsed {
  src: string;
  program: N;
  tokens: Token[];
  comments: Comment[];
}

/** Parse as a plain JavaScript module, or null when it doesn't parse. */
export function parseSource(src: string): Parsed | null {
  const tokens: Token[] = [];
  const comments: Comment[] = [];
  try {
    const program = parse(src, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      onToken: tokens,
      onComment: comments,
      allowHashBang: true,
    }) as unknown as N;
    return { src, program, tokens, comments };
  } catch {
    return null;
  }
}

function circuitNameOf(call: N): string | null {
  const first = (call.arguments as N[])[0];
  return first?.type === 'Literal' && typeof first.value === 'string' ? first.value : null;
}

/**
 * The options object of the circuit to change: the one named `into`, or else
 * the `export default circuit(…)`, or else the only circuit there is.
 */
export function findCircuit(
  program: N,
  into: string | undefined,
): { options: N; call: N } | { fail: 'no-circuit' | 'ambiguous' } {
  const calls: { call: N; exportedDefault: boolean }[] = [];
  walk(program, (n, parent) => {
    if (n.type !== 'CallExpression') return;
    const callee = n.callee as N;
    const args = n.arguments as N[];
    if (callee.type !== 'Identifier' || callee.name !== 'circuit') return;
    if (args[1]?.type !== 'ObjectExpression') return;
    calls.push({ call: n, exportedDefault: parent?.type === 'ExportDefaultDeclaration' });
  });
  let target: N | undefined;
  if (into !== undefined) {
    target = calls.find((c) => circuitNameOf(c.call) === into)?.call;
  } else {
    target =
      calls.find((c) => c.exportedDefault)?.call ??
      (calls.length === 1 ? calls[0]?.call : undefined);
    if (!target && calls.length > 1) return { fail: 'ambiguous' };
  }
  if (!target) return { fail: 'no-circuit' };
  return { options: (target.arguments as N[])[1] as N, call: target };
}

/**
 * Where `circuit('Name', …)` is in `source`, as offsets of the whole call, or
 * null when the source doesn't parse or has no circuit by that name.
 */
export function circuitSpan(source: string, name: string): { start: number; end: number } | null {
  const parsed = parseSource(source);
  const found = parsed && findCircuit(parsed.program, name);
  if (!found || 'fail' in found) return null;
  return { start: found.call.start, end: found.call.end };
}

/** Words that can't name a variable, so a port called one needs another local name. */
const RESERVED = new Set(
  (
    'break case catch class const continue debugger default delete do else enum export ' +
    'extends false finally for function if implements import in instanceof interface let ' +
    'new null package private protected public return static super switch this throw true ' +
    'try typeof var void while with yield await arguments eval'
  ).split(' '),
);

/** Whether `name` can be a variable's name. */
export const isBindable = (name: string) => /^[A-Za-z_$][\w$]*$/.test(name) && !RESERVED.has(name);

/**
 * A name not in `taken`, after `base`: `nand1`, `nand2`, …, lowercased first.
 * `Mux2` numbers as `mux2_1`, since `mux21` reads as twenty-one.
 */
export function freeName(base: string, taken: ReadonlySet<string>): string {
  const lowered = base.charAt(0).toLowerCase() + base.slice(1);
  const stem = /\d$/.test(lowered) ? `${lowered}_` : lowered;
  for (let i = 1; ; i++) if (!taken.has(`${stem}${i}`)) return `${stem}${i}`;
}

/** The first parameter of `connect`, and the function itself, if it's a function. */
export function connectParam(options: N): { fn: N; param: N | undefined } | null {
  const fn = findProp(options, 'connect')?.value as N | undefined;
  if (fn?.type !== 'ArrowFunctionExpression' && fn?.type !== 'FunctionExpression') return null;
  return { fn, param: unwrapDefault((fn.params as N[])[0]) };
}

/** The `{ a, b }` in `connect: ({ nodes: { a, b } }) => …`, if it's written that way. */
export function connectNodesPattern(options: N): N | null {
  const param = connectParam(options)?.param;
  if (param?.type !== 'ObjectPattern') return null;
  const value = unwrapDefault(findProp(param, 'nodes')?.value as N | undefined);
  return value?.type === 'ObjectPattern' ? value : null;
}

export function lineStart(src: string, at: number): number {
  return src.lastIndexOf('\n', at - 1) + 1;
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
  return /^[ \t]*/.exec(src.slice(lineStart(src, at)))?.[0] ?? '';
}

/** The indent unit the file uses: tabs if it only indents with tabs. */
const indentUnit = (src: string) => (/^\t+\S/m.test(src) && !/^ +\S/m.test(src) ? '\t' : '  ');

/** The first `(` at or after `at`. */
export const parenAfter = (tokens: Token[], at: number): Token | undefined =>
  tokens.find((t) => t.type === tokTypes.parenL && t.start >= at);

/** The comma token in `[from, to)`, if there is one. */
export const commaBetween = (tokens: Token[], from: number, to: number): Token | undefined =>
  tokens.find((t) => t.type === tokTypes.comma && t.start >= from && t.end <= to);

/**
 * Edits that add something, and which of them carries the added text, with
 * where that text starts inside it.
 */
export interface Placement {
  edits: TextEdit[];
  carrier: TextEdit;
  at: number;
}

export function place(
  start: number,
  end: number,
  before: string,
  entry: string,
  after = '',
): Placement {
  const carrier = { start, end, text: before + entry + after };
  return { edits: [carrier], carrier, at: before.length };
}

/**
 * Append `entry` to an object, object pattern or array, matching its layout:
 * on its own line when the items are one per line, inline when the last one
 * shares a line with the closing bracket.
 */
export function appendTo({ src, tokens, comments }: Parsed, list: N, entry: string): Placement {
  const open = list.start;
  const close = list.end - 1; // the `}` or `]`
  const items = ((list.properties ?? list.elements) as (N | null)[]).filter(
    (i): i is N => i !== null,
  );
  const last = items[items.length - 1];

  if (!last) {
    if (!src.slice(open, close).includes('\n')) {
      const pad = list.type === 'ArrayExpression' ? '' : ' ';
      return place(open + 1, close, pad, entry, pad);
    }
    const before = `\n${indentAt(src, open)}${indentUnit(src)}`;
    return place(open + 1, open + 1, before, entry, ',');
  }

  // A rest element has to stay last, so the entry goes in front of it.
  if (last.type === 'RestElement') return place(last.start, last.start, '', entry, ', ');

  const comma = commaBetween(tokens, last.end, close);
  const afterLast = comma?.end ?? last.end;

  // The closing bracket is on the last item's line: carry on along that line.
  if (!src.slice(afterLast, close).includes('\n')) {
    return comma
      ? place(comma.end, comma.end, ' ', entry, ',')
      : place(last.end, last.end, ', ', entry);
  }

  // One per line: a new line after the last item, and after any comment on it.
  const at = lineEndOutside(src, comments, afterLast);
  const p = place(at, at, `\n${indentAt(src, last.start)}`, entry, comma ? ',' : '');
  if (!comma) p.edits.unshift({ start: last.end, end: last.end, text: ',' });
  return p;
}

function apply(src: string, edits: TextEdit[]): string {
  let out = '';
  let from = 0;
  for (const e of edits) {
    out += src.slice(from, e.start) + e.text;
    from = e.end;
  }
  return out + src.slice(from);
}

const growth = (e: TextEdit) => e.text.length - (e.end - e.start);

/**
 * Put edits in order and apply them, reporting where `focus` ends up: the
 * entry a placement added, or an offset in the original source. Either moves
 * along by however much the edits ahead of it grew or shrank the text.
 */
export function finish(src: string, edits: TextEdit[], focus: Placement | number): SourceChange {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  let offset: number;
  if (typeof focus === 'number') {
    offset = focus;
    for (const e of sorted) {
      if (e.end > focus) break;
      offset += growth(e);
    }
  } else {
    offset = focus.carrier.start + focus.at;
    for (const e of sorted) {
      if (e === focus.carrier) break;
      offset += growth(e);
    }
  }
  return { edits: sorted, source: apply(src, sorted), offset };
}
