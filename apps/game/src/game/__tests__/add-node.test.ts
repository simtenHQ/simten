/**
 * "+ Add node" on every level: each circuit its menu offers (the ones the level
 * hands over, then the gates it allows), added to its stub,
 * gives code that still compiles with the new node in the target circuit, and
 * keeps doing so as a player adds more.
 */

import { executeCircuitCode, internalsOf } from '@simten/core/internal';
import { insertNode } from '@simten/react/code-editor';
import { describe, expect, it } from 'vitest';
import { givenCircuits } from '../circuits';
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
    for (const circuit of [...givenCircuits(level), ...level.allowed]) {
      // Into the circuit the player builds, as the menu does from inside it.
      const r = insertNode(source, circuit, { into: level.target });
      if (!r.ok) throw new Error(`${circuit}: ${r.reason}`);
      source = r.source;
      expect(nodesOf(source, level.target)).toContain(`${r.name}:${circuit}`);
    }
    // A second of the first circuit gets the next number.
    const first = level.allowed[0];
    if (first) {
      const again = insertNode(source, first, { into: level.target });
      if (!again.ok) throw new Error(again.reason);
      expect(again.name).toMatch(/2$/);
      expect(nodesOf(again.source, level.target)).toContain(`${again.name}:${first}`);
    }
  });
});
