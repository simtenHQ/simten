/**
 * The welcome and level 1's canvas-first start, driven through a fake
 * `window` as in `storage.test.ts`.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import {
  answerFor,
  LEVEL_ONE_STEPS,
  levelOneHint,
  levelOneStep,
  onboardingView,
  welcomeFor,
} from '../onboarding';
import {
  DRAFTS_KEY,
  LEGACY_INTRO_SEEN_KEY,
  ONBOARDED_KEY,
  PROGRESS_KEY,
  readOnboarding,
  writeOnboarding,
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

describe('readOnboarding', () => {
  it('is unanswered in a fresh browser, so the welcome shows', () => {
    installStorage();
    expect(readOnboarding()).toBeUndefined();
  });

  it('keeps the answer', () => {
    const store = installStorage();
    writeOnboarding('closed');
    expect(store.has(ONBOARDED_KEY)).toBe(true);
    expect(readOnboarding()).toBe('closed');
  });

  it('reads the old `true` flag as Start building', () => {
    installStorage();
    writeStored(ONBOARDED_KEY, true);
    expect(readOnboarding()).toBe('start');
  });

  it('counts someone with progress or a draft as answered, so a returning player skips it', () => {
    installStorage();
    writeStored(PROGRESS_KEY, { nand: { gates: 1 } });
    expect(readOnboarding()).toBe('start');
    installStorage();
    writeStored(DRAFTS_KEY, { not: '// mine' });
    expect(readOnboarding()).toBe('start');
  });

  it('reads the dialog from before the tour as Start building', () => {
    installStorage();
    writeStored(LEGACY_INTRO_SEEN_KEY, true);
    expect(readOnboarding()).toBe('start');
  });
});

describe('answerFor', () => {
  it('declines the guide only on ×', () => {
    expect(answerFor('closed')).toBe('closed');
    expect(answerFor('start')).toBe('start');
    expect(answerFor('level-1')).toBe('start');
    expect(answerFor('this-level')).toBe('start');
  });
});

describe('onboardingView', () => {
  it('shows the welcome until it is answered, and no guide under it', () => {
    expect(onboardingView(undefined, 0)).toBe('welcome');
  });

  it('shows the guide step after Start building', () => {
    expect(onboardingView('start', 1)).toBe(1);
  });

  it('shows nothing once level 1 is done, or off level 1', () => {
    expect(onboardingView('start', null)).toBeNull();
  });

  it('shows no guide after ×, on the welcome or the guide', () => {
    expect(onboardingView('closed', 0)).toBeNull();
    expect(onboardingView('closed', 3)).toBeNull();
  });
});

describe('welcomeFor', () => {
  it('level 1 pitches the game and gets building', () => {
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
