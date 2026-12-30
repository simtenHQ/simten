/** `inProcessSandbox()`: a client and a host in one process, for tests. */

import { executeCircuitCode } from '@simten/core/internal';
import { afterEach, describe, expect, it } from 'vitest';
import { inProcessSandbox } from '../in-process.js';
import type { StreamChunk } from '../protocol.js';
import type { SandboxClient } from '../sandbox-client.js';
import { COUNTER, D_LATCH } from './helpers.js';

const open: SandboxClient[] = [];
afterEach(() => {
  for (const client of open.splice(0)) client.dispose();
});

describe('inProcessSandbox', () => {
  it('compiles, opens and drives a circuit like a real sandbox', async () => {
    const client = inProcessSandbox();
    open.push(client);
    const sim = await client.open({ compiled: await client.compile(D_LATCH), circuit: 'DLatch' });
    expect(client.status).toBe('ready');
    await sim.set({ d: 1, en: 1 });
    await sim.set({ d: 0, en: 0 });
    expect(sim.getState().ports.get('q.in')).toBe(1);
  });

  it('opens a library circuit the code only uses, by name', async () => {
    const client = inProcessSandbox();
    open.push(client);
    const compiled = await client.compile(`
const Sum3 = circuit('Sum3', {
  inputs: { a: bit, b: bit, c: bit },
  outputs: { sum: bit },
  nodes: { fa: FullAdder },
  connect: ({ inputs, outputs, nodes: { fa } }) => [
    inputs.a.to(fa.a),
    inputs.b.to(fa.b),
    inputs.c.to(fa.carry_in),
    fa.sum.to(outputs.sum),
  ],
})
`);
    const sim = await client.open(
      { compiled, circuit: 'FullAdder' },
      { initialInputs: { a: 1, b: 1, carry_in: 1 } },
    );
    expect(sim.getState().ports.get('sum')).toBe(1);
    expect(sim.getState().ports.get('carry_out')).toBe(1);
  });

  it('streams a port through the client into a channel the page made', async () => {
    const client = inProcessSandbox();
    open.push(client);
    const sim = await client.open({ compiled: await client.compile(COUNTER), circuit: 'Counter' });
    await sim.set({ en: 1 });
    const { port1, port2 } = new MessageChannel();
    (port2 as { unref?: () => void }).unref?.();
    await sim.stream('count', port1);
    const chunk = new Promise<number[]>((resolve) => {
      port2.onmessage = (event: MessageEvent<StreamChunk>) => resolve([...event.data.values]);
    });
    port2.postMessage({ want: 4 });
    expect(await chunk).toEqual([1, 2, 3, 4]);
    port2.close();
  });

  it('runs source through the given execute', async () => {
    const calls: string[] = [];
    const client = inProcessSandbox({
      execute: (source) => {
        calls.push(source);
        return executeCircuitCode(source);
      },
    });
    open.push(client);
    await client.compile(D_LATCH);
    expect(calls).toEqual([D_LATCH]);
  });
});
