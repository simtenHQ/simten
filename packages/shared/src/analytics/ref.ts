/**
 * `?ref=`: the site a visitor came from, when a redirect in the page lost it
 * (`apps/game/src/game/newcomer.ts`), or a link's own tag. A host or a short
 * name, never a full URL, so nothing about the page it came from travels.
 */

/** What a `ref` may be: a hostname, or a tag like `reddit`. */
const REF = /^[a-z0-9.-]{1,253}$/i;

/**
 * The `ref` in `href`, and `href` without it, so the address bar doesn't keep
 * it and a copied link isn't credited to the same place. Nothing when there's
 * no `ref`; an unusable one is still taken out, but not reported.
 */
export function takeRef(href: string): { cameFrom: string | null; url: string } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const ref = url.searchParams.get('ref');
  if (ref === null) return null;
  url.searchParams.delete('ref');
  return { cameFrom: REF.test(ref) ? ref.toLowerCase() : null, url: url.toString() };
}
