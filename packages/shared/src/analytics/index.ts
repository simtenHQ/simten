/**
 * Product analytics: where people get to, and where they stop. Sent to
 * PostHog's EU Cloud through the app's own `/e` proxy (`./proxy`).
 *
 * Cookieless: nothing is stored in the browser, so there is no consent
 * banner, and PostHog counts visitors with a hash it rotates daily. Only the
 * events and properties declared in `Events` are sent, plus pageviews and
 * crashes, with every URL redacted (`./redact`): never circuit source, node
 * or wire names, or share links.
 *
 * Production builds send (`startAnalytics`'s `production`); development
 * builds send nothing. A browser asking not to be tracked (Do Not Track,
 * Global Privacy Control) sends nothing, and neither does one driven by
 * automation (`navigator.webdriver`).
 *
 * Every event on a page opened with `?ref=` carries it as `came_from`, and
 * the parameter is taken out of the address bar (`./ref`).
 *
 * `?analytics=` switches, for whoever runs Simten:
 * - `log`: print each event to the console instead of sending it.
 * - `internal`: mark this browser as ours, remembered, so every event carries
 *   `internal: true` and PostHog's internal-users filter leaves it out.
 *   `external` forgets it.
 */

import type { CaptureResult, PostHog } from 'posthog-js';
import { PROXY_PATH } from './proxy';
import { redactProperties } from './redact';
import { takeRef } from './ref';

/** The Simten project on PostHog EU Cloud. A write-only key, public by design. */
const PROJECT_TOKEN = 'phc_rZ9QcABQGMFK8a5LW4oHY2VJMLvt8kCXzxGMgJBDmSuj';

export type App = 'game' | 'web';

