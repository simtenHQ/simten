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

import {
  appendTo,
  connectNodesPattern,
  findCircuit,
  findProp,
  finish,
  keyName,
  type N,
  parseSource,
  type SourceChange,
  walk,
} from './circuit-source';
import { isCircuitFactory } from './circuits';

export type InsertNodeFailure = 'syntax' | 'no-circuit' | 'ambiguous' | 'no-nodes';

export type InsertNodeResult =
  | (SourceChange & {
      ok: true;
      /** The new node's name, such as `nand1`. */
      name: string;
      /** The entry added to `nodes`, such as `nand1: Nand` or `dFlipFlop1: DFlipFlop()`, which `offset` points at. */
      entry: string;
    })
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

function freeName(circuit: string, taken: Set<string>): string {
  // `Mux2` numbers as `mux2_1`, since `mux21` reads as twenty-one.
  const lowered = circuit.charAt(0).toLowerCase() + circuit.slice(1);
  const stem = /\d$/.test(lowered) ? `${lowered}_` : lowered;
  for (let i = 1; ; i++) if (!taken.has(`${stem}${i}`)) return `${stem}${i}`;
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
  const parsed = parseSource(source);
  if (!parsed) return fail('syntax');
  const found = findCircuit(parsed.program, into);
  if ('fail' in found) return fail(found.fail);
  const { options } = found;
  const nodes = findProp(options, 'nodes')?.value as N | undefined;
  if (nodes?.type !== 'ObjectExpression') return fail('no-nodes');

  // Every name in the file is off limits, not just the node keys, so the new
  // node can't shadow a helper or a given circuit.
  const taken = new Set<string>();
  walk(parsed.program, (n: N) => {
    if (n.type === 'Identifier') taken.add(n.name as string);
    const k = keyName(n);
    if (k) taken.add(k);
  });
  const name = freeName(circuit, taken);

  // A circuit that takes options is written as a call, `DFlipFlop()`.
  const entry = `${name}: ${circuit}${isCircuitFactory(circuit) ? '()' : ''}`;
  const node = appendTo(parsed, nodes, entry);
  const pattern = connectNodesPattern(options);
  const edits = [...node.edits, ...(pattern ? appendTo(parsed, pattern, name).edits : [])];
  return { ok: true, name, entry, ...finish(source, edits, node) };
}
