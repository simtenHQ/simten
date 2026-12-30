import { EXAMPLES, exampleSource } from '@simten/core/examples';
import { executeCircuitCode } from '@simten/core/internal';
import { exportVerilog } from '@simten/core/verilog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STREAM_MAX_WANT, type StreamChunk } from '../protocol.js';
import { type HostClock, SAMPLE_STATE_MS } from '../session-host.js';
import { ADDER, COUNTER, D_LATCH, expectType, startHost } from './helpers.js';

async function openCounter(history = 10) {
  const host = startHost();
  expectType(await host.call({ type: 'compile', compile: 'c1', source: COUNTER }), 'compiled');
  const opened = expectType(
    await host.call({
      type: 'open',
      session: 's1',
      compile: 'c1',
      circuit: 'Counter',
      history,
    }),
    'opened',
  );
  return { ...host, opened };
}

describe('compile and open', () => {
  it('compiles source and opens a circuit by name', async () => {
    const { call } = startHost();
    const compiled = expectType(
      await call({ type: 'compile', compile: 'c1', source: ADDER + COUNTER }),
      'compiled',
    );
    expect(compiled.circuits.map((c) => c.name)).toEqual(['Add', 'Counter']);
    const opened = expectType(
      await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Add', history: 0 }),
      'opened',
    );
    expect(opened.isSequential).toBe(false);
    expect(opened.circuit.name).toBe('Add');
    expect(opened.state.cycle).toBe(0);
  });

  it('reports a compile error as failed', async () => {
    const { call } = startHost();
    const res = expectType(
      await call({ type: 'compile', compile: 'c1', source: 'const x = ;' }),
      'failed',
    );
    expect(res.code).toBe('failed');
  });

  it('names the circuits there are when opening one that is not there', async () => {
    const { call } = startHost();
    await call({ type: 'compile', compile: 'c1', source: ADDER });
    const res = expectType(
      await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Nope', history: 0 }),
      'failed',
    );
    expect(res.error).toBe("No circuit named 'Nope' in this compile. Its circuits: Add");
  });

  it('keeps sessions after their compile is released', async () => {
    const { call } = await openCounter();
    expectType(await call({ type: 'release', compile: 'c1' }), 'released');
    expectType(await call({ type: 'set', session: 's1', values: { en: 1 } }), 'updated');
    const ticked = expectType(await call({ type: 'tick', session: 's1', count: 3 }), 'updated');
    expect(ticked.state.ports.get('count')).toBe(3);
    const reopen = expectType(
      await call({ type: 'open', session: 's2', compile: 'c1', circuit: 'Counter', history: 0 }),
      'failed',
    );
    expect(reopen.error).toBe("No compile 'c1' in this sandbox.");
  });
});

describe('set and tick', () => {
  it('drives inputs by name and ticks', async () => {
    const { call } = await openCounter();
    await call({ type: 'set', session: 's1', values: { en: 1 } });
    const res = expectType(await call({ type: 'tick', session: 's1', count: 5 }), 'updated');
    expect(res.state.cycle).toBe(5);
    expect(res.state.ports.get('count')).toBe(5);
  });

  it('settles a combinational circuit after set', async () => {
    const { call } = startHost();
    await call({ type: 'compile', compile: 'c1', source: ADDER });
    await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Add', history: 0 });
    const res = expectType(
      await call({ type: 'set', session: 's1', values: { a: 2, b: 3 } }),
      'updated',
    );
    expect(res.state.ports.get('sum')).toBe(5);
  });

  it('rejects a node that is not an input', async () => {
    const { call } = await openCounter();
    const res = expectType(
      await call({ type: 'set', session: 's1', values: { reg: 1 } }),
      'failed',
    );
    expect(res.error).toMatch(/'reg' is a Register, not an input/);
  });

  it('answers requests for a closed session with failed', async () => {
    const { call } = await openCounter();
    expectType(await call({ type: 'close', session: 's1' }), 'closed');
    const res = expectType(await call({ type: 'tick', session: 's1', count: 1 }), 'failed');
    expect(res.error).toBe("No session 's1' in this sandbox.");
  });

  it('fails a request it does not know, such as the removed set-input', async () => {
    const { call } = await openCounter();
    const old = { type: 'set-input', session: 's1', values: { en: 1 } };
    const res = expectType(await call(old as unknown as Parameters<typeof call>[0]), 'failed');
    expect(res.error).toBe("Unknown request 'set-input'.");
  });
});

