/**
 * Local persistence.
 *
 * A narrow read/write pair over `localStorage`, deliberately small so the
 * storage layer can be swapped for D1 later without every caller learning
 * about it. Three things every caller would otherwise get wrong:
 *
 *   SSR      : this app server-renders, so `window` is not always there.
 *              Reads return the fallback rather than throwing.
 *   parsing  : stored JSON is user-editable and survives deploys, so a parse
 *              failure is expected input, not an exception. Bad data reads as
 *              absent.
 *   version  : every record carries one, so a future format change can be
 *              detected instead of silently misread as the current shape.
 *
 * Keys are namespaced `simten:game:*` because this origin is shared with the
 * theme preference, which is written by an inline script in `__root.tsx`.
 */

export const VERSION = 1;

interface Envelope<T> {
  version: number;
  data: T;
}

function isEnvelope<T>(value: unknown): value is Envelope<T> {
  return typeof value === 'object' && value !== null && 'version' in value && 'data' in value;
}

/** Read a stored value. Returns `fallback` when absent, unreadable, or stale. */
export function readStored<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;

    const parsed: unknown = JSON.parse(raw);
    if (!isEnvelope<T>(parsed)) return fallback;
    // A record from a future or older format is not this shape. Ignoring it is
    // safer than coercing it, and the next write replaces it.
    if (parsed.version !== VERSION) return fallback;

    return parsed.data;
  } catch {
    return fallback;
  }
}

/** Write a value. Silently does nothing when storage is unavailable. */
export function writeStored<T>(key: string, data: T): void {
  if (typeof window === 'undefined') return;
  try {
    const envelope: Envelope<T> = { version: VERSION, data };
    window.localStorage.setItem(key, JSON.stringify(envelope));
  } catch {
    // Private browsing and full quotas both throw here. Losing a preference is
    // not worth breaking the page over.
  }
}

/**
 * The welcome dialog's flag, from before the page tour replaced it. Read only,
 * so players who dismissed that dialog are not shown the card; see `isOnboarded`.
 */
export const LEGACY_INTRO_SEEN_KEY = 'simten:game:intro-seen';

/**
 * How the player answered the welcome. Until they do, the first level page
 * they open shows it. The newcomer redirect in `newcomer.ts` reads this key
 * too, and only asks whether it is set.
 */
export const ONBOARDED_KEY = 'simten:game:onboarded';

/** `start`: show level 1's guide. `closed`: they said no, so never. */
export type OnboardingAnswer = 'start' | 'closed';

export function readOnboarding(): OnboardingAnswer | undefined {
  const stored = readStored<unknown>(ONBOARDED_KEY, undefined);
  if (stored === 'start' || stored === 'closed') return stored;
  // `true`, and the dialog from before the tour, predate keeping the answer.
  // Those players were shown the guide, so they still are.
  if (stored === true || readStored(LEGACY_INTRO_SEEN_KEY, false)) return 'start';
  // Someone who has played before the welcome existed isn't new, so they
  // aren't greeted as if they were.
  if (Object.keys(readProgress()).length || Object.keys(readDrafts()).length) return 'start';
  return undefined;
}

export function writeOnboarding(answer: OnboardingAnswer): void {
  writeStored(ONBOARDED_KEY, answer);
}

export function isOnboarded(): boolean {
  return readOnboarding() !== undefined;
}

/**
 * Levels whose one-time explainer has been shown.
 *
 * Separate from `ONBOARDED_KEY`, which covers the whole game's front door. This is
 * per level and per concept: a band that introduces something the player has
 * never met (a clock, say) says so once and then stops.
 */
const LEVEL_INTROS_KEY = 'simten:game:level-intros-seen';

/** Every level's editor contents, whether or not it has ever passed. */
export const DRAFTS_KEY = 'simten:game:drafts';

/** Every level that has passed, and what it cost. */
export const PROGRESS_KEY = 'simten:game:progress';

/** What a solved level records. */
interface LevelProgress {
  gates: number;
}

export type Drafts = Record<string, string>;
type Progress = Record<string, LevelProgress>;

