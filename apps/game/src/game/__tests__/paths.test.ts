import { describe, expect, it } from 'vitest';
import { LEVELS as ALL_LEVELS } from '../levels';
import { RENAMED_LEVELS, redirectFor } from '../paths';

const LEVELS = new Set(['nand', 'full-adder']);

function where(address: string): [number, string] | null {
  const response = redirectFor(new URL(address), LEVELS);
  return response ? [response.status, response.headers.get('Location') ?? ''] : null;
}

describe('redirectFor', () => {
  it('forwards the old address for good, level for level', () => {
    expect(where('https://play.simten.dev/')).toEqual([301, 'https://app.simten.dev/computer']);
    expect(where('https://play.simten.dev/nand')).toEqual([
      301,
      'https://app.simten.dev/computer/nand',
    ]);
    expect(where('https://play.simten.dev/full-adder?utm_source=reddit')).toEqual([
      301,
      'https://app.simten.dev/computer/full-adder?utm_source=reddit',
    ]);
  });

  it('forwards anything else on the old address to the same path', () => {
    expect(where('https://play.simten.dev/og-default.png')).toEqual([
      301,
      'https://app.simten.dev/og-default.png',
    ]);
  });

  it("sends the app's front page to the map, for now", () => {
    expect(where('https://app.simten.dev/')).toEqual([302, 'https://app.simten.dev/computer']);
    expect(where('https://app.simten.dev/?analytics=internal')).toEqual([
      302,
      'https://app.simten.dev/computer?analytics=internal',
    ]);
  });

  it('forwards every renamed level to its new id, for good', () => {
    for (const [old, now] of RENAMED_LEVELS) {
      const level = `https://app.simten.dev/computer/${now}`;
      expect(where(`https://app.simten.dev/computer/${old}`)).toEqual([301, level]);
      expect(where(`https://app.simten.dev/${old}`)).toEqual([301, level]);
      expect(where(`https://play.simten.dev/${old}`)).toEqual([301, level]);
    }
  });

  it('keeps the query string when forwarding a renamed level', () => {
    expect(where('https://app.simten.dev/first-wire?utm_source=google')).toEqual([
      301,
      'https://app.simten.dev/computer/nand?utm_source=google',
    ]);
    expect(where('https://play.simten.dev/first-wire?analytics=internal')).toEqual([
      301,
      'https://app.simten.dev/computer/nand?analytics=internal',
    ]);
  });

  it('renames only to levels that exist, and never shadows one', () => {
    const ids = new Set(ALL_LEVELS.map((l) => l.id));
    for (const [old, now] of RENAMED_LEVELS) {
      expect(ids.has(now), now).toBe(true);
      expect(ids.has(old), old).toBe(false);
    }
  });

  it('serves everything else', () => {
    expect(where('https://app.simten.dev/computer')).toBeNull();
    expect(where('https://app.simten.dev/computer/nand')).toBeNull();
    expect(where('https://app.simten.dev/e/country')).toBeNull();
    expect(where('https://app.simten.dev/computer/no-such-level')).toBeNull();
    expect(where('https://app.simten.dev/no-such-page')).toBeNull();
  });
});
