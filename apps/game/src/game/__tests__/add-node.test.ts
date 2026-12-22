/**
 * "+ Add node" on every level: each part a level allows, added to its stub,
 * gives code that still compiles with the new node in the target circuit, and
 * keeps doing so as a player adds more.
 */

import { executeCircuitCode, internalsOf } from '@simten/core/internal';
import { insertNode, isPartFactory } from '@simten/react/code-editor';
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';

const nodesOf = (source: string, target: string) => {
  const result = executeCircuitCode(source);
  expect(result.error).toBeNull();
  const circuit = result.circuits.find((c) => c.name === target);
  if (!circuit) throw new Error(`no ${target}`);
  return internalsOf(circuit).ir.nodes.map((n) => `${n.id}:${n.componentRef}`);
};

describe('adding a node to a level stub', () => {
  it.each(LEVELS.map((l) => [l.id, l] as const))('%s', (_id, level) => {
    let source = level.stub;
    for (const part of level.allowed) {
      const r = insertNode(source, part, { call: isPartFactory(part) });
      if (!r.ok) throw new Error(`${part}: ${r.reason}`);
      source = r.source;
      expect(nodesOf(source, level.target)).toContain(`${r.name}:${part}`);
    }
    // A second of the first part gets the next number.
    const first = level.allowed[0];
    if (first) {
      const again = insertNode(source, first, { call: isPartFactory(first) });
      if (!again.ok) throw new Error(again.reason);
      expect(again.name).toMatch(/2$/);
      expect(nodesOf(again.source, level.target)).toContain(`${again.name}:${first}`);
    }
  });
});
