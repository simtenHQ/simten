import { describe, expect, it } from 'vitest';
import { givenCircuits } from '../circuits';
import { LEVELS, LEVELS_BY_ID } from '../levels';

function given(id: string): string[] {
  const level = LEVELS_BY_ID.get(id);
  if (!level) throw new Error(`missing level ${id}`);
  return givenCircuits(level);
}

describe('givenCircuits', () => {
  it('lists the circuits a stub hands over, in order', () => {
    expect(given('full-adder')).toEqual(['HalfAdder']);
    expect(given('arithmetic-logic-unit')).toEqual([
      'Mux2',
      'Mux4',
      'HalfAdder',
      'FullAdder',
      'Invert4',
      'Adder4',
      'Subtract4',
    ]);
  });

  it('leaves out a circuit the player is meant to finish', () => {
    expect(given('load')).not.toContain('Control');
    expect(given('load')).toContain('Instruction');
    // Carried over from the last level, so not empty, but still theirs.
    expect(given('jump')).not.toContain('Control');
  });

  it('lists nothing when the stub only holds the circuit to write', () => {
    expect(given('nand')).toEqual([]);
    // The counter's stub defines its target with `const` rather than
    // `export default`; that is the player's circuit, not a given one.
    expect(given('counter')).toEqual([]);
  });

  it('never lists a level its own target', () => {
    for (const level of LEVELS) expect(givenCircuits(level)).not.toContain(level.target);
  });
});
