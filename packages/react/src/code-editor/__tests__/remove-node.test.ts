/**
 * removeNode: a node out of a circuit's source, with its wires, keeping the
 * rest as it was written.
 */
import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';
import { removeNode } from '../insert-wire';

const removed = (src: string, name: string) => {
  const r = removeNode(src, name);
  if (!r.ok) throw new Error(`expected a change, got ${r.reason}: ${r.message}`);
  // What's left still parses.
  parse(r.source, { ecmaVersion: 'latest', sourceType: 'module' });
  return r.source;
};

const XOR = `export default circuit('Xor1', {
  nodes: {
    a: Switch,
    b: Switch,
    n1: Nand,
    n2: Nand,
    result: Led,
  },
  connect: ({ nodes: { a, b, n1, n2, result } }) => [
    a.out.to(n1.a, n2.a), // a feeds both
    b.out.to(n1.b),
    n1.out.to(n2.b),
    n2.out.to(result.in),
  ],
});`;

describe('removeNode', () => {
  it('takes out its entry, its name in connect, and the wires from it', () => {
    const out = removed(XOR, 'n2');
    expect(out).not.toMatch(/n2: Nand/);
    expect(out).toContain('connect: ({ nodes: { a, b, n1, result } }) => [');
    expect(out).not.toContain('n2.out.to(result.in)');
  });

  it('cuts it out of a fan-out, keeping the wire and its comment for the rest', () => {
    const out = removed(XOR, 'n2');
    expect(out).toContain('a.out.to(n1.a), // a feeds both');
    // A wire whose only target was it goes too.
    expect(out).not.toContain('n1.out.to(n2.b)');
    expect(out).toContain('b.out.to(n1.b),');
  });

  it('leaves the other nodes and wires as they were', () => {
    const out = removed(XOR, 'n2');
    expect(out).toContain('    n1: Nand,\n    result: Led,');
    expect(out).toContain('b.out.to(n1.b),\n  ],');
  });

  it('works on a circuit written on one line', () => {
    const src = `export default circuit('X', {
  nodes: { a: Switch, n: Not, l: Led },
  connect: ({ nodes: { a, n, l } }) => [a.out.to(n.in), n.out.to(l.in)],
});`;
    const out = removed(src, 'n');
    expect(out).toContain('nodes: { a: Switch, l: Led },');
    expect(out).toContain('connect: ({ nodes: { a, l } }) => [],');
  });

  it('takes out the last node in the lists', () => {
    const src = XOR.replace('    result: Led,\n', '')
      .replace(', result }', ' }')
      .replace('    n2.out.to(result.in),\n', '');
    const out = removed(src, 'n2');
    expect(out).toContain('connect: ({ nodes: { a, b, n1 } }) => [');
  });

  it('says so for a node that is not there, or code that does not parse', () => {
    expect(removeNode(XOR, 'nope')).toMatchObject({ ok: false, reason: 'not-found' });
    expect(removeNode('export default circuit(', 'n1')).toMatchObject({
      ok: false,
      reason: 'syntax',
    });
  });
});
