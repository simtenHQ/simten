// @vitest-environment jsdom

/**
 * The level page's clock bar records its presses, and leaving the level sends
 * what is still waiting, while the simulation's own actions stay unrecorded
 * for the victory run.
 */

import type { UseSimulationResult } from '@simten/react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUIET_MS } from '../clock-tracking';
import { useTrackedClock } from '../useTrackedClock';

const track = vi.hoisted(() => vi.fn());
vi.mock('@simten/shared/analytics', () => ({ track }));

function simulation(): UseSimulationResult {
  const done = () => Promise.resolve();
  const moved = () => Promise.resolve(true);
  return {
    state: { cycle: 4, isRunning: false, speed: 15 },
    actions: {
      tick: vi.fn(done),
      run: vi.fn(done),
      pause: vi.fn(done),
      reset: vi.fn(done),
      stepBack: vi.fn(moved),
      stepForward: vi.fn(moved),
      seek: vi.fn(moved),
    },
  } as unknown as UseSimulationResult;
}

beforeEach(() => {
  vi.useFakeTimers();
  track.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useTrackedClock', () => {
  it('records Step presses as one event, and still steps each time', () => {
    const sim = simulation();
    const { result } = renderHook(() => useTrackedClock(sim, 'counter'));
    act(() => {
      for (let i = 0; i < 5; i++) void result.current.actions.tick();
    });
    expect(sim.actions.tick).toHaveBeenCalledTimes(5);
    expect(track).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(QUIET_MS));
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith(
      'clock_stepped',
      { level: 'counter', count: 5, cycle: 4 },
      { leaving: false },
    );
  });

  it('leaves the simulation it was given unrecorded, for the victory run', () => {
    const sim = simulation();
    renderHook(() => useTrackedClock(sim, 'counter'));
    void sim.actions.tick();
    act(() => vi.advanceTimersByTime(QUIET_MS));
    expect(track).not.toHaveBeenCalled();
  });

  it('sends a waiting burst when the level page goes', () => {
    const sim = simulation();
    const { result, unmount } = renderHook(() => useTrackedClock(sim, 'counter'));
    act(() => void result.current.actions.stepBack());
    unmount();
    expect(track).toHaveBeenCalledWith(
      'clock_rewound',
      { level: 'counter', count: 1, cycle: 4 },
      { leaving: false },
    );
  });

  it('sends a waiting burst by beacon when the tab closes', () => {
    const sim = simulation();
    const { result } = renderHook(() => useTrackedClock(sim, 'counter'));
    act(() => void result.current.actions.tick());
    window.dispatchEvent(new Event('pagehide'));
    expect(track).toHaveBeenCalledWith(
      'clock_stepped',
      { level: 'counter', count: 1, cycle: 4 },
      { leaving: true },
    );
  });
});
