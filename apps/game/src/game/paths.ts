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
 * Level ids that have been renamed, old to new. A level's id is its URL, so
 * each rename left the old address in search results and shared links (Google
 * still sends visitors to `/first-wire`). Add a line here whenever an id
 * changes; a level dropped with no successor is left to the not-found page.
 */
export const RENAMED_LEVELS: ReadonlyMap<string, string> = new Map([
  ['first-wire', 'nand'],
  ['not-from-nand', 'not'],
  ['and-from-nand', 'and'],
  ['or-from-nand', 'or'],
  ['nor-from-nand', 'nor'],
  ['xor-from-nand', 'xor'],
  ['xnor-from-nand', 'xnor'],
  ['latch', 'sr-latch'],
]);

/** The renamed level an old path (`/<old id>` or `${MAP_PATH}/<old id>`) is for. */
function renamedLevel(pathname: string): string | undefined {
  const id = pathname.startsWith(`${MAP_PATH}/`)
    ? pathname.slice(MAP_PATH.length + 1)
    : pathname.slice(1);
  return RENAMED_LEVELS.get(id);
}

/**
 * Where a request should go instead, or null to serve it.
 *
 * - The old address forwards for good (301): a level to the same level under
 *   `MAP_PATH`, the front page to the map, anything else to the same path.
 * - A renamed level's old address, with or without `MAP_PATH`, forwards for
 *   good (301) to the level under its new id, on either host.
 * - The app's own front page goes to the map for now (302, since it will be a
 *   dashboard once there is more than one course).
 *
 * The query string comes along, so `?utm_` tags and `?analytics=` survive.
 */
export function redirectFor(url: URL, levelIds: ReadonlySet<string>): Response | null {
  const { pathname, search } = url;
  const oldHost = url.hostname === OLD_HOST;
  const origin = oldHost ? `https://${APP_HOST}` : url.origin;
  const renamed = renamedLevel(pathname);
  if (renamed) return Response.redirect(`${origin}${MAP_PATH}/${renamed}${search}`, 301);
  if (oldHost) {
    const id = pathname.slice(1);
    const path = pathname === '/' ? MAP_PATH : levelIds.has(id) ? `${MAP_PATH}/${id}` : pathname;
    return Response.redirect(`${origin}${path}${search}`, 301);
  }
  if (pathname === '/') return Response.redirect(`${origin}${MAP_PATH}${search}`, 302);
  return null;
}

/**
 * The Discord server, by way of simten.dev so the invite can change in one
 * place (apps/web/src/routes/discord.ts) without a game deploy.
 */
export const DISCORD_URL = 'https://simten.dev/discord';
