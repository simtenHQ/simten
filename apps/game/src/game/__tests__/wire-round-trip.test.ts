/**
 * insertWire and removeWire against every level's reference solution.
 *
 * Rebuild: empty every `connect` in the solution, add its wires back one at a
 * time with insertWire, and the circuits compile to the same wires. Remove:
 * take each wire out with removeWire, and exactly that wire is gone. Between
 * them they cover fan-out, circuits with their own ports (`inputs.a`,
 * `outputs.sum`), helper circuits above the one being built, and buses
 * through Splitter and Combiner nodes, as the levels write them. The rebuild
 * checks port widths too, so no valid wire is ever refused as too wide.
 */

import type { Circuit } from '@simten/core';
import { executeCircuitCode, internalsOf } from '@simten/core/internal';
import { portWidths } from '@simten/react';
import { insertWire, removeWire, type WireEnd } from '@simten/react/code-editor';
import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';

const SOURCES = import.meta.glob<string>('../solutions/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const levels = Object.entries(SOURCES)
  .map(([path, source]) => [path.replace(/^.*\/|\.ts$/g, ''), source] as const)
  .filter(([id]) => id !== 'index');

interface Wire {
  from: WireEnd;
  to: WireEnd;
}

const key = ({ from, to }: Wire) => `${from.node}.${from.port}->${to.node}.${to.port}`;

function compile(source: string): Circuit[] {
  const result = executeCircuitCode(source);
  if (result.error) throw new Error(result.error);
  return result.circuits;
}

/** Each circuit's wires, by circuit name, in the order connect made them. */
function wiresOf(source: string): Map<string, Wire[]> {
  return new Map(
    compile(source).map((c) => [
      c.name,
      internalsOf(c).ir.connections.map((w) => ({
        from: { node: w.source.nodeId, port: w.source.portName },
        to: { node: w.target.nodeId, port: w.target.portName },
      })),
    ]),
  );
}

const keysOf = (wires: Map<string, Wire[]>) =>
  new Map([...wires].map(([name, ws]) => [name, ws.map(key).sort()]));

/** The source with every `connect` array emptied, comments and all. */
function unwired(source: string): string {
  const arrays: { start: number; end: number }[] = [];
  const visit = (n: unknown): void => {
    if (!n || typeof n !== 'object') return;
    const node = n as Record<string, unknown> & { type?: string };
    if (
      node.type === 'Property' &&
      (node.key as { name?: string }).name === 'connect' &&
      (node.value as { body?: { type: string } }).body?.type === 'ArrayExpression'
    ) {
      const body = (node.value as { body: { start: number; end: number } }).body;
      arrays.push({ start: body.start, end: body.end });
    }
    for (const v of Object.values(node)) {
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v === 'object') visit(v);
    }
  };
  visit(parse(source, { ecmaVersion: 'latest', sourceType: 'module' }));
  let out = source;
  for (const { start, end } of arrays.sort((a, b) => b.start - a.start)) {
    out = `${out.slice(0, start)}[]${out.slice(end)}`;
  }
  return out;
}

describe('every level’s wires, rebuilt with insertWire', () => {
  it.each(levels)('%s', (_id, source) => {
    const want = wiresOf(source);
    const widths = new Map(compile(source).map((c) => [c.name, portWidths(internalsOf(c).ir)]));
    let src = unwired(source);
    for (const [circuit, wires] of want) {
      for (const w of wires) {
        // Widths from the finished circuit: a valid wire is never refused as too wide.
        const r = insertWire(src, w.from, w.to, { into: circuit, widthOf: widths.get(circuit) });
        if (!r.ok) throw new Error(`${circuit} ${key(w)}: ${r.reason}: ${r.message}`);
        src = r.source;
      }
    }
    expect(keysOf(wiresOf(src))).toEqual(keysOf(want));
  });
});

describe('every level’s wires, taken out one at a time with removeWire', () => {
  it.each(levels)('%s', (_id, source) => {
    const want = keysOf(wiresOf(source));
    for (const [circuit, wires] of wiresOf(source)) {
      for (const w of wires) {
        const r = removeWire(source, w.from, w.to, { into: circuit });
        if (!r.ok) throw new Error(`${circuit} ${key(w)}: ${r.reason}: ${r.message}`);
        const got = keysOf(wiresOf(r.source));
        const expected = new Map(want);
        expected.set(
          circuit,
          (want.get(circuit) ?? []).filter((k) => k !== key(w)),
        );
        expect(got).toEqual(expected);
      }
    }
  });
});