describe('history', () => {
  it('records one step per tick request and steps back and forward', async () => {
    const { call } = await openCounter(10);
    await call({ type: 'set', session: 's1', values: { en: 1 } });
    await call({ type: 'tick', session: 's1', count: 1 });
    await call({ type: 'tick', session: 's1', count: 4 });
    const back = expectType(await call({ type: 'step-back', session: 's1' }), 'updated');
    expect(back.moved).toBe(true);
    expect(back.state.cycle).toBe(1);
    expect(back.state.history).toEqual({ length: 3, index: 1 });
    const forward = expectType(await call({ type: 'step-forward', session: 's1' }), 'updated');
    expect(forward.state.cycle).toBe(5);
    const seek = expectType(await call({ type: 'seek', session: 's1', index: 0 }), 'updated');
    expect(seek.moved).toBe(true);
    expect(seek.state.ports.get('count')).toBe(0);
  });

  it('stepBack moves nothing with history 0', async () => {
    const { call } = await openCounter(0);
    await call({ type: 'set', session: 's1', values: { en: 1 } });
    await call({ type: 'tick', session: 's1', count: 3 });
    const back = expectType(await call({ type: 'step-back', session: 's1' }), 'updated');
    expect(back.moved).toBe(false);
    expect(back.state.cycle).toBe(3);
    expect(back.state.history).toEqual({ length: 0, index: -1 });
  });

  it('reset goes back to cycle 0 and starts history again', async () => {
    const { call } = await openCounter(10);
    await call({ type: 'set', session: 's1', values: { en: 1 } });
    await call({ type: 'tick', session: 's1', count: 3 });
    const res = expectType(await call({ type: 'reset', session: 's1' }), 'updated');
    expect(res.state.cycle).toBe(0);
    expect(res.state.history).toEqual({ length: 1, index: 0 });
  });
});

describe('a large tick', () => {
  // Each evaluation of `Slow` costs 1ms on this clock, so the host's cost
  // estimate sees a slow circuit and slices.
  const SLOW = `
const Slow = circuit('Slow', {
  inputs: { a: bus(8) },
  outputs: { y: bus(8) },
  eval: ({ a }) => { globalThis.slowClock.now += 1; return { y: (a + 1) & 0xff }; },
})
const SlowCounter = circuit('SlowCounter', {
  outputs: { count: bus(8) },
  nodes: { reg: Register(), inc: Slow, on: Constant({ value: 1 }) },
  connect: ({ outputs, nodes: { reg, inc, on } }) => [
    on.out.to(reg.we),
    reg.q.to(inc.a, outputs.count),
    inc.y.to(reg.data),
  ],
})
`;
  const slowClock = { now: 0 };
  /** The fake time at each yield between slices. */
  let yieldTimes: number[] = [];
  const clock: HostClock = {
    now: () => slowClock.now,
    setTimeout: (callback, ms) => {
      if (ms === 0) yieldTimes.push(slowClock.now);
      return setTimeout(callback, ms);
    },
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };

  afterEach(() => {
    delete (globalThis as { slowClock?: unknown }).slowClock;
  });

  it('runs in slices, sends heartbeats, and is one history step', async () => {
    (globalThis as { slowClock?: unknown }).slowClock = slowClock;
    const { call, messages } = startHost({ clock });
    await call({ type: 'compile', compile: 'c1', source: SLOW });
    // `Slow` counts its calls on a clock outside itself, which only the interpreter runs.
    await call({
      type: 'open',
      session: 's1',
      compile: 'c1',
      circuit: 'SlowCounter',
      history: 10,
      engine: 'interpreter',
    });
    yieldTimes = [];
    const start = slowClock.now;
    const res = expectType(await call({ type: 'tick', session: 's1', count: 3000 }), 'updated');
    expect(res.state.cycle).toBe(3000);
    expect(res.state.ports.get('count')).toBe(3000 & 0xff);
    // One history entry for the whole request, after the initial one.
    expect(res.state.history).toEqual({ length: 2, index: 1 });
    // Slices of about 80% of a 33ms frame.
    // Slices sized to fit about 80% of a 33ms frame, from the first one on.
    const slices = [start, ...yieldTimes].slice(1).map((t, i) => t - [start, ...yieldTimes][i]);
    expect(slices.length).toBeGreaterThan(20);
    expect(Math.max(...slices)).toBeLessThan(40);
    // A heartbeat at most once a second of (fake) time, and at least one.
    const beats = messages.filter((m) => m.type === 'progressed').length;
    const seconds = (slowClock.now - start) / 1000;
    expect(beats).toBeGreaterThan(0);
    expect(beats).toBeLessThanOrEqual(Math.ceil(seconds));
  });
});