/** Every event Simten sends, and what each may carry. Nothing else leaves the browser. */
export interface Events {
  /** A level page opened, fresh or with code saved from before, and how many levels are solved. */
  level_opened: { level: string; saved: boolean; solved: number };
  /**
   * The player's first change to a level's code this visit made each way: on
   * the canvas, typed, or pasted. Never the code itself.
   */
  level_edited: { level: string; seconds: number; via: 'canvas' | 'typed' | 'pasted' };
  /**
   * Leaving a level without passing it, this visit: for another page, or
   * closing the tab. How long they stayed, and how far they got.
   */
  level_left: { level: string; seconds: number; edited: boolean; attempts: number };
  /** A phone or narrow window shown the game's desktop-only notice. */
  desktop_only_shown: { level: string };
  /** The desktop-only notice's link sent on: the share sheet, or copied. */
  link_sent: { level: string; method: 'share' | 'copy' };
  level_submitted: {
    level: string;
    result: 'pass' | 'fail' | 'error';
    /** Why it failed: the grader's kind, never the circuit. */
    failure?: string;
    /** For a wrong output: the row or step it was on, counting from 1. */
    step?: number;
    /** For a wrong output: what the level's outputs read at that step. */
    got?: Record<string, number>;
    /** Which submission this is, this visit. */
    attempt: number;
    seconds: number;
    /**
     * Switches flipped on the level's canvas this visit, before this submit.
     * Not counted inside an opened node.
     */
    flips: number;
  };
  level_passed: { level: string; attempts: number; seconds: number; gates: number };
  /** A level's stuck hint shown, asked for or after failed submits (apps/game/src/game/stuck.ts). */
  stuck_hint_shown: { level: string };
  /** "Show a hint" pressed in the level's Help panel, before any hint showed. */
  hint_requested: { level: string };
  level_reset: { level: string };
  /**
   * A node added from the "+ Add node" menu, and how long after opening the
   * level. `circuit` is from the menu: a standard-library circuit or one the
   * level hands over, never one the player named.
   */
  node_added: {
    level: string;
    /** A gate or a circuit the level hands over, by name, or `custom` for one the player wrote. */
    circuit: string;
    seconds: number;
    /** Picked from the Add node menu, or dragged out of it onto the canvas. */
    via: 'menu' | 'dragged';
    /** Inside a circuit opened on the canvas, rather than the one the level shows. */
    inside: boolean;
  };
  /** A wire drawn on the canvas into the level's code, and how long after opening the level. */
  wire_added: { level: string; seconds: number; inside: boolean };
  /** A wire deleted on the canvas. */
  wire_removed: { level: string; seconds: number; inside: boolean };
  /** A node deleted on the canvas. */
  node_deleted: { level: string; seconds: number; inside: boolean };
  /**
   * Play pressed in the clock controls under a level's canvas, at what speed,
   * and the cycle it was on (apps/game/src/game/clock-tracking.ts).
   */
  clock_played: { level: string; speed: number; cycle: number };
  /** Pause pressed: the speed it ended at, and how many seconds it ran. */
  clock_paused: { level: string; speed: number; cycle: number; seconds: number };
  /** A run of Step presses, sent once they stop: how many, and the cycle it reached. */
  clock_stepped: { level: string; count: number; cycle: number };
  /** A run of moves back or forward through the history, sent once they stop. */
  clock_rewound: { level: string; count: number; cycle: number };
  /** The clock's Reset pressed, and the cycle it was on. */
  clock_reset: { level: string; cycle: number };
  /** The onboarding card shown over a newcomer's first level page, once per browser. */
  onboarding_shown: { level: string };
  /** What the newcomer picked on the card; `closed` is the ×, Escape or a click outside it. */
  onboarding_chosen: {
    level: string;
    choice: 'start' | 'level-1' | 'this-level' | 'closed';
  };
  /** Level 1's guide showed a step, counted from 1 (wire b, wire result, test, Submit). */
  guide_step: { level: string; step: number };
  /** The player closed level 1's guide with its × before passing, on this step. */
  guide_closed: { level: string; step: number };
  /**
   * A level's circuit looked at from its badge on the map, without playing it:
   * the player's own circuit, or the answer for a level never opened.
   */
  level_previewed: { level: string };
  /**
   * A node's insides opened in a canvas's drill-down. `circuit` is the
   * circuit's name only when the standard library has it; a circuit the
   * player or page defined is `custom`, since its name is theirs.
   */
  node_opened: {
    circuit: string;
    depth: number;
    reference: boolean;
    where: 'level' | 'map' | 'editor' | 'page';
    level?: string;
  };
  /** An example opened in the editor. */
  example_loaded: { example: string };
  circuit_shared: Record<string, never>;
  verilog_exported: Record<string, never>;
  verilog_imported: { files: number };
  /** A call to action, by what it opens and where it sits. */
  cta_clicked: { target: string; location: string };
}

type Mode = 'send' | 'log' | 'off';

/** Where `?analytics=internal` remembers this browser as ours. */
export const INTERNAL_KEY = 'simten:analytics:internal';

let started = false;
let mode: Mode = 'off';
let client: Promise<PostHog | null> = Promise.resolve(null);
/**
 * Events tracked before `startAnalytics`. A page's effects run before the
 * root's that starts analytics, so a level's `level_opened` comes first.
 */
const early: (() => void)[] = [];

/** Applies `?analytics=internal|external`, and says whether this browser is ours. */
function internalBrowser(choice: string | null): boolean {
  try {
    if (choice === 'internal') localStorage.setItem(INTERNAL_KEY, '1');
    if (choice === 'external') localStorage.removeItem(INTERNAL_KEY);
    return localStorage.getItem(INTERNAL_KEY) === '1';
  } catch {
    // Storage blocked: treated as a visitor's browser.
    return false;
  }
}

/** This machine: a production build previewed locally sends nothing either. */
function isLocal(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  );
}

function chooseMode(choice: string | null, production: boolean): Mode {
  if (choice === 'log') return 'log';
  if (!production || isLocal(window.location.hostname)) return 'off';
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  // A browser driven by automation (WebDriver, Playwright, Puppeteer) is a
  // bot or a test, not a visitor.
  if (nav.webdriver === true) return 'off';
  return nav.doNotTrack === '1' || nav.globalPrivacyControl ? 'off' : 'send';
}

