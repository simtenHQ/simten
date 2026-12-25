import { describe, expect, it } from 'vitest';
import { redirectFor } from '../paths';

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

  it('serves everything else', () => {
    expect(where('https://app.simten.dev/computer')).toBeNull();
    expect(where('https://app.simten.dev/computer/nand')).toBeNull();
    expect(where('https://app.simten.dev/e/country')).toBeNull();
  });
});