describe('auto-run', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('pushes about one frame per 1/30s and runs `speed` cycles per second', async () => {
    vi.useFakeTimers();
    const clock: HostClock = {
      now: () => Date.now(),
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    };
    const { call, messages } = startHost({ clock });
    await call({ type: 'compile', compile: 'c1', source: COUNTER });
    await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Counter', history: 100 });
    await call({ type: 'set', session: 's1', values: { en: 1 } });
    const running = call({ type: 'run', session: 's1', speed: 300, frameRate: 30 });
    await vi.advanceTimersByTimeAsync(0);
    expect(expectType(await running, 'updated').state.isRunning).toBe(true);

    const before = messages.length;
    await vi.advanceTimersByTimeAsync(1000);
    const frames = messages.slice(before).filter((m) => m.type === 'updated' && m.id === undefined);
    expect(frames.length).toBeGreaterThanOrEqual(29);
    expect(frames.length).toBeLessThanOrEqual(31);
    const last = frames[frames.length - 1];
    if (last.type !== 'updated') throw new Error('not a frame');
    expect(last.state.cycle).toBeGreaterThanOrEqual(290);
    expect(last.state.cycle).toBeLessThanOrEqual(310);
    // One history entry per frame.
    expect(last.state.history.length).toBe(frames.length + 1);

    const paused = call({ type: 'pause', session: 's1' });
    await vi.advanceTimersByTimeAsync(0);
    expect(expectType(await paused, 'updated').state.isRunning).toBe(false);
    const afterPause = messages.length;
    await vi.advanceTimersByTimeAsync(500);
    expect(messages.length).toBe(afterPause);
  });

  it('runs speeds slower than the frame rate', async () => {
    vi.useFakeTimers();
    const clock: HostClock = {
      now: () => Date.now(),
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    };
    const { call } = startHost({ clock });
    await call({ type: 'compile', compile: 'c1', source: COUNTER });
    await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Counter', history: 0 });
    await call({ type: 'set', session: 's1', values: { en: 1 } });
    // Under half a cycle a frame: the debt has to build up over several frames.
    const running = call({ type: 'run', session: 's1', speed: 10, frameRate: 30 });
    await vi.advanceTimersByTimeAsync(2000);
    await running;
    const paused = call({ type: 'pause', session: 's1' });
    await vi.advanceTimersByTimeAsync(0);
    const cycle = expectType(await paused, 'updated').state.cycle;
    expect(cycle).toBeGreaterThanOrEqual(19);
    expect(cycle).toBeLessThanOrEqual(21);
  });

  it('changes speed when run is called while running', async () => {
    vi.useFakeTimers();
    const clock: HostClock = {
      now: () => Date.now(),
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    };
    const { call } = startHost({ clock });
    await call({ type: 'compile', compile: 'c1', source: COUNTER });
    await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Counter', history: 0 });
    await call({ type: 'set', session: 's1', values: { en: 1 } });
    const first = call({ type: 'run', session: 's1', speed: 30, frameRate: 30 });
    await vi.advanceTimersByTimeAsync(1000);
    await first;
    const faster = call({ type: 'run', session: 's1', speed: 90, frameRate: 30 });
    await vi.advanceTimersByTimeAsync(0);
    const cycleAtChange = expectType(await faster, 'updated').state.cycle;
    await vi.advanceTimersByTimeAsync(1000);
    const paused = call({ type: 'pause', session: 's1' });
    await vi.advanceTimersByTimeAsync(0);
    const ran = expectType(await paused, 'updated').state.cycle - cycleAtChange;
    expect(ran).toBeGreaterThanOrEqual(87);
    expect(ran).toBeLessThanOrEqual(93);
  });
});

describe('peripherals', () => {
  it('reports peripheral-bus state with every update', async () => {
    const { call } = startHost();
    await call({
      type: 'compile',
      compile: 'c1',
      source: `
const Terminal = circuit('Terminal', {
  inputs: { ch: bus(8), we: bit },
  outputs: {},
  nodes: { con: Console },
  connect: ({ inputs, nodes: { con } }) => [inputs.ch.to(con.data), inputs.we.to(con.we)],
})`,
    });
    const opened = expectType(
      await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Terminal', history: 0 }),
      'opened',
    );
    expect(opened.state.peripherals?.get('con')).toBe('');
    await call({ type: 'set', session: 's1', values: { ch: 72, we: 1 } });
    await call({ type: 'tick', session: 's1', count: 1 });
    await call({ type: 'set', session: 's1', values: { ch: 105 } });
    const res = expectType(await call({ type: 'tick', session: 's1', count: 1 }), 'updated');
    expect(res.state.peripherals?.get('con')).toBe('Hi');
  });

  it('leaves peripherals out when the circuit has none', async () => {
    const { opened } = await openCounter();
    expect(opened.state.peripherals).toBeUndefined();
  });
});

