/**
 * The canvas draws a circuit's own ports (#531): a composite from the inside,
 * with a control on each input and an indicator on each output, a primitive as
 * one box between them, and each reading the session's values as the session
 * keys them. A wire on a port's pin is a wire on the circuit's own port.
 */

import { bit, bus, circuit, simulate } from '@simten/core';
import { internalsOf, nodesOf } from '@simten/core/internal';
import { And, Xor } from '@simten/core/std';
import { describe, expect, it } from 'vitest';
import { projectCircuit } from '../circuit-to-flow';
import { editsFor } from '../edits';
import { hasPorts, ownEnd, portsView, withPortCircuits } from '../ports-view';

const HalfAdder = circuit('ViewHalfAdder', {
  inputs: { a: bit, b: bit, unused: bus(4) },
  outputs: { sum: bit, carry: bit },
  nodes: { x: Xor, n: And },
  connect: ({ inputs, outputs, nodes: { x, n } }) => [
    inputs.a.to(x.a, n.a),
    inputs.b.to(x.b, n.b),
    x.out.to(outputs.sum),
    n.out.to(outputs.carry),
  ],
});
const IR = internalsOf(HalfAdder).ir;
const definitions = withPortCircuits({
  resolveCircuit: (name) => (name === IR.name ? IR : undefined),
});

const wires = (view: ReturnType<typeof portsView>) =>
  view.connections.map(
    (c) => `${c.source.nodeId}.${c.source.portName}>${c.target.nodeId}.${c.target.portName}`,
  );

describe('portsView', () => {
  it('draws a composite from the inside, with a control on every input and a lamp on every output', () => {
    const view = portsView(IR);
    expect(view.nodes.map((n) => [n.id, n.componentRef, n.port, n.path])).toEqual([
      ['__boundary_in_a', 'Switch', 'a', 'a'],
      ['__boundary_in_b', 'Switch', 'b', 'b'],
      // Drawn though nothing reads it yet, so there's a pin to wire it from.
      ['__boundary_in_unused', 'Input', 'unused', 'unused'],
      ['__boundary_out_sum', 'Led', 'sum', 'sum'],
      ['__boundary_out_carry', 'Led', 'carry', 'carry'],
      ['x', 'Xor', undefined, undefined],
      ['n', 'And', undefined, undefined],
    ]);
    expect(wires(view)).toEqual([
      '__boundary_in_a.out>x.a',
      '__boundary_in_a.out>n.a',
      '__boundary_in_b.out>x.b',
      '__boundary_in_b.out>n.b',
      'x.out>__boundary_out_sum.in',
      'n.out>__boundary_out_carry.in',
    ]);
    expect(hasPorts(IR)).toBe(true);
  });

  it('draws a primitive as one box, the top level, between its controls and lamps', () => {
    const And2 = internalsOf(And).ir;
    const view = portsView(And2);
    const box = view.nodes.find((n) => n.id === 'circuit');
    expect(box?.path).toBe('');
    expect(wires(view)).toEqual(['a.out>circuit.a', 'b.out>circuit.b', 'circuit.out>out.in']);
  });

  it("reads each port's value from the session as the session keys it", () => {
    const sim = simulate(HalfAdder);
    sim.set({ a: 1, b: 1 });
    const ports = nodesOf(sim).ports();

    const view = portsView(IR);
    const positions = Object.fromEntries(view.nodes.map((n) => [n.id, { x: 0, y: 0 }]));
    const { nodes } = projectCircuit(view, positions, definitions);
    const read = (id: string) => {
      const key = nodes.find((n) => n.id === id)?.data.valueKey;
      return key === undefined ? undefined : ports.get(key);
    };
    expect(
      ['a', 'b', 'sum', 'carry'].map((p) =>
        read(`__boundary_${p === 'a' || p === 'b' ? 'in' : 'out'}_${p}`),
      ),
    ).toEqual([1, 1, 0, 1]);
    // A port's switch is set by the port's name.
    expect(nodes.find((n) => n.id === '__boundary_in_a')?.data.path).toBe('a');
  });

  it("names a wire on a port's pin as the circuit's own port, and keeps the ports from deleting", () => {
    const view = portsView(IR);
    expect(ownEnd(view, { node: '__boundary_in_a', port: 'out' })).toEqual({ node: '', port: 'a' });
    expect(ownEnd(view, { node: '__boundary_out_sum', port: 'in' })).toEqual({
      node: '',
      port: 'sum',
    });
    expect(ownEnd(view, { node: 'x', port: 'a' })).toEqual({ node: 'x', port: 'a' });
    const { canDeleteNode } = editsFor(view, {}, { circuit: 'ViewHalfAdder' });
    expect(canDeleteNode?.('x')).toBe(true);
    expect(canDeleteNode?.('__boundary_in_a')).toBe(false);
  });
});
