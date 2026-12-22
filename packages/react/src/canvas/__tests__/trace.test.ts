/**
 * Tracing: which wires share a net, what feeds a node, and how a hovered
 * wire's value reads.
 */

import { describe, expect, it } from 'vitest';
import { formatValue, netOf, upstreamCone } from '../trace';

const wire = (id: string, source: string, target: string, pin = 'out') => ({
  id,
  source,
  target,
  sourceHandle: `out-${pin}`,
});

describe('netOf', () => {
  it('groups the wires from one output pin, and only those', () => {
    const [a, b, c] = [wire('a', 'x', 'y'), wire('b', 'x', 'z'), wire('c', 'x', 'z', 'carry')];
    expect(netOf(a)).toBe(netOf(b));
    expect(netOf(a)).not.toBe(netOf(c));
    expect(netOf(a)).not.toBe(netOf(wire('d', 'w', 'y')));
  });
});

describe('upstreamCone', () => {
  it('walks back from a node to the inputs, leaving out what it feeds and its siblings', () => {
    // a, b -> and1 -> or1 -> led;  c -> or1;  a -> other
    const wires = [
      wire('w1', 'a', 'and1'),
      wire('w2', 'b', 'and1'),
      wire('w3', 'and1', 'or1'),
      wire('w4', 'c', 'or1'),
      wire('w5', 'or1', 'led'),
      wire('w6', 'a', 'other'),
    ];
    const cone = upstreamCone(wires, 'or1');
    expect([...cone.nodes].sort()).toEqual(['a', 'and1', 'b', 'c', 'or1']);
    expect([...cone.edges].sort()).toEqual(['w1', 'w2', 'w3', 'w4']);
  });

  it('ends on a feedback loop', () => {
    // A register fed back through an adder: in -> add -> reg -> add.
    const wires = [wire('w1', 'in', 'add'), wire('w2', 'add', 'reg'), wire('w3', 'reg', 'add')];
    const cone = upstreamCone(wires, 'reg');
    expect([...cone.nodes].sort()).toEqual(['add', 'in', 'reg']);
    expect([...cone.edges].sort()).toEqual(['w1', 'w2', 'w3']);
  });

  it('is the node alone when nothing feeds it', () => {
    const cone = upstreamCone([wire('w1', 'a', 'led')], 'a');
    expect([...cone.nodes]).toEqual(['a']);
    expect(cone.edges.size).toBe(0);
  });
});

describe('formatValue', () => {
  it('shows a bit as is, a bus in hex and decimal, and no value as ?', () => {
    expect(formatValue(1, undefined)).toBe('1');
    expect(formatValue(0, undefined)).toBe('0');
    expect(formatValue(42, 8)).toBe('0x2A (42)');
    expect(formatValue(undefined, 8)).toBe('?');
  });
});
