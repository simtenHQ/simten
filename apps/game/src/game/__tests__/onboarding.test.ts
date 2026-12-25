/**
 * The welcome and level 1's canvas-first start, driven through a fake
 * `window` as in `storage.test.ts`.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import {
  LEVEL_ONE_STEPS,
  levelOneHint,
  levelOneStep,
  shouldShowOnboarding,
  welcomeFor,
} from '../onboarding';
import { LEGACY_INTRO_SEEN_KEY, markOnboarded, ONBOARDED_KEY, writeStored } from '../storage';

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
  it('shows the welcome to a fresh browser', () => {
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

describe('welcomeFor', () => {
  it('level 1 pitches the game and gets building, with the tour on the side', () => {
    const welcome = welcomeFor(first);
    expect(welcome.title).toBe('Build a computer in your browser.');
    expect(welcome.line).toBe("Let's start by wiring up a NAND gate.");
    expect(welcome.options.map((o) => o.choice)).toEqual(['start']);
    expect(welcome.options.find((o) => o.style === 'primary')?.label).toBe('Start building');
  });

  it('level 1 never mentions how many levels there are', () => {
    const welcome = welcomeFor(first);
    const text = [welcome.title, welcome.line, ...welcome.options.map((o) => o.label)].join(' ');
    expect(text).not.toContain(String(LEVELS.length));
  });

  it('a later level says where you are, counted from the level list', () => {
    const welcome = welcomeFor(third);
    expect(welcome.title).toBe(`You're on level 3: ${third.title}.`);
    expect(welcome.options.map((o) => o.choice)).toEqual(['level-1', 'this-level']);
    expect(welcome.options.find((o) => o.choice === 'level-1')?.label).toBe('Start from level 1');
    expect(welcome.options.find((o) => o.choice === 'this-level')?.label).toBe('Try this level');
  });

  it('no welcome copy uses an em-dash or an exclamation mark', () => {
    for (const level of LEVELS) {
      const welcome = welcomeFor(level);
      const text = [welcome.title, welcome.line, ...welcome.options.map((o) => o.label)].join(' ');
      expect(text).not.toMatch(/[—!]/);
    }
  });
});

describe('levelOneHint', () => {
  const stub = first.stub;
  // Wires added the way the canvas adds them: a new line after the last one.
  const wiredB = stub.replace('a.out.to(n1.a),', 'a.out.to(n1.a),\n    b.out.to(n1.b),');
  const wiredAll = wiredB.replace('b.out.to(n1.b),', 'b.out.to(n1.b),\n    n1.out.to(result.in),');

  it('starts by asking for the wire into the gate', () => {
    expect(levelOneHint(stub, { flipped: false, solved: false })).toMatch(/b's out port/);
  });

  it("doesn't count a wire that is only commented out", () => {
    const commented = stub.replace('a.out.to(n1.a),', 'a.out.to(n1.a),\n    // b.out.to(n1.b),');
    expect(levelOneHint(commented, { flipped: false, solved: false })).toMatch(/b's out port/);
  });

  it('then the light, then the switches, then Submit', () => {
    expect(levelOneHint(wiredB, { flipped: false, solved: false })).toMatch(/result's in port/);
    expect(levelOneHint(wiredAll, { flipped: false, solved: false })).toMatch(/Flip both switches/);
    expect(levelOneHint(wiredAll, { flipped: true, solved: false })).toMatch(/Submit/);
  });

  it('goes away once the level has passed', () => {
    expect(levelOneHint(wiredAll, { flipped: true, solved: true })).toBeNull();
  });

  it('steps back when a wire is taken away again', () => {
    expect(levelOneStep(wiredAll, { flipped: false, solved: false })).toBe(2);
    expect(levelOneStep(wiredB, { flipped: false, solved: false })).toBe(1);
  });

  it('points at the canvas while wiring and testing, then at Submit', () => {
    expect(LEVEL_ONE_STEPS.map((s) => s.target)).toEqual(['canvas', 'canvas', 'canvas', 'submit']);
  });
});
