/**
 * Where the game is: VITE_GAME_ORIGIN if set, the local dev game in a
 * development build, otherwise app.simten.dev. The same rule as the sandbox's
 * origin (packages/sandbox/src/sandbox-client.ts), so a dev build's links into
 * the game open the game you are running.
 */
const GAME_ORIGIN =
  import.meta.env.VITE_GAME_ORIGIN ||
  (import.meta.env.PROD ? 'https://app.simten.dev' : 'http://localhost:3003');

/** A URL in the game, e.g. `gameUrl('/computer/full-adder')`. */
export function gameUrl(path = ''): string {
  return `${GAME_ORIGIN}${path}`;
}
