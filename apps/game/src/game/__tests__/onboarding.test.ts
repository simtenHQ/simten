/**
 * The onboarding card and level 1's canvas-first start, driven through a fake
 * `window` as in `storage.test.ts`.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import {
  codeStartsCollapsed,
  levelOneHint,
  onboardingCard,
  shouldShowOnboarding,
} from '../onboarding';
import {
  CODE_OPENED_KEY,
  LEGACY_INTRO_SEEN_KEY,
  markCodeOpened,
  markOnboarded,
  ONBOARDED_KEY,
  PROGRESS_KEY,
  writeStored,
} from '../storage';

function installStorage() {
  const store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
  return store;
}

afterEach(() => {
  (globalThis as { window?: unknown }).window = undefined;
});

const first = LEVELS[0];
const third = LEVELS[2];

describe('shouldShowOnboarding', () => {
  it('shows the card to a fresh browser', () => {
    installStorage();
    expect(shouldShowOnboarding()).toBe(true);
  });

  it('shows it once: any answer marks it seen', () => {
    const store = installStorage();
    markOnboarded();
    expect(store.has(ONBOARDED_KEY)).toBe(true);
    expect(shouldShowOnboarding()).toBe(false);
  });

  it('skips players who already saw the tour', () => {
    installStorage();
    writeStored(ONBOARDED_KEY, true);
    expect(shouldShowOnboarding()).toBe(false);
  });

  it('skips players who dismissed the welcome dialog from before the tour', () => {
    installStorage();
    writeStored(LEGACY_INTRO_SEEN_KEY, true);
    expect(shouldShowOnboarding()).toBe(false);
  });
});

describe('onboardingCard', () => {
  it('level 1 pitches the game and gets building, with the tour on the side', () => {
    const card = onboardingCard(first);
    expect(card.title).toBe('Build a computer in your browser.');
    expect(card.line).toBe('Level 1: wire up your first gate.');
    expect(card.options.map((o) => o.choice)).toEqual(['start', 'how-it-works']);
    expect(card.options.find((o) => o.style === 'primary')?.label).toBe('Start building');
  });

  it('level 1 never mentions how many levels there are', () => {
    const card = onboardingCard(first);
    const text = [card.title, card.line, ...card.options.map((o) => o.label)].join(' ');
    expect(text).not.toContain(String(LEVELS.length));
  });

  it('a later level says where you are, counted from the level list', () => {
    const card = onboardingCard(third);
    expect(card.title).toBe(`You're on level 3: ${third.title}.`);
    expect(card.options.map((o) => o.choice)).toEqual(['level-1', 'this-level', 'how-it-works']);
    expect(card.options.find((o) => o.choice === 'level-1')?.label).toBe('Start from level 1');
    expect(card.options.find((o) => o.choice === 'this-level')?.label).toBe('Try this level');
  });

  it('no card copy uses an em-dash or an exclamation mark', () => {
    for (const level of LEVELS) {
      const card = onboardingCard(level);
      const text = [card.title, card.line, ...card.options.map((o) => o.label)].join(' ');
      expect(text).not.toMatch(/[—!]/);
    }
  });
});

describe('codeStartsCollapsed', () => {
  it('folds the code on level 1 for a newcomer', () => {
    installStorage();
    expect(codeStartsCollapsed(first.id)).toBe(true);
  });

  it('never folds it on later levels', () => {
    installStorage();
    expect(codeStartsCollapsed(third.id)).toBe(false);
  });

  it('stays open once the player has opened it', () => {
    const store = installStorage();
    markCodeOpened();
    expect(store.has(CODE_OPENED_KEY)).toBe(true);
    expect(codeStartsCollapsed(first.id)).toBe(false);
  });

  it('stays open for a player who solved level 1 before', () => {
    installStorage();
    writeStored(PROGRESS_KEY, { [first.id]: { gates: 1 } });
    expect(codeStartsCollapsed(first.id)).toBe(false);
  });
});

describe('levelOneHint', () => {
  const stub = first.stub;
  const wiredB = stub.replace('// b.out.to(n1.b),', 'b.out.to(n1.b),');
  const wiredAll = wiredB.replace('// n1.out.to(result.in),', 'n1.out.to(result.in),');

  it('starts by asking for the wire into the gate', () => {
    expect(levelOneHint(stub, { flipped: false, solved: false })).toMatch(/b's output/);
  });

  it('counts a wire drawn on the canvas as well as one uncommented', () => {
    const drawn = stub.replace('a.out.to(n1.a),', 'a.out.to(n1.a),\n    b.out.to(n1.b),');
    expect(levelOneHint(drawn, { flipped: false, solved: false })).toMatch(/to the light/);
  });

  it('then the light, then the switches, then Submit', () => {
    expect(levelOneHint(wiredB, { flipped: false, solved: false })).toMatch(/to the light/);
    expect(levelOneHint(wiredAll, { flipped: false, solved: false })).toMatch(/flip the switches/);
    expect(levelOneHint(wiredAll, { flipped: true, solved: false })).toMatch(/Submit/);
  });

  it('goes away once the level has passed', () => {
    expect(levelOneHint(wiredAll, { flipped: true, solved: true })).toBeNull();
  });
});
