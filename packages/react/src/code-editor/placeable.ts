/**
 * The page's own circuits that "+ Add node" can add inside a circuit: the
 * ones its code defines, read from the last good compile rather than the text,
 * so a half-typed edit doesn't change the list.
 *
 * A circuit is offered when it has ports to wire, is written in the code under
 * its own name (`const Xor2 = circuit('Xor2', …)`, which is what the added node
 * refers to) above the circuit being added to (a node refers to it when that
 * circuit is built, so one declared below isn't there yet), and isn't that
 * circuit or one that contains it, which would put a circuit inside itself.
 */

import type { CircuitDefinitions, CircuitIR } from '@simten/core/internal';

const escapeRegExp = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where `source` declares a variable called `name`, so a node can refer to it, or -1. */
const declaredAt = (source: string, name: string) =>
  source.search(new RegExp(`\\b(?:const|let|var)\\s+${escapeRegExp(name)}\\s*=`));

/** Where `circuit('name'` is in `source`, or -1. */
const builtAt = (source: string, name: string) =>
  source.search(new RegExp(`\\bcircuit\\(\\s*['"\`]${escapeRegExp(name)}['"\`]`));

/** The circuits that hold `name` as a node, at any depth, and it. */
function containing(
  name: string,
  circuits: readonly CircuitIR[],
  definitions: CircuitDefinitions | null,
): Set<string> {
  const inside = (circuit: CircuitIR, seen: Set<string>): boolean => {
    if (circuit.name === name) return true;
    if (seen.has(circuit.name)) return false;
    seen.add(circuit.name);
    return circuit.nodes.some((node) => {
      const child = definitions?.resolveCircuit(node.componentRef);
      return child !== undefined && inside(child, seen);
    });
  };
  return new Set(circuits.filter((c) => inside(c, new Set())).map((c) => c.name));
}

/**
 * The names of the circuits in `circuits`, as compiled from `source`, that can
 * be added as a node inside the circuit `into`, in the order they're defined.
 */
export function placeableCircuits(
  source: string,
  circuits: readonly CircuitIR[],
  definitions: CircuitDefinitions | null,
  into: string,
): string[] {
  const excluded = containing(into, circuits, definitions);
  // Not found (a circuit built by a helper, say): every declared one is offered.
  const intoAt = builtAt(source, into);
  const before = (at: number) => at >= 0 && (intoAt < 0 || at < intoAt);
  const names = circuits
    .filter((c) => c.inputs.length + c.outputs.length > 0)
    .map((c) => c.name)
    .filter((name) => !excluded.has(name) && before(declaredAt(source, name)));
  return [...new Set(names)];
}
