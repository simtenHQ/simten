/**
 * What the player does with the clock controls under a level's canvas, as
 * analytics events.
 *
 * Play, Pause and Reset are one event each. Step, and moving through history
 * (back, forward, the scrubber), come in bursts: someone hunting for a cycle
 * presses Step ten times in a few seconds. A burst is one event, sent once the
 * presses stop for `quietMs`, with how many presses it was and the cycle it
 * ended on. So a player who clicks Step 50 times sends one event, not 50.
 *
 * Any other clock action, or leaving the level, sends a waiting burst first,
 * so events keep their order and none is lost. The speed slider, moved while
 * running, calls Play again: that is a speed change, not a new run, so it only
 * updates the speed the next Pause reports.
 *
 * The timing lives here, away from React, so it can be tested with fake timers.
 */

import type { Events } from '@simten/shared/analytics';

export type ClockEvent =
  | 'clock_played'
  | 'clock_paused'
  | 'clock_stepped'
  | 'clock_rewound'
  | 'clock_reset';

type Send = <E extends ClockEvent>(event: E, properties: Events[E], leaving: boolean) => void;

export interface ClockTrackerOptions {
  level: string;
  /** The cycle the simulation is on now. Read when an event is sent. */
  cycle: () => number;
  send: Send;
  /** How long the presses of a burst must stop for before it is sent. */
  quietMs?: number;
  /** A clock for how long a run lasted, in milliseconds. */
  now?: () => number;
}

export interface ClockTracker {
  /** Play pressed. While already running, this is the speed slider. */
  played(speed: number, running: boolean): void;
  paused(): void;
  stepped(): void;
  /** Step back, step forward or a move of the history scrubber. */
  rewound(): void;
  reset(): void;
  /** Send a waiting burst now: leaving the level, or closing the tab. */
  flush(leaving?: boolean): void;
}

/** Long enough to cover a run of quick presses, short enough to keep order with other events. */
export const QUIET_MS = 2000;

type Burst = 'clock_stepped' | 'clock_rewound';

export function createClockTracker({
  level,
  cycle,
  send,
  quietMs = QUIET_MS,
  now = () => performance.now(),
}: ClockTrackerOptions): ClockTracker {
  let burst: { kind: Burst; count: number; timer: ReturnType<typeof setTimeout> } | null = null;
  let run: { since: number; speed: number } | null = null;

  const flush = (leaving = false) => {
    if (!burst) return;
    clearTimeout(burst.timer);
    const { kind, count } = burst;
    burst = null;
    send(kind, { level, count, cycle: cycle() }, leaving);
  };

  const press = (kind: Burst) => {
    if (burst && burst.kind !== kind) flush();
    if (burst) clearTimeout(burst.timer);
    const count = (burst?.count ?? 0) + 1;
    burst = { kind, count, timer: setTimeout(() => flush(), quietMs) };
  };

  return {
    played(speed, running) {
      if (running && run) {
        run.speed = speed;
        return;
      }
      flush();
      run = { since: now(), speed };
      send('clock_played', { level, speed, cycle: cycle() }, false);
    },
    paused() {
      flush();
      const ran = run;
      run = null;
      send(
        'clock_paused',
        {
          level,
          speed: ran?.speed ?? 0,
          cycle: cycle(),
          seconds: ran ? Math.round((now() - ran.since) / 1000) : 0,
        },
        false,
      );
    },
    stepped: () => press('clock_stepped'),
    rewound: () => press('clock_rewound'),
    reset() {
      flush();
      send('clock_reset', { level, cycle: cycle() }, false);
    },
    flush,
  };
}