/** The latch open with d = 1 and en = 1, so q = 1. */
async function openLatch() {
  const host = startHost();
  await host.call({ type: 'compile', compile: 'c1', source: D_LATCH });
  await host.call({ type: 'open', session: 's1', compile: 'c1', circuit: 'DLatch', history: 0 });
  const res = expectType(
    await host.call({ type: 'set', session: 's1', values: { d: 1, en: 1 } }),
    'updated',
  );
  expect(res.state.ports.get('q.in')).toBe(1);
  return host;
}

describe('source saved before decision 0010', () => {
  it('compiles and runs with the builder imported from @simten/core/circuit', async () => {
    const { call } = startHost();
    const compiled = await call({
      type: 'compile',
      compile: 'c1',
      source: `import { circuit, bit } from '@simten/core/circuit';
import { Not } from '@simten/core/std';
export const Inv = circuit('Inv', {
  inputs: { a: bit }, outputs: { y: bit }, nodes: { n: Not },
  connect: ({ inputs, outputs, nodes: { n } }) => [inputs.a.to(n.in), n.out.to(outputs.y)],
});`,
    });
    expectType(compiled, 'compiled');
    await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Inv', history: 0 });
    const res = expectType(await call({ type: 'set', session: 's1', values: { a: 1 } }), 'updated');
    expect(res.state.ports.get('y')).toBe(0);
  });
});

describe('set', () => {
  it('writes Switch paths before the circuit settles (#521)', async () => {
    const { call } = await openLatch();
    const res = expectType(
      await call({ type: 'set', session: 's1', values: { d: 0, en: 0 } }),
      'updated',
    );
    expect(res.state.ports.get('q.in')).toBe(1);
  });

  it('settles after each request, so separate writes are seen in order', async () => {
    // The bug in #521: d falls while en is still 1, the latch follows it, and
    // en then holds the 0.
    const { call } = await openLatch();
    await call({ type: 'set', session: 's1', values: { d: 0 } });
    const res = expectType(
      await call({ type: 'set', session: 's1', values: { en: 0 } }),
      'updated',
    );
    expect(res.state.ports.get('q.in')).toBe(0);
  });

  it('writes nothing when one key is not an input', async () => {
    const { call } = await openLatch();
    const res = expectType(
      await call({ type: 'set', session: 's1', values: { d: 0, n1: 1 } }),
      'failed',
    );
    expect(res.error).toMatch(/^set\('n1'\): 'n1' is a Nand, not an input/);
    const after = expectType(
      await call({ type: 'set', session: 's1', values: { en: 0 } }),
      'updated',
    );
    expect(after.state.ports.get('q.in')).toBe(1);
  });

  it('writes a port and a Switch in one request', async () => {
    const { call } = startHost();
    await call({
      type: 'compile',
      compile: 'c1',
      source: `
const Gate = circuit('Gate', {
  inputs: { a: bit },
  outputs: { y: bit },
  nodes: { sw: Switch, g: And },
  connect: ({ inputs, outputs, nodes: { sw, g } }) => [inputs.a.to(g.a), sw.out.to(g.b), g.out.to(outputs.y)],
})`,
    });
    await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Gate', history: 0 });
    const res = expectType(
      await call({ type: 'set', session: 's1', values: { a: 1, sw: 1 } }),
      'updated',
    );
    expect(res.state.ports.get('y')).toBe(1);
  });

  it('starts at initialInputs, and reset leaves the inputs where they are', async () => {
    const { call } = startHost();
    await call({ type: 'compile', compile: 'c1', source: D_LATCH });
    const opened = expectType(
      await call({
        type: 'open',
        session: 's1',
        compile: 'c1',
        circuit: 'DLatch',
        history: 5,
        initialInputs: { d: 1, en: 1 },
      }),
      'opened',
    );
    expect(opened.state.ports.get('d.out')).toBe(1);
    // Flip a switch, then reset: a reset line doesn't move the switches.
    await call({ type: 'set', session: 's1', values: { d: 0 } });
    const res = expectType(await call({ type: 'reset', session: 's1' }), 'updated');
    expect(res.state.ports.get('d.out')).toBe(0);
    expect(res.state.cycle).toBe(0);
  });
});

