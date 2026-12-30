/**
 * Which step failed, and the sentence that says so.
 *
 * The latch's steps 2 and 4 carry the same inputs (s = 1, r = 1) and expect
 * different outputs: that difference is the memory the level teaches. The
 * panel used to find the failed column by searching for its inputs, so a
 * failure at step 4 reddened step 2.
 */

import { inProcessSandbox } from '@simten/sandbox/host';
import { afterAll, describe, expect, it } from 'vitest';
import { explain } from '../explain';
import { grade } from '../grade';
import { LEVELS_BY_ID } from '../levels';
import type { Level } from '../types';

// The grader as the browser runs it, with the sandbox in this process.
const sandbox = inProcessSandbox();
afterAll(() => sandbox.dispose());

function level(id: string): Level {
  const found = LEVELS_BY_ID.get(id);
  if (!found) throw new Error(`level ${id} missing`);
  return found;
}

// No memory: q just copies r (two NANDs make a buffer). That matches the latch
// for steps 1 to 3 and first goes wrong at step 4.
const COPIES_R = `export const Latch1 = circuit('Latch1', {
  nodes: { s: Switch, r: Switch, n1: Nand, n2: Nand, q: Led },
  connect: ({ nodes: { r, n1, n2, q } }) => [
    r.out.to(n1.a, n1.b),
    n1.out.to(n2.a, n2.b),
    n2.out.to(q.in),
  ],
});`;

// The NOT stub with its last wire missing: the LED is never driven.
const UNFINISHED_NOT = `export const Not1 = circuit('Not1', {
  nodes: { a: Switch, n1: Nand, result: Led },
  connect: ({ nodes: { a, n1 } }) => [a.out.to(n1.a)],
});`;

describe('a wrong output', () => {
  it('reports the step that failed, not the first step with the same inputs', async () => {
    const latch = level('sr-latch');
    expect(latch.vectors[3].inputs).toEqual(latch.vectors[1].inputs);

    const result = await grade(sandbox, latch, COPIES_R);
    if (result.status !== 'fail' || result.failure.kind !== 'vector') {
      throw new Error(`expected a wrong output, got ${JSON.stringify(result)}`);
    }
    expect(result.failure.index).toBe(3);
  });

  it('is explained with the step on a sequential level', async () => {
    const latch = level('sr-latch');
    const result = await grade(sandbox, latch, COPIES_R);
    expect(explain(result, latch)).toBe(
      'At step 4 (s = 1, r = 1), q should be 0 but your circuit gives 1.',
    );
  });

  it('names the instruction a CPU step ran, not its bits', async () => {
    const cpu = level('load');
    // The stub as given: nothing wired, so r0 is never loaded.
    const result = await grade(sandbox, cpu, cpu.stub);
    expect(explain(result, cpu)).toBe(
      'At step 1 (LOAD r0, 5), r0 should be 5 (0101) but your circuit gives 0 (0000).',
    );
  });

  it('is explained with the inputs on a truth-table level', async () => {
    const not = level('not');
    const result = await grade(sandbox, not, UNFINISHED_NOT);
    expect(explain(result, not)).toBe('With a = 0, result should be 1 but your circuit gives 0.');
  });

  it('shows the bits of a bus, padded to its width', async () => {
    const buses = level('buses');
    // The stub as given: nothing in the middle, so out stays 0.
    const result = await grade(sandbox, buses, buses.stub);
    expect(explain(result, buses)).toBe(
      'With a = 0 (0000), out should be 15 (1111) but your circuit gives 0 (0000).',
    );
  });

  it('gives a bus port its width as a top-level port too', async () => {
    const ported: Level = {
      ...level('buses'),
      target: 'Ported',
      allowed: ['Not'],
      vectors: [{ inputs: { a: 0 }, expect: { out: 7 } }],
    };
    const source = `export const Ported = circuit('Ported', {
  inputs: { a: bus(4) },
  outputs: { out: bus(4) },
  connect: ({ inputs, outputs }) => [inputs.a.to(outputs.out)],
});`;
    const result = await grade(sandbox, ported, source);
    expect(explain(result, ported)).toBe(
      'With a = 0 (0000), out should be 7 (0111) but your circuit gives 0 (0000).',
    );
  });
});

describe('a code error', () => {
  it('drops the compiler prefix and keeps what the player needs', () => {
    const message =
      "Circuit 'Not1' validation failed: - Port 'c' does not exist on node 'n1' (Nand). Available ports: a, b, out";
    expect(explain({ status: 'error', message }, level('not'))).toBe(
      "Port 'c' does not exist on node 'n1' (Nand). Available ports: a, b, out",
    );
  });
});
