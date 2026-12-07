/**
 * PostHog, through the app's own origin: `/e/...` on simten.dev or
 * play.simten.dev goes to PostHog's EU Cloud, so blockers that drop requests
 * to PostHog's own hosts don't drop Simten's events, and the pages need no
 * third-party origin in their Content Security Policy. After PostHog's
 * Cloudflare guide: scripts from the assets host, everything else from the
 * API host, the visitor's cookies never forwarded.
 *
 * `/e/country` answers with the visitor's country from Cloudflare, so events
 * can say where people are without PostHog seeing more than that: cookieless
 * mode strips the IP before GeoIP would run.
 */

export const PROXY_PATH = '/e';

const API_HOST = 'eu.i.posthog.com';
const ASSET_HOST = 'eu-assets.i.posthog.com';

/** Where a proxied path goes upstream. */
export function upstreamFor(path: string): string {
  return path.startsWith('/static/') || path.startsWith('/array/') ? ASSET_HOST : API_HOST;
}

/** PostHog's answer for a request under `/e`, or null for any other request. */
export async function posthogProxy(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== PROXY_PATH && !url.pathname.startsWith(`${PROXY_PATH}/`)) return null;
  const path = url.pathname.slice(PROXY_PATH.length) || '/';

  if (path === '/country') {
    const { cf } = request as Request & { cf?: { country?: string } };
    return Response.json(
      { country: cf?.country ?? null },
      { headers: { 'cache-control': 'no-store' } },
    );
  }

  const host = upstreamFor(path);
  const headers = new Headers(request.headers);
  headers.delete('cookie');
  headers.delete('authorization');
  headers.delete('host');
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-forwarded-for', ip);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  return fetch(`https://${host}${path}${url.search}`, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: 'manual',
  });
}