describe('restart', () => {
  /** Two NANDs, each reading the other: it holds, and there's no register for reset to clear. */
  const SR_LATCH = `
const Latch = circuit('Latch', {
  nodes: { s: Switch, r: Switch, n1: Nand, n2: Nand, q: Led },
  connect: ({ nodes: { s, r, n1, n2, q } }) => [
    s.out.to(n1.a),
    r.out.to(n2.b),
    n1.out.to(n2.a, q.in),
    n2.out.to(n1.b),
  ],
})`;

  it('brings a latch back to power-on, where reset settles it on the inputs it was left with', async () => {
    const { call } = startHost();
    await call({ type: 'compile', compile: 'c1', source: SR_LATCH });
    const opened = expectType(
      await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Latch', history: 5 }),
      'opened',
    );
    expect(opened.state.ports.get('q.in')).toBe(1);
    await call({ type: 'set', session: 's1', values: { s: 1, r: 0 } });
    const reset = expectType(await call({ type: 'reset', session: 's1' }), 'updated');
    expect(reset.state.ports.get('q.in')).toBe(0);
    const restarted = expectType(await call({ type: 'restart', session: 's1' }), 'updated');
    expect(restarted.session).toBe('s1');
    expect(restarted.state.ports).toEqual(opened.state.ports);
  });

  it('goes back to initialInputs, cycle 0 and fresh history', async () => {
    const { call } = startHost();
    await call({ type: 'compile', compile: 'c1', source: D_LATCH });
    const opened = expectType(
      await call({
        type: 'open',
        session: 's1',
        compile: 'c1',
        circuit: 'DLatch',
        history: 5,
        initialInputs: { d: 1, en: 1 },
      }),
      'opened',
    );
    await call({ type: 'set', session: 's1', values: { d: 0 } });
    await call({ type: 'tick', session: 's1', count: 3 });
    const res = expectType(await call({ type: 'restart', session: 's1' }), 'updated');
    expect(res.state.ports.get('d.out')).toBe(1);
    expect(res.state.ports).toEqual(opened.state.ports);
    expect(res.state.cycle).toBe(0);
    expect(res.state.history).toEqual(opened.state.history);
  });

  it('stops an auto-run', async () => {
    vi.useFakeTimers();
    try {
      const clock: HostClock = {
        now: () => Date.now(),
        setTimeout: (callback, ms) => setTimeout(callback, ms),
        clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      };
      const { call, messages } = startHost({ clock });
      await call({ type: 'compile', compile: 'c1', source: COUNTER });
      await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Counter', history: 10 });
      await call({ type: 'set', session: 's1', values: { en: 1 } });
      const running = call({ type: 'run', session: 's1', speed: 300, frameRate: 30 });
      await vi.advanceTimersByTimeAsync(200);
      await running;
      const restarting = call({ type: 'restart', session: 's1' });
      await vi.advanceTimersByTimeAsync(0);
      const res = expectType(await restarting, 'updated');
      expect(res.state.isRunning).toBe(false);
      expect(res.state.cycle).toBe(0);
      const after = messages.length;
      await vi.advanceTimersByTimeAsync(500);
      expect(messages.length).toBe(after);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('toggle', () => {
  it('flips a port and a Switch from the value the session holds', async () => {
    const { call } = await openLatch();
    const off = expectType(await call({ type: 'toggle', session: 's1', name: 'd' }), 'updated');
    expect(off.state.ports.get('d.out')).toBe(0);
    const { call: callCounter } = await openCounter();
    const on = expectType(
      await callCounter({ type: 'toggle', session: 's1', name: 'en' }),
      'updated',
    );
    expect(on.state.ports.get('en')).toBe(1);
  });

  it('flips twice when two are sent without waiting, so a double click ends where it started', async () => {
    const { call } = await openLatch();
    const first = call({ type: 'toggle', session: 's1', name: 'd' });
    const second = call({ type: 'toggle', session: 's1', name: 'd' });
    expect(expectType(await first, 'updated').state.ports.get('d.out')).toBe(0);
    expect(expectType(await second, 'updated').state.ports.get('d.out')).toBe(1);
  });

  it("rejects a node that is not an input, with core's message, and writes nothing", async () => {
    const { call } = await openLatch();
    const res = expectType(await call({ type: 'toggle', session: 's1', name: 'n1' }), 'failed');
    expect(res.error).toBe(
      "get('n1'): 'n1' is a Nand, not a port, Switch or Input. Only ports and Switch and Input nodes can be read.",
    );
    const missing = expectType(
      await call({ type: 'toggle', session: 's1', name: 'nope' }),
      'failed',
    );
    expect(missing.error).toMatch(
      /^get\('nope'\): DLatch has no port, Switch or Input named 'nope'/,
    );
    const after = expectType(await call({ type: 'set', session: 's1', values: {} }), 'updated');
    expect(after.state.ports.get('d.out')).toBe(1);
  });

  it('refuses a bus, an input port or an Input node, and writes nothing', async () => {
    const { call } = startHost();
    await call({
      type: 'compile',
      compile: 'c1',
      source: `${ADDER}
const Keyed = circuit('Keyed', {
  outputs: { y: bus(8) },
  nodes: { kbd: Input(), add: Add },
  connect: ({ outputs, nodes: { kbd, add } }) => [kbd.out.to(add.a), add.sum.to(outputs.y)],
})`,
    });
    await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Add', history: 0 });
    await call({ type: 'set', session: 's1', values: { a: 5 } });
    const port = expectType(await call({ type: 'toggle', session: 's1', name: 'a' }), 'failed');
    expect(port.error).toBe(
      "toggle('a'): 'a' is 8 bits wide. toggle flips one bit; use set for a bus.",
    );
    const after = expectType(await call({ type: 'set', session: 's1', values: {} }), 'updated');
    expect(after.state.ports.get('a')).toBe(5);

    await call({ type: 'open', session: 's2', compile: 'c1', circuit: 'Keyed', history: 0 });
    const node = expectType(await call({ type: 'toggle', session: 's2', name: 'kbd' }), 'failed');
    expect(node.error).toMatch(/^toggle\('kbd'\): 'kbd' is 8 bits wide/);
  });

  it('flips from where reset and history leave the input', async () => {
    const { call } = await openCounter(10);
    await call({ type: 'toggle', session: 's1', name: 'en' });
    await call({ type: 'tick', session: 's1', count: 1 });
    await call({ type: 'toggle', session: 's1', name: 'en' });
    await call({ type: 'tick', session: 's1', count: 1 });
    // History puts the input back where it was at that step: on.
    await call({ type: 'step-back', session: 's1' });
    const fromPast = expectType(
      await call({ type: 'toggle', session: 's1', name: 'en' }),
      'updated',
    );
    expect(fromPast.state.ports.get('en')).toBe(0);
    // Reset leaves the input where it is, so the next toggle turns it back on.
    await call({ type: 'reset', session: 's1' });
    const afterReset = expectType(
      await call({ type: 'toggle', session: 's1', name: 'en' }),
      'updated',
    );
    expect(afterReset.state.ports.get('en')).toBe(1);
  });
});

describe('scan and sample', () => {
  it('scan drives an input through 0..count-1 and reads a port', async () => {
    const { call } = startHost();
    await call({ type: 'compile', compile: 'c1', source: ADDER });
    await call({
      type: 'open',
      session: 's1',
      compile: 'c1',
      circuit: 'Add',
      history: 0,
      initialInputs: { b: 10 },
    });
    const res = expectType(
      await call({ type: 'scan', session: 's1', path: 'a', port: 'sum', count: 4 }),
      'scanned',
    );
    expect(res.values).toEqual([10, 11, 12, 13]);
  });

  it('scan reads a node port by path, and drives a Switch path, as set does', async () => {
    const { call } = await openLatch();
    const res = expectType(
      await call({ type: 'scan', session: 's1', path: 'd', port: 'q.in', count: 2 }),
      'scanned',
    );
    expect(res.values).toEqual([0, 1]);
  });

  it('sample returns a port after every tick, as one history step', async () => {
    const { call } = await openCounter(10);
    await call({ type: 'set', session: 's1', values: { en: 1 } });
    const res = expectType(
      await call({ type: 'sample', session: 's1', port: 'count', count: 5 }),
      'sampled',
    );
    expect(res.samples).toEqual([1, 2, 3, 4, 5]);
    expect(res.state?.cycle).toBe(5);
    expect(res.state?.history).toEqual({ length: 2, index: 1 });
  });

  it('with sparseState, sends the state on the first reply and then every SAMPLE_STATE_MS', async () => {
    let time = 0;
    const clock: HostClock = {
      now: () => time,
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    };
    const { call } = startHost({ clock });
    await call({ type: 'compile', compile: 'c1', source: COUNTER });
    await call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Counter', history: 0 });
    const sample = async () =>
      expectType(
        await call({
          type: 'sample',
          session: 's1',
          port: 'count',
          count: 1,
          inputs: { en: 1 },
          sparseState: true,
        }),
        'sampled',
      );

    expect((await sample()).state?.cycle).toBe(1);
    time += SAMPLE_STATE_MS - 1;
    const quiet = await sample();
    expect(quiet.samples).toEqual([2]);
    expect(quiet.state).toBeUndefined();
    time += 1;
    expect((await sample()).state?.cycle).toBe(3);
  });

  it('without sparseState, sends the state on every reply', async () => {
    const { call } = await openCounter(0);
    for (let i = 0; i < 3; i++) {
      const res = expectType(
        await call({ type: 'sample', session: 's1', port: 'count', count: 1 }),
        'sampled',
      );
      expect(res.state).toBeDefined();
    }
  });

  it('sample does not take the internal key of an own port', async () => {
    const { call } = await openCounter();
    const res = expectType(
      await call({ type: 'sample', session: 's1', port: '__top__.count', count: 2 }),
      'failed',
    );
    expect(res.error).toMatch(/^sample: no port '__top__.count'/);
  });

  it('sample rejects a port that is not there', async () => {
    const { call } = await openCounter();
    const res = expectType(
      await call({ type: 'sample', session: 's1', port: 'nope', count: 5 }),
      'failed',
    );
    expect(res.error).toMatch(/^sample: no port 'nope'/);
  });
});

describe('stream', () => {
  /** A counting session streaming `count` into a channel this end reads. */
  async function streamCounter(options: Parameters<typeof startHost>[0] = {}) {
    const host = startHost(options);
    await host.call({ type: 'compile', compile: 'c1', source: COUNTER });
    await host.call({ type: 'open', session: 's1', compile: 'c1', circuit: 'Counter', history: 0 });
    await host.call({ type: 'set', session: 's1', values: { en: 1 } });
    const channel = new MessageChannel();
    const chunks: number[][] = [];
    const arrived: (() => void)[] = [];
    channel.port2.onmessage = (event: MessageEvent<StreamChunk>) => {
      chunks.push([...event.data.values]);
      arrived.shift()?.();
    };
    const started = await host.call({
      type: 'stream',
      session: 's1',
      port: 'count',
      sink: channel.port1,
    });
    /** Ask for `want` ticks and wait for the chunk. */
    const next = (want: number) =>
      new Promise<number[]>((resolve) => {
        arrived.push(() => resolve(chunks.at(-1) ?? []));
        channel.port2.postMessage({ want });
      });
    /** Ask for `want` ticks after setting `inputs`, and wait for whatever comes back. */
    const nextWith = (want: number, inputs: Record<string, number>) =>
      new Promise<StreamChunk>((resolve) => {
        const before = channel.port2.onmessage;
        channel.port2.onmessage = (event: MessageEvent<StreamChunk>) => {
          channel.port2.onmessage = before;
          resolve(event.data);
        };
        channel.port2.postMessage({ want, inputs });
      });
    /** Post something and give the host time to answer, for things that get no chunk. */
    const ignored = async (message: unknown) => {
      const before = chunks.length;
      channel.port2.postMessage(message);
      await new Promise((resolve) => setTimeout(resolve, 20));
      return chunks.length === before;
    };
    // In Node, don't keep the test process alive for it.
    (channel.port2 as { unref?: () => void }).unref?.();
    return { ...host, started, next, nextWith, ignored, chunks };
  }

  it("sends the port's value after each tick, one chunk per want, in order", async () => {
    const { started, next } = await streamCounter();
    expectType(started, 'updated');
    expect(await next(3)).toEqual([1, 2, 3]);
    expect(await next(2)).toEqual([4, 5]);
  });

  it('applies a set sent between wants between their chunks', async () => {
    const { call, next } = await streamCounter();
    expect(await next(2)).toEqual([1, 2]);
    await call({ type: 'set', session: 's1', values: { en: 0 } });
    expect(await next(2)).toEqual([2, 2]);
  });

  it('sets the inputs a want carries before its ticks', async () => {
    const { next, nextWith } = await streamCounter();
    expect(await next(2)).toEqual([1, 2]);
    expect([...(await nextWith(2, { en: 0 })).values]).toEqual([2, 2]);
    expect([...(await nextWith(1, { en: 1 })).values]).toEqual([3]);
  });

  it('sets and ticks nothing for a want whose inputs do not resolve, and says why', async () => {
    const { next, nextWith } = await streamCounter();
    const refused = await nextWith(2, { nope: 1 });
    expect(refused.values.length).toBe(0);
    expect(refused.error).toMatch(/nope/);
    expect(await next(1)).toEqual([1]);
  });

  it('ignores a want that is not a whole positive count, and caps a big one', async () => {
    const { next, ignored } = await streamCounter();
    const notCounts = [{ want: 'x' }, { want: 0 }, { want: 1.5 }, 'want', null];
    const notInputs = [null, [1], { en: '1' }, { en: Number.NaN }].map((inputs) => ({
      want: 1,
      inputs,
    }));
    for (const message of [...notCounts, ...notInputs]) {
      expect(await ignored(message)).toBe(true);
    }
    expect((await next(STREAM_MAX_WANT + 5)).length).toBe(STREAM_MAX_WANT);
  });

  it('pushes the state while it streams, at most every SAMPLE_STATE_MS', async () => {
    let time = 0;
    const clock: HostClock = {
      now: () => time,
      setTimeout: (callback, ms) => setTimeout(callback, ms),
      clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    };
    const { messages, next } = await streamCounter({ clock });
    const frames = () => messages.filter((m) => m.type === 'updated' && m.id === undefined);
    await next(1);
    expect(frames()).toHaveLength(1);
    time += SAMPLE_STATE_MS - 1;
    await next(1);
    expect(frames()).toHaveLength(1);
    time += 1;
    await next(1);
    expect(frames()).toHaveLength(2);
    const last = frames().at(-1);
    expect(last?.type === 'updated' && last.state.cycle).toBe(3);
  });

  it('ends with stream-stop, restart or close', async () => {
    for (const end of ['stream-stop', 'restart', 'close'] as const) {
      const { call, next, ignored } = await streamCounter();
      await next(1);
      await call({ type: end, session: 's1' });
      expect(await ignored({ want: 1 })).toBe(true);
    }
  });

  it('rejects a port that is not there', async () => {
    const { call } = await openCounter();
    const res = expectType(
      await call({ type: 'stream', session: 's1', port: 'nope', sink: new MessageChannel().port1 }),
      'failed',
    );
    expect(res.error).toMatch(/^stream: no port 'nope'/);
  });
});

describe('memory', () => {
  const ROM_READER = `
const RomReader = circuit('RomReader', {
  inputs: { addr: bus(16) },
  outputs: { out: bus(8) },
  nodes: { rom: ROM() },
  connect: ({ inputs, outputs, nodes: { rom } }) => [inputs.addr.to(rom.addr), rom.data_out.to(outputs.out)],
})
`;

  it('is loaded before cycle 0 and kept by reset', async () => {
    const { call } = startHost();
    await call({ type: 'compile', compile: 'c1', source: ROM_READER });
    const opened = expectType(
      await call({
        type: 'open',
        session: 's1',
        compile: 'c1',
        circuit: 'RomReader',
        history: 10,
        memory: { rom: { 0: 0x11, 1: 0x22 } },
      }),
      'opened',
    );
    expect(opened.state.cycle).toBe(0);
    expect(opened.state.ports.get('out')).toBe(0x11);
    // The first history entry has the memory in it.
    expect(opened.state.history).toEqual({ length: 1, index: 0 });

    await call({ type: 'set', session: 's1', values: { addr: 1 } });
    await call({ type: 'tick', session: 's1', count: 1 });
    const back = expectType(await call({ type: 'seek', session: 's1', index: 0 }), 'updated');
    expect(back.state.ports.get('out')).toBe(0x11);

    await call({ type: 'reset', session: 's1' });
    const res = expectType(
      await call({ type: 'set', session: 's1', values: { addr: 1 } }),
      'updated',
    );
    expect(res.state.cycle).toBe(0);
    expect(res.state.ports.get('out')).toBe(0x22);
  });

  it('rejects contents for a path that is not a node', async () => {
    const { call } = startHost();
    await call({ type: 'compile', compile: 'c1', source: ROM_READER });
    const res = expectType(
      await call({
        type: 'open',
        session: 's1',
        compile: 'c1',
        circuit: 'RomReader',
        history: 0,
        memory: { nope: { 0: 1 } },
      }),
      'failed',
    );
    expect(res.error).toBe('setNode: "nope" is not a node path.');
  });
});

describe('export', () => {
  it('exports with the compile’s own behavior', async () => {
    const { call } = startHost();
    await call({ type: 'compile', compile: 'c1', source: ADDER });
    const res = expectType(
      await call({ type: 'export', compile: 'c1', circuit: 'Add' }),
      'exported',
    );
    expect(res.result.unsupported ?? {}).toEqual({});
    expect(res.result.verilog).toMatch(/module Add/);
  });

  // #502: the editor exported on the page with std's behavior only, so a
  // user primitive (the 6502 example's AddressDecode) came out unsupported in
  // the browser but not headless. In the sandbox a compile exports with its
  // own library, the same as `exportVerilog(top)` headless: here, cleanly.
  it.each([
    ['6502-computer', 'Computer6502'],
    ['rv32i-computer', 'RV32I_Computer'],
  ])('exports the %s example as headless does, with nothing unsupported', async (id, top) => {
    const example = EXAMPLES.find((e) => e.id === id);
    if (!example) throw new Error(`no example ${id}`);
    const source = await exampleSource(example);
    const { call } = startHost();
    expectType(await call({ type: 'compile', compile: 'c1', source }), 'compiled');
    const res = expectType(await call({ type: 'export', compile: 'c1', circuit: top }), 'exported');

    const headless = executeCircuitCode(source);
    const circuit = headless.circuits.find((c) => c.name === top);
    if (!circuit) throw new Error(`no circuit ${top}`);
    const expected = exportVerilog(circuit);
    expect(res.result.unsupported ?? {}).toEqual({});
    expect(expected.unsupported ?? {}).toEqual({});
    expect(res.result.verilog).toBe(expected.verilog);
  });
});
