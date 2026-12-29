/**
 * ELK lays a half adder out with its inputs and outputs on rails, in the order
 * they were declared, and routes every wire at right angles from pin to pin,
 * no two wires sharing a vertical run.
 */

import { describe, expect, it } from 'vitest';
import { elkLayout, type LaidWire, type MeasuredNode, UNWIRED_GAP, type XY } from '../elk-layout';

const io = (id: string, side: 'in' | 'out', rail: 'first' | 'last'): MeasuredNode => ({
  id,
  width: 100,
  height: 80,
  rail,
  pins: [
    {
      handle: side === 'out' ? 'out-out' : 'in-in',
      side,
      at: { x: side === 'out' ? 106 : -6, y: 40 },
    },
  ],
});

const gate = (id: string): MeasuredNode => ({
  id,
  width: 72,
  height: 64,
  pins: [
    { handle: 'in-a', side: 'in', at: { x: -6, y: 32 } },
    { handle: 'in-b', side: 'in', at: { x: -6, y: 48 } },
    { handle: 'out-out', side: 'out', at: { x: 78, y: 40 } },
  ],
});

const wire = (id: string, source: string, target: string, pin: string): LaidWire => ({
  id,
  source,
  sourceHandle: 'out-out',
  target,
  targetHandle: `in-${pin}`,
});

// Listed with the outputs first: the rails put them last all the same.
const nodes = [
  io('sum', 'in', 'last'),
  io('carry', 'in', 'last'),
  io('a', 'out', 'first'),
  io('b', 'out', 'first'),
  gate('xor'),
  gate('and'),
];
const wires = [
  wire('a-xor', 'a', 'xor', 'a'),
  wire('b-xor', 'b', 'xor', 'b'),
  wire('a-and', 'a', 'and', 'a'),
  wire('b-and', 'b', 'and', 'b'),
  wire('xor-sum', 'xor', 'sum', 'in'),
  wire('and-carry', 'and', 'carry', 'in'),
];

describe('ELK layout', async () => {
  const { positions, routes } = await elkLayout(nodes, wires);
  const at = (id: string) => positions[id] ?? { x: Number.NaN, y: Number.NaN };

  it('puts inputs in the first column and outputs in the last, in order', () => {
    expect(at('a').x).toBe(at('b').x);
    expect(at('a').y).toBeLessThan(at('b').y);
    expect(at('sum').y).toBeLessThan(at('carry').y);
    expect(at('sum').x).toBe(at('carry').x);
    for (const id of ['xor', 'and']) {
      expect(at(id).x).toBeGreaterThan(at('a').x);
      expect(at(id).x).toBeLessThan(at('sum').x);
    }
  });

  it('routes every wire from its source pin to its target pin', () => {
    for (const w of wires) {
      const route = routes[w.id] ?? [];
      const pin = (node: string, handle: string) => {
        const p = nodes.find((x) => x.id === node)?.pins.find((x) => x.handle === handle);
        return { x: at(node).x + (p?.at.x ?? 0), y: at(node).y + (p?.at.y ?? 0) };
      };
      expect(route[0]).toEqual(pin(w.source, w.sourceHandle));
      expect(route.at(-1)).toEqual(pin(w.target, w.targetHandle));
    }
  });

  it('routes at right angles', () => {
    for (const route of Object.values(routes)) {
      for (let i = 1; i < route.length; i++) {
        const [p, q] = [route[i - 1] as XY, route[i] as XY];
        expect(p.x === q.x || p.y === q.y).toBe(true);
      }
    }
  });

  it('gives wires from different pins vertical runs of their own', () => {
    const runs = wires.flatMap((w) => {
      const route = routes[w.id] ?? [];
      return route.slice(1).flatMap((q, i) => {
        const p = route[i] as XY;
        return p.x === q.x && p.y !== q.y
          ? [{ from: w.source, x: p.x, lo: Math.min(p.y, q.y), hi: Math.max(p.y, q.y) }]
          : [];
      });
    });
    for (const r of runs) {
      for (const s of runs) {
        if (r.from === s.from || r.x !== s.x) continue;
        expect(r.hi <= s.lo || s.hi <= r.lo).toBe(true);
      }
    }
  });
});

describe('ELK layout, nothing wired yet', async () => {
  // A level as it opens: two switches and a light, and nothing between them.
  const open = [io('a', 'out', 'first'), io('b', 'out', 'first'), io('result', 'in', 'last')];
  const { positions } = await elkLayout(open, []);
  const at = (id: string) => positions[id] ?? { x: Number.NaN, y: Number.NaN };

  it('leaves room between the switches and the light for the parts to come', () => {
    expect(at('result').x - (at('a').x + 100)).toBe(UNWIRED_GAP);
  });
});
