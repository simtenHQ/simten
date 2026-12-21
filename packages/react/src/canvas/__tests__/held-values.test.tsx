// @vitest-environment jsdom

/**
 * A drill-down level kept mounted under a deeper one holds its values: it
 * neither changes nor re-renders while out of sight, and catches up when shown.
 */

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useHeldValues, useValueStore } from '../values';

afterEach(cleanup);

const first = new Map([['a', 1]]);

function setup() {
  return renderHook(
    ({ ports, live }: { ports: Map<string, number>; live: boolean }) => {
      const source = useValueStore(ports);
      return useHeldValues(source, live);
    },
    { initialProps: { ports: first, live: true } },
  );
}

describe('useHeldValues', () => {
  it('passes values through while live', () => {
    const { result, rerender } = setup();
    let calls = 0;
    result.current.subscribe(() => calls++);
    act(() => rerender({ ports: new Map([['a', 2]]), live: true }));
    expect(result.current.get().ports?.get('a')).toBe(2);
    expect(calls).toBe(1);
  });

  it('holds its last values, without telling anyone, while hidden', () => {
    const { result, rerender } = setup();
    let calls = 0;
    result.current.subscribe(() => calls++);
    act(() => rerender({ ports: first, live: false }));
    act(() => rerender({ ports: new Map([['a', 5]]), live: false }));
    act(() => rerender({ ports: new Map([['a', 6]]), live: false }));
    expect(result.current.get().ports?.get('a')).toBe(1);
    expect(calls).toBe(0);
  });

  it('catches up once, when shown again', () => {
    const { result, rerender } = setup();
    let calls = 0;
    result.current.subscribe(() => calls++);
    act(() => rerender({ ports: first, live: false }));
    act(() => rerender({ ports: new Map([['a', 7]]), live: false }));
    act(() => rerender({ ports: new Map([['a', 7]]), live: true }));
    expect(result.current.get().ports?.get('a')).toBe(7);
    expect(calls).toBe(1);
  });
});
