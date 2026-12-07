/**
 * When events go out: never from a development build, held until analytics
 * starts, and with this browser remembered as ours on `?analytics=internal`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A browser at `search`, with its own localStorage. Returns the storage. */
function browser(search: string, nav: Record<string, unknown> = {}) {
  const store = new Map<string, string>();
  vi.stubGlobal('window', { location: { search, origin: 'https://simten.dev' } });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  vi.stubGlobal('navigator', nav);
  return store;
}

/** A fresh copy of the module, as a new page load gets. */
const analytics = () => import('./index');

describe('analytics', () => {
  let info: ReturnType<typeof vi.spyOn>;
  let fetch: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.resetModules();
    info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    fetch = vi.fn(async () => Response.json({ country: null }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps events tracked before it starts, and records them once it does', async () => {
    browser('?analytics=log');
    const { startAnalytics, track } = await analytics();
    // A level page's effect runs before the root's that starts analytics.
    track('level opened', { level: 'xor', saved: false, solved: 0 });
    expect(info).not.toHaveBeenCalled();
    startAnalytics('game', { production: false });
    expect(info).toHaveBeenCalledWith('[analytics]', 'level opened', {
      level: 'xor',
      saved: false,
      solved: 0,
    });
  });

  it('sends nothing from a development build', async () => {
    browser('');
    vi.stubGlobal('fetch', fetch);
    const { startAnalytics, track } = await analytics();
    startAnalytics('web', { production: false });
    track('example loaded', { example: 'snake' });
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });

  it('sends nothing when the browser asks not to be tracked', async () => {
    browser('', { globalPrivacyControl: true });
    vi.stubGlobal('fetch', fetch);
    const { startAnalytics } = await analytics();
    startAnalytics('web', { production: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('remembers ?analytics=internal, and forgets it on ?analytics=external', async () => {
    const store = browser('?analytics=internal');
    const first = await analytics();
    first.startAnalytics('web', { production: false });
    expect(store.get(first.INTERNAL_KEY)).toBe('1');

    vi.resetModules();
    vi.stubGlobal('window', { location: { search: '?analytics=external', origin: '' } });
    const later = await analytics();
    later.startAnalytics('web', { production: false });
    expect(store.has(later.INTERNAL_KEY)).toBe(false);
  });
});