/**
 * Two records, not one, because they are different kinds of data.
 *
 * A draft is whatever is in the editor: mid-thought, broken, or finished. It
 * exists so a refresh does not cost you your work. Progress is a flag and a
 * score: it is what the map's green nodes, the lit wires, `ENFORCE_LOCKING`
 * and the completion card read, and none of them need a line of source.
 *
 * Progress deliberately holds no source yet. Nothing would read it; no level
 * imports another level's circuit today, since the full adder's half adder
 * lives in its own stub. When composition lands, `LevelProgress` gains the
 * source that last *passed*, and downstream levels read that rather than the
 * draft: otherwise going back and mangling a solved circuit breaks a later
 * level, with an error pointing at code you are not looking at.
 *
 * Both are stored as one record per key rather than a key per level. The whole
 * map is read on every page anyway, and a single envelope means one version
 * number to migrate rather than one per level.
 */
export function readDrafts(): Drafts {
  return readStored<Drafts>(DRAFTS_KEY, {});
}

/** Store one level's editor contents, leaving every other level alone. */
export function writeDraft(levelId: string, source: string): void {
  writeStored<Drafts>(DRAFTS_KEY, { ...readDrafts(), [levelId]: source });
}

/** Forget one level's draft, so it opens from its stub again. */
export function clearDraft(levelId: string): void {
  const drafts = readDrafts();
  delete drafts[levelId];
  writeStored<Drafts>(DRAFTS_KEY, drafts);
}

/** Where the player dragged nodes on each level's canvas. */
export const LAYOUTS_KEY = 'simten:game:layouts';

/** A level's placements: node positions by label, as `CircuitCanvas` takes them. */
export type Layout = Record<string, { x: number; y: number }>;

/** Every level's placements, one record like the drafts. */
export function readLayouts(): Record<string, Layout> {
  return readStored<Record<string, Layout>>(LAYOUTS_KEY, {});
}

/** One level's placements, or none. */
export function readLayout(levelId: string): Layout {
  return readLayouts()[levelId] ?? {};
}

/**
 * Where a level's canvas starts: the player's placements once they have any,
 * even none at all after Tidy, and until then the level's own `start`.
 */
export function startingLayout(levelId: string, start: Layout | undefined): Layout {
  return readLayouts()[levelId] ?? start ?? {};
}

/** Store one level's placements, leaving every other level alone. */
export function writeLayout(levelId: string, layout: Layout): void {
  writeStored(LAYOUTS_KEY, { ...readLayouts(), [levelId]: layout });
}

/**
 * The key for placements inside a circuit opened on a level: kept beside the
 * level's own, by circuit, so copies of one circuit share them.
 */
const insideKey = (levelId: string, circuit: string) => `${levelId}/${circuit}`;

/** A level's placements inside each circuit opened on it, by circuit name. */
export function readInsideLayouts(levelId: string): Record<string, Layout> {
  const prefix = insideKey(levelId, '');
  const inside: Record<string, Layout> = {};
  for (const [key, layout] of Object.entries(readLayouts())) {
    if (key.startsWith(prefix)) inside[key.slice(prefix.length)] = layout;
  }
  return inside;
}

/** Store the placements inside one circuit opened on a level. */
export function writeInsideLayout(levelId: string, circuit: string, layout: Layout): void {
  writeLayout(insideKey(levelId, circuit), layout);
}

/** Forget one level's placements, inside its circuits too, so its nodes are laid out afresh. */
export function clearLayout(levelId: string): void {
  const layouts = readLayouts();
  const prefix = insideKey(levelId, '');
  for (const key of Object.keys(layouts)) {
    if (key === levelId || key.startsWith(prefix)) delete layouts[key];
  }
  writeStored(LAYOUTS_KEY, layouts);
}

/** Level ids whose explainer has already been shown. */
export function readSeenIntros(): string[] {
  const seen = readStored<string[]>(LEVEL_INTROS_KEY, []);
  return Array.isArray(seen) ? seen : [];
}

/** Record that a level's explainer has been shown. Idempotent. */
export function markIntroSeen(levelId: string): void {
  const seen = readSeenIntros();
  if (seen.includes(levelId)) return;
  writeStored(LEVEL_INTROS_KEY, [...seen, levelId]);
}

export function readProgress(): Progress {
  return readStored<Progress>(PROGRESS_KEY, {});
}

/**
 * Record a pass. The latest one wins rather than the cheapest; the score
 * describes the circuit you have, and a player who refactors to something
 * slower should see that rather than a number they can no longer reproduce.
 */
export function writeProgress(levelId: string, entry: LevelProgress): void {
  writeStored<Progress>(PROGRESS_KEY, { ...readProgress(), [levelId]: entry });
}
