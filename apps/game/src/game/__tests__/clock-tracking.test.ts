/**
 * Clock controls as analytics events: one event per press for Play, Pause
 * and Reset, and one per burst for Step and moving through history, so a
 * player hammering Step sends one event, not dozens.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ClockEvent, createClockTracker, QUIET_MS } from '../clock-tracking';

type Sent = { event: ClockEvent; properties: Record<string, unknown>; leaving: boolean };

function setup() {
  const sent: Sent[] = [];
  let cycle = 0;
  let ms = 0;
  const tracker = createClockTracker({
    level: 'counter',
    cycle: () => cycle,
    send: (event, properties, leaving) => sent.push({ event, properties, leaving }),
    now: () => ms,
  });
  return {
    tracker,
    sent,
    setCycle: (n: number) => {
      cycle = n;
    },
    elapse: (n: number) => {
      ms += n;
      vi.advanceTimersByTime(n);
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('clock tracking', () => {
  it('holds a Step until the presses stop, then sends it once', () => {
    const { tracker, sent, setCycle, elapse } = setup();
    tracker.stepped();
    setCycle(1);
    elapse(QUIET_MS - 1);
    expect(sent).toEqual([]);
    elapse(1);
    expect(sent).toEqual([
      {
        event: 'clock_stepped',
        properties: { level: 'counter', count: 1, cycle: 1 },
        leaving: false,
      },
    ]);
  });

  it('sends 50 quick Steps as one event with a count of 50', () => {
    const { tracker, sent, setCycle, elapse } = setup();
    for (let i = 1; i <= 50; i++) {
      tracker.stepped();
      setCycle(i);
      elapse(100);
    }
    expect(sent).toEqual([]);
    elapse(QUIET_MS);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.properties).toEqual({ level: 'counter', count: 50, cycle: 50 });
  });

  it('keeps a burst open while the gaps stay under the quiet time, however long it lasts', () => {
    const { tracker, sent, elapse } = setup();
    for (let i = 0; i < 20; i++) {
      tracker.stepped();
      elapse(QUIET_MS - 1);
    }
    expect(sent).toEqual([]);
    elapse(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.properties.count).toBe(20);
  });

  it('starts a new burst after a pause as long as the quiet time', () => {
    const { tracker, sent, elapse } = setup();
    tracker.stepped();
    tracker.stepped();
    elapse(QUIET_MS);
    tracker.stepped();
    elapse(QUIET_MS);
    expect(sent.map((s) => s.properties.count)).toEqual([2, 1]);
  });

  it('never sends a burst twice: its timer is cancelled once it has gone', () => {
    const { tracker, sent, elapse } = setup();
    tracker.stepped();
    tracker.flush();
    elapse(QUIET_MS * 5);
    expect(sent).toHaveLength(1);
  });

  it('counts scrubbing through history as one rewind', () => {
    const { tracker, sent, setCycle, elapse } = setup();
    for (let i = 10; i > 0; i--) {
      tracker.rewound();
      setCycle(i);
      elapse(16);
    }
    elapse(QUIET_MS);
    expect(sent).toEqual([
      {
        event: 'clock_rewound',
        properties: { level: 'counter', count: 10, cycle: 1 },
        leaving: false,
      },
    ]);
  });

  it('sends a waiting Step burst before a rewind starts, in order', () => {
    const { tracker, sent, elapse } = setup();
    tracker.stepped();
    tracker.stepped();
    tracker.rewound();
    expect(sent.map((s) => s.event)).toEqual(['clock_stepped']);
    elapse(QUIET_MS);
    expect(sent.map((s) => [s.event, s.properties.count])).toEqual([
      ['clock_stepped', 2],
      ['clock_rewound', 1],
    ]);
  });

  it('sends a waiting burst before Play, Pause or Reset', () => {
    const { tracker, sent } = setup();
    tracker.stepped();
    tracker.played(15, false);
    tracker.rewound();
    tracker.paused();
    tracker.stepped();
    tracker.reset();
    expect(sent.map((s) => s.event)).toEqual([
      'clock_stepped',
      'clock_played',
      'clock_rewound',
      'clock_paused',
      'clock_stepped',
      'clock_reset',
    ]);
  });

  it('treats Play while running as the speed slider: no new event, and Pause reports the last speed', () => {
    const { tracker, sent, setCycle, elapse } = setup();
    setCycle(3);
    tracker.played(15, false);
    for (const speed of [20, 40, 80, 120]) {
      elapse(500);
      tracker.played(speed, true);
    }
    setCycle(90);
    elapse(1000);
    tracker.paused();
    expect(sent).toEqual([
      {
        event: 'clock_played',
        properties: { level: 'counter', speed: 15, cycle: 3 },
        leaving: false,
      },
      {
        event: 'clock_paused',
        properties: { level: 'counter', speed: 120, cycle: 90, seconds: 3 },
        leaving: false,
      },
    ]);
  });

  it('records a new Play after a Pause', () => {
    const { tracker, sent } = setup();
    tracker.played(15, false);
    tracker.paused();
    tracker.played(15, false);
    expect(sent.map((s) => s.event)).toEqual(['clock_played', 'clock_paused', 'clock_played']);
  });

  it('sends a waiting burst by beacon when the tab closes', () => {
    const { tracker, sent } = setup();
    tracker.stepped();
    tracker.flush(true);
    expect(sent).toEqual([
      {
        event: 'clock_stepped',
        properties: { level: 'counter', count: 1, cycle: 0 },
        leaving: true,
      },
    ]);
  });

  it('sends nothing on leaving with no burst waiting', () => {
    const { tracker, sent } = setup();
    tracker.flush(true);
    expect(sent).toEqual([]);
  });
});
