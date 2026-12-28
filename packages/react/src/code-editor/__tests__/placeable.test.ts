import { type CircuitIR, executeCircuitCode, internalsOf } from '@simten/core/internal';
import { describe, expect, it } from 'vitest';
import { placeableCircuits } from '../placeable';

const SOURCE = `
const Xor2 = circuit('Xor2', {
  inputs: { a: bit, b: bit },
  outputs: { result: bit },
  nodes: { xor: Xor },
  connect: ({ inputs: { a, b }, outputs: { result }, nodes: { xor } }) => [
    a.to(xor.a), b.to(xor.b), xor.out.to(result),
  ],
});

// Uses Xor2, so it holds it.
const Pair = circuit('Pair', {
  inputs: { a: bit, b: bit },
  outputs: { y: bit },
  nodes: { x: Xor2 },
  connect: ({ inputs, outputs, nodes: { x } }) => [
    inputs.a.to(x.a), inputs.b.to(x.b), x.result.to(outputs.y),
  ],
});

// Named apart from its variable: a node can't refer to it as 'Renamed'.
const Other = circuit('Renamed', {
  inputs: { a: bit },
  outputs: { y: bit },
  nodes: { n: Not },
  connect: ({ inputs, outputs, nodes: { n } }) => [inputs.a.to(n.in), n.out.to(outputs.y)],
});

// No ports: a test bench, nothing to wire it to.
export default circuit('Bench', {
  nodes: { a: Switch, b: Switch, p: Pair, out: Led },
  connect: ({ nodes: { a, b, p, out } }) => [a.out.to(p.a), b.out.to(p.b), p.y.to(out.in)],
});
`;

const compiled = executeCircuitCode(SOURCE);
const circuits = compiled.circuits.map((c) => internalsOf(c).ir);
const byName = new Map(circuits.map((c) => [c.name, c]));
const definitions = { resolveCircuit: (name: string) => byName.get(name) };

describe('placeableCircuits', () => {
  it("offers the code's own circuits with ports, by the names the code gives them", () => {
    expect(compiled.error).toBeNull();
    expect(placeableCircuits(SOURCE, circuits, definitions, 'Bench')).toEqual(['Xor2', 'Pair']);
  });

  it('leaves out the circuit added to, and every circuit that holds it', () => {
    // Inside Xor2: Pair holds it, so adding a Pair would put Xor2 inside itself.
    expect(placeableCircuits(SOURCE, circuits, definitions, 'Xor2')).toEqual([]);
    expect(placeableCircuits(SOURCE, circuits, definitions, 'Pair')).toEqual(['Xor2']);
  });

  it('leaves out a circuit declared below the one added to, which isn’t there yet', () => {
    const source = `${SOURCE}
const Late = circuit('Late', {
  inputs: { a: bit },
  outputs: { y: bit },
  nodes: { n: Not },
  connect: ({ inputs, outputs, nodes: { n } }) => [inputs.a.to(n.in), n.out.to(outputs.y)],
});`;
    const late = executeCircuitCode(source).circuits.map((c) => internalsOf(c).ir);
    const lateDefs = { resolveCircuit: (n: string) => late.find((c) => c.name === n) };
    expect(placeableCircuits(source, late, lateDefs, 'Pair')).toEqual(['Xor2']);
    expect(placeableCircuits(source, late, lateDefs, 'Late')).toEqual(['Xor2', 'Pair']);
  });

  it('stops on a circuit that refers back to itself', () => {
    const pair = byName.get('Pair');
    if (!pair?.nodes[0]) throw new Error('no Pair');
    const loop: CircuitIR = {
      ...pair,
      name: 'Loop',
      nodes: [{ ...pair.nodes[0], id: 'l', componentRef: 'Loop' }],
    };
    const defs = { resolveCircuit: (n: string) => (n === 'Loop' ? loop : byName.get(n)) };
    const list = [...circuits, loop];
    expect(() => placeableCircuits(SOURCE, list, defs, 'Xor2')).not.toThrow();
  });
});
