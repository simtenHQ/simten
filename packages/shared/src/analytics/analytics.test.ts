import { afterEach, describe, expect, it, vi } from 'vitest';
import { posthogProxy, upstreamFor } from './proxy';
import { redactProperties, redactUrl } from './redact';
import { takeRef } from './ref';

describe('redactUrl', () => {
  it("takes a share's hash out of Simten's URLs", () => {
    expect(redactUrl('https://simten.dev/circuit/s/0123456789abcdef0123')).toBe(
      'https://simten.dev/circuit/s/:hash',
    );
    expect(redactUrl('/circuit/s/0123456789abcdef0123')).toBe('/circuit/s/:hash');
  });

  it('keeps only utm_ parameters, and drops the fragment', () => {
    expect(redactUrl('https://app.simten.dev/xor?utm_source=reddit&code=secret#tour')).toBe(
      'https://app.simten.dev/xor?utm_source=reddit',
    );
    expect(redactUrl('/blog/pong?draft=1')).toBe('/blog/pong');
  });

  it("leaves other sites' URLs alone", () => {
    const reddit = 'https://www.reddit.com/r/FPGA/comments/abc/simten/?share=1';
    expect(redactUrl(reddit)).toBe(reddit);
  });

  it('treats the page origin as its own in development', () => {
    expect(redactUrl('http://localhost:3001/circuit/s/abc?x=1', 'http://localhost:3001')).toBe(
      'http://localhost:3001/circuit/s/:hash',
    );
  });

  it('redacts only the properties that hold a URL or path', () => {
    expect(
      redactProperties({
        $current_url: 'https://simten.dev/circuit/s/abc',
        $pathname: '/circuit/s/abc',
        $referrer: 'https://simten.dev/?ref=x',
        level: 'xor',
      }),
    ).toEqual({
      $current_url: 'https://simten.dev/circuit/s/:hash',
      $pathname: '/circuit/s/:hash',
      $referrer: 'https://simten.dev/',
      level: 'xor',
    });
  });
});

describe('posthogProxy', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('passes on everything outside /e', async () => {
    expect(await posthogProxy(new Request('https://simten.dev/blog'))).toBeNull();
    expect(await posthogProxy(new Request('https://simten.dev/everything'))).toBeNull();
  });

  it('sends scripts to the assets host and events to the API host', () => {
    expect(upstreamFor('/static/array.js')).toBe('eu-assets.i.posthog.com');
    expect(upstreamFor('/array/phc_x/config.js')).toBe('eu-assets.i.posthog.com');
    expect(upstreamFor('/i/v0/e/')).toBe('eu.i.posthog.com');
  });

  it('forwards without cookies, from the visitor', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('ok'));
    vi.stubGlobal('fetch', fetch);
    await posthogProxy(
      new Request('https://simten.dev/e/i/v0/e/?ver=1', {
        method: 'POST',
        body: '{}',
        headers: { cookie: 'a=b', 'cf-connecting-ip': '203.0.113.7' },
      }),
    );
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://eu.i.posthog.com/i/v0/e/?ver=1');
    const headers = new Headers(init?.headers);
    expect(headers.has('cookie')).toBe(false);
    expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
  });

  it("answers /e/country itself, with Cloudflare's country", async () => {
    const request = Object.assign(new Request('https://simten.dev/e/country'), {
      cf: { country: 'DE' },
    });
    const response = await posthogProxy(request);
    expect(await response?.json()).toEqual({ country: 'DE' });
  });
});

describe('takeRef', () => {
  it('reads the ref and gives the URL back without it', () => {
    expect(takeRef('https://app.simten.dev/computer/nand?ref=www.reddit.com')).toEqual({
      cameFrom: 'www.reddit.com',
      url: 'https://app.simten.dev/computer/nand',
    });
    expect(takeRef('https://app.simten.dev/computer/nand?utm_source=x&ref=Reddit#a')).toEqual({
      cameFrom: 'reddit',
      url: 'https://app.simten.dev/computer/nand?utm_source=x#a',
    });
  });

  it('leaves a URL without one alone', () => {
    expect(takeRef('https://app.simten.dev/computer/nand?node=n1')).toBeNull();
  });

  it("takes out a ref that isn't a host or a tag, without reporting it", () => {
    expect(takeRef('https://simten.dev/?ref=https%3A%2F%2Fevil.example%2Fpath')).toEqual({
      cameFrom: null,
      url: 'https://simten.dev/',
    });
  });
});
