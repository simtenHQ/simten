/**
 * Where the game lives. The journey is one course under `/computer`, so the
 * app's own pages (and later, shared links under `/s/`) never clash with a
 * level's id.
 */

/** The journey's map. Levels are `${MAP_PATH}/<level id>`. */
export const MAP_PATH = '/computer';

/** The address the game is served from. */
export const APP_HOST = 'app.simten.dev';

/** Its old address, which now forwards here. */
export const OLD_HOST = 'play.simten.dev';

/**
 * Where a request should go instead, or null to serve it.
 *
 * - The old address forwards for good (301): a level to the same level under
 *   `MAP_PATH`, the front page to the map, anything else to the same path.
 * - The app's own front page goes to the map for now (302, since it will be a
 *   dashboard once there is more than one course).
 *
 * The query string comes along, so `?utm_` tags and `?analytics=` survive.
 */
export function redirectFor(url: URL, levelIds: ReadonlySet<string>): Response | null {
  const { pathname, search } = url;
  if (url.hostname === OLD_HOST) {
    const id = pathname.slice(1);
    const path = pathname === '/' ? MAP_PATH : levelIds.has(id) ? `${MAP_PATH}/${id}` : pathname;
    return Response.redirect(`https://${APP_HOST}${path}${search}`, 301);
  }
  if (pathname === '/') return Response.redirect(`${url.origin}${MAP_PATH}${search}`, 302);
  return null;
}

/**
 * The Discord server, by way of simten.dev so the invite can change in one
 * place (apps/web/src/routes/discord.ts) without a game deploy.
 */
export const DISCORD_URL = 'https://simten.dev/discord';
