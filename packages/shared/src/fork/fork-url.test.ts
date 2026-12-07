import { describe, expect, it, vi } from 'vitest';
import { forkUrl } from './fork-url';

const HOST = 'https://simten.dev';
const SOURCE = "const Toggle = circuit('Toggle', {})";

describe('forkUrl', () => {
  it('creates a share and opens its link', async () => {
    const shareCircuit = vi.fn(async () => ({ hash: '0123456789abcdef0123' }));
    expect(await forkUrl({ source: SOURCE, shareCircuit, host: HOST })).toBe(
      `${HOST}/circuit/s/0123456789abcdef0123`,
    );
    expect(shareCircuit).toHaveBeenCalledWith(SOURCE);
  });
});
