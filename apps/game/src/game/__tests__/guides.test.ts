/**
 * The first circuit with ports: its guide follows the player into the box,
 * through wiring its ports, back out, through testing, and on to Submit.
 */

import { executeCircuitCode, internalsOf } from '@simten/core/internal';
import { describe, expect, it } from 'vitest';
import { COMPONENT_STEPS, componentStep, guideFor, portsWired } from '../guides';
import { LEVELS } from '../levels';
import { LEVEL_ONE_STEPS } from '../onboarding';

const level = LEVELS.find((l) => l.id === 'making-a-component');
if (!level) throw new Error('no making-a-component');

const circuitsOf = (source: string) =>
  executeCircuitCode(source).circuits.map((c) => internalsOf(c).ir);

const stub = circuitsOf(level.stub);
const wiredSource = level.stub.replace(
  '    xor1.out.to(not1.in),\n',
  '    xor1.out.to(not1.in),\n    a.to(xor1.a),\n    b.to(xor1.b),\n    not1.out.to(result),\n',
);
const wired = circuitsOf(wiredSource);

const at = (shown: string, circuits = stub, flipped = false, solved = false) =>
  componentStep(level, { source: '', circuits, shown, flipped, solved });

describe('the making-a-component guide', () => {
  it('opens the box, wires its ports, goes back out, tests, then submits', () => {
    expect(at('TestBench')).toBe(0);
    expect(at('MyXnor')).toBe(1);
    expect(at('MyXnor', wired)).toBe(2);
    expect(at('TestBench', wired)).toBe(3);
    expect(at('TestBench', wired, true)).toBe(4);
    expect(at('TestBench', wired, true, true)).toBeNull();
  });

  it('steps back when a port comes unwired, wherever the player is', () => {
    const partly = circuitsOf(wiredSource.replace('    not1.out.to(result),\n', ''));
    expect(portsWired(partly.find((c) => c.name === 'MyXnor'))).toBe(false);
    expect(at('TestBench', partly, true)).toBe(0);
    expect(at('MyXnor', partly)).toBe(1);
  });

  it('points at the box, the canvas, the trail, the canvas, then Submit', () => {
    expect(COMPONENT_STEPS.map((s) => s.target)).toEqual([
      { node: 'x' },
      'canvas',
      'trail',
      'canvas',
      'submit',
    ]);
  });

  it('is the guide that level has, and level 1 keeps its own', () => {
    expect(guideFor(level)?.steps).toBe(COMPONENT_STEPS);
    const first = LEVELS[0];
    expect(first && guideFor(first)?.steps).toBe(LEVEL_ONE_STEPS);
    const xor = LEVELS.find((l) => l.id === 'xor');
    expect(xor && guideFor(xor)).toBeNull();
  });
});
