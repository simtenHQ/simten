/**
 * The first circuit with ports comes built: its guide has the player open
 * it, look inside and go back out, try it, then submit.
 */

import { describe, expect, it } from 'vitest';
import { COMPONENT_STEPS, componentStep, guideFor } from '../guides';
import { LEVELS } from '../levels';
import { LEVEL_ONE_STEPS } from '../onboarding';

const level = LEVELS.find((l) => l.id === 'making-a-component');
if (!level) throw new Error('no making-a-component');

const at = (shown: string, visited: string[], flipped = false, solved = false) =>
  componentStep(level, {
    source: '',
    circuits: [],
    shown,
    visited: new Set(visited),
    flipped,
    solved,
  });

describe('the making-a-component guide', () => {
  it('opens the box, goes back out, tries it, then submits', () => {
    expect(at('TestBench', ['TestBench'])).toBe(0);
    expect(at('LightsReminder', ['TestBench', 'LightsReminder'])).toBe(1);
    expect(at('TestBench', ['TestBench', 'LightsReminder'])).toBe(2);
    expect(at('TestBench', ['TestBench', 'LightsReminder'], true)).toBe(3);
    expect(at('TestBench', ['TestBench', 'LightsReminder'], true, true)).toBeNull();
  });

  it('asks them to look inside before trying it, even with the switches flipped', () => {
    expect(at('TestBench', ['TestBench'], true)).toBe(0);
  });

  it('points at the canvas throughout, then Submit', () => {
    expect(COMPONENT_STEPS.map((s) => s.target)).toEqual(['canvas', 'canvas', 'canvas', 'submit']);
  });

  it('is the guide that level has, and level 1 keeps its own', () => {
    expect(guideFor(level)?.steps).toBe(COMPONENT_STEPS);
    const first = LEVELS[0];
    expect(first && guideFor(first)?.steps).toBe(LEVEL_ONE_STEPS);
    const xor = LEVELS.find((l) => l.id === 'xor');
    expect(xor && guideFor(xor)).toBeNull();
  });
});
