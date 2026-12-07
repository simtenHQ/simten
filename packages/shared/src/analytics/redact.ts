/**
 * What a URL may say before it leaves the browser.
 *
 * A share link's hash opens someone's circuit, and a query string can carry
 * anything. So Simten's own URLs keep their path, with a share's hash taken
 * out, and only `utm_` parameters, which say where a visitor came from.
 * Other sites' URLs, like a referring Reddit thread, are left alone.
 */

const SHARE = /^\/circuit\/s\/[^/?#]+/;

const ownPath = (pathname: string) => pathname.replace(SHARE, '/circuit/s/:hash');

const isOwn = (host: string) => host === 'simten.dev' || host.endsWith('.simten.dev');

/** `value` with a share's hash and every non-`utm_` parameter taken out, if it's Simten's. */
export function redactUrl(value: string, origin?: string): string {
  if (value.startsWith('/')) return ownPath(value.split(/[?#]/)[0] ?? value);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  if (!isOwn(url.hostname) && url.origin !== origin) return value;
  const kept = new URLSearchParams(
    [...url.searchParams].filter(([name]) => name.startsWith('utm_')),
  ).toString();
  return `${url.origin}${ownPath(url.pathname)}${kept ? `?${kept}` : ''}`;
}

/** Event properties that hold a URL or a path. */
const URLISH = /url|referrer|pathname/i;

/** `properties` with every URL or path in them redacted. */
export function redactProperties<T extends Record<string, unknown>>(
  properties: T,
  origin?: string,
): T {
  const out: Record<string, unknown> = { ...properties };
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === 'string' && URLISH.test(key)) out[key] = redactUrl(value, origin);
  }
  return out as T;
}