/** Redacts every URL an event carries, including PostHog's own. */
function redact(event: CaptureResult): CaptureResult {
  const origin = window.location.origin;
  return {
    ...event,
    properties: redactProperties(event.properties, origin),
    ...(event.$set_once && { $set_once: redactProperties(event.$set_once, origin) }),
  };
}

async function load(app: App, internal: boolean, cameFrom: string | null): Promise<PostHog | null> {
  const [{ default: posthog }, country] = await Promise.all([
    import('posthog-js'),
    fetch(`${PROXY_PATH}/country`)
      .then((r) => r.json() as Promise<{ country: string | null }>)
      .then((r) => r.country)
      .catch(() => null),
  ]);
  posthog.init(PROJECT_TOKEN, {
    api_host: `${window.location.origin}${PROXY_PATH}`,
    ui_host: 'https://eu.posthog.com',
    defaults: '2026-08-30',
    cookieless_mode: 'always',
    person_profiles: 'never',
    autocapture: false,
    capture_pageview: 'history_change',
    capture_exceptions: true,
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_web_experiments: true,
    advanced_disable_feature_flags: true,
    mask_personal_data_properties: true,
    before_send: redact,
  });
  // `internal` only when it's true: a visitor's events don't carry it at all.
  posthog.register({
    app,
    country,
    display: displayMode(),
    ...(cameFrom && { came_from: cameFrom }),
    ...(internal && { internal: true }),
  });
  return posthog;
}

/**
 * `app` when opened from a home screen icon, without the browser's bars;
 * `browser` otherwise. iOS reports it on `navigator`, everything else through
 * the display-mode media query.
 */
function displayMode(): 'app' | 'browser' {
  const ios = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return ios || window.matchMedia('(display-mode: standalone)').matches ? 'app' : 'browser';
}

/** Reads `?ref=` and takes it out of the address bar, keeping the router's state. */
function cameFromRef(): string | null {
  if (!new URLSearchParams(window.location.search).has('ref')) return null;
  const taken = takeRef(window.location.href);
  if (!taken) return null;
  window.history.replaceState(window.history.state, '', taken.url);
  return taken.cameFrom;
}

/**
 * Starts analytics for `app`, once, in the browser. PostHog's library loads
 * after this, off the page's critical path; events tracked before it arrives
 * are sent once it does.
 */
export function startAnalytics(app: App, { production }: { production: boolean }): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  const choice = new URLSearchParams(window.location.search).get('analytics');
  const internal = internalBrowser(choice);
  const cameFrom = cameFromRef();
  mode = chooseMode(choice, production);
  if (mode === 'send') client = load(app, internal, cameFrom).catch(() => null);
  for (const send of early.splice(0)) send();
}

/**
 * Records `event`: sent in `send` mode, printed in `log` mode, dropped when
 * off. Before analytics starts it waits for it. `leaving`: the page is about to unload (a link to another
 * site), so the event goes by beacon, which outlives it.
 */
export function track<E extends keyof Events>(
  event: E,
  properties: Events[E],
  { leaving = false } = {},
): void {
  const send = () => {
    if (mode === 'log') console.info('[analytics]', event, properties);
    else
      void client.then((posthog) =>
        posthog?.capture(event, properties, leaving ? { transport: 'sendBeacon' } : undefined),
      );
  };
  if (started) send();
  else early.push(send);
}

/** What a canvas reports about a node it opened (`CircuitCanvas`'s `onNodeOpen`). */
interface OpenedNode {
  circuit: string;
  depth: number;
  library: boolean;
  reference: boolean;
}

/** An `onNodeOpen` handler recording `node_opened` for a canvas at `where`. */
export const nodeOpened =
  (where: Events['node_opened']['where'], level?: string) => (node: OpenedNode) =>
    track('node_opened', {
      circuit: node.library ? node.circuit : 'custom',
      depth: node.depth,
      reference: node.reference,
      where,
      ...(level !== undefined && { level }),
    });

/** A click handler recording a call to action, for a link that may leave the page. */
export const ctaClick = (target: string, location: string) => () =>
  track('cta_clicked', { target, location }, { leaving: true });
