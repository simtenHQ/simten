/**
 * Pages that moved for good, answered with a 301 before the app renders, so
 * old links and search results still land somewhere.
 */

const MOVED: Record<string, string> = {
  // Renamed in October 2026, when the post moved onto MOS6502_Core.
  '/blog/building-a-cpu': '/blog/from-nand-to-6502',
};

/** Where `pathname` moved to, or null when it didn't. */
export function movedTo(pathname: string): string | null {
  return MOVED[pathname] ?? null;
}
