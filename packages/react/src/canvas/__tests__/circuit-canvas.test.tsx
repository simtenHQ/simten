// @vitest-environment jsdom

/**
 * `CircuitCanvas` on a circuit with ports: it's drawn from the inside, and
 * what is inside it (a Screen's pixels, a memory to load a program onto) works
 * there as it does on a circuit without ports. And a circuit that fails to
 * open after a good compile leaves the last drawing up.
 */

import { bit, bus, circuit } from '@simten/core';
import { And, DualPortRAM, Mux, RV32I_InstrMem, Screen } from '@simten/core/std';
import type { SandboxClient } from '@simten/sandbox';
import { inProcessSandbox } from '@simten/sandbox/host';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { NodeProps } from '@xyflow/react';
import { type ReactNode, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SandboxProvider } from '../../sandbox/SandboxProvider';
import { type UseSimulationResult, useSimulation } from '../../sandbox/useSimulation';
import { CircuitCanvas } from '../CircuitCanvas';
import { PARTS } from '../node-types';

/** Two ANDs in a row, drawn between switches `a`, `b` and lamp `y`. */
const Chain = circuit('Chain', {
  inputs: { a: bit, b: bit },
  outputs: { y: bit },
  nodes: { g1: And, g2: And },
  connect: ({ inputs, outputs, nodes: { g1, g2 } }) => [
    inputs.a.to(g1.a),
    inputs.b.to(g1.b, g2.b),
    g1.out.to(g2.a),
    g2.out.to(outputs.y),
  ],
});

/** A one-bit multiplexer, a primitive with a gate-level build to open. */
const Choose = circuit('Choose', {
  inputs: { a: bit, b: bit, s: bit },
  outputs: { y: bit },
  nodes: { m: Mux() },
  connect: ({ inputs, outputs, nodes: { m } }) => [
    inputs.a.to(m.in0),
    inputs.b.to(m.in1),
    inputs.s.to(m.sel),
    m.out.to(outputs.y),
  ],
});

/** A RAM drawn on a Screen, behind ports. */
const Display = circuit('Display', {
  inputs: { we: bit },
  outputs: { first: bus(8) },
  nodes: { ram: DualPortRAM({ addressWidth: 16 }), screen: Screen() },
  connect: ({ inputs, outputs, nodes: { ram, screen } }) => [
    inputs.we.to(ram.weA),
    screen.addrB.to(ram.addrB),
    ram.outB.to(screen.dataIn),
    ram.outA.to(outputs.first),
  ],
});

/** An instruction memory behind a port. */
const Fetch = circuit('Fetch', {
  inputs: { pc: bus(32) },
  outputs: { instruction: bus(32) },
  nodes: { imem: RV32I_InstrMem },
  connect: ({ inputs, outputs, nodes: { imem } }) => [
    inputs.pc.to(imem.addr),
    imem.instruction.to(outputs.instruction),
  ],
});

/** `Chain` as a node, to open. */
const Wrap = circuit('Wrap', {
  inputs: { a: bit, b: bit },
  outputs: { y: bit },
  nodes: { chain: Chain },
  connect: ({ inputs, outputs, nodes: { chain } }) => [
    inputs.a.to(chain.a),
    inputs.b.to(chain.b),
    chain.y.to(outputs.y),
  ],
});

const clients: SandboxClient[] = [];
afterEach(() => {
  cleanup();
  for (const c of clients.splice(0)) c.dispose();
});

beforeAll(() => {
  // React Flow measures nodes; jsdom has no layout, so give it the APIs it calls.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.DOMMatrixReadOnly ??= class {
    m22 = 1;
  } as unknown as typeof DOMMatrixReadOnly;
  // jsdom's File can't read itself back; the memory node reads a dropped file this way.
  Blob.prototype.arrayBuffer ??= function (this: Blob) {
    return new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(this);
    });
  };
});

function inSandbox(children: ReactNode) {
  const client = inProcessSandbox();
  clients.push(client);
  return render(<SandboxProvider client={client}>{children}</SandboxProvider>);
}

/** The drawn node that shows `text`, once React Flow has drawn it. */
function nodeShowing(text: string): Promise<Element> {
  return waitFor(() => {
    const node = [...document.querySelectorAll('.react-flow__node')].find((n) =>
      n.textContent?.includes(text),
    );
    if (!node) throw new Error(`no node showing ${text} yet`);
    return node;
  });
}

/** The drawn node with this id, once React Flow has drawn it. */
function nodeWithId(id: string): Promise<HTMLElement> {
  return waitFor(() => {
    const node = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`);
    if (!node) throw new Error(`no node ${id} yet`);
    return node;
  });
}

const litPixels = () => document.querySelectorAll('rect[fill="#00ff00"]').length;

describe('CircuitCanvas on a circuit with ports', () => {
  it('draws it from the inside, between a switch per input and a lamp per output', async () => {
    function Demo() {
      return <CircuitCanvas simulation={useSimulation(Chain)} height={300} />;
    }
    inSandbox(<Demo />);
    for (const id of ['g1', 'g2', '__boundary_in_a', '__boundary_in_b', '__boundary_out_y']) {
      await nodeWithId(id);
    }
    expect(screen.queryByLabelText('Open Chain')).toBeNull();
  });

  it("shows a Screen's pixels", async () => {
    function Demo() {
      const simulation = useSimulation(Display, { memory: { ram: { 0: 1, 9: 1, 63: 1 } } });
      return <CircuitCanvas simulation={simulation} height={300} />;
    }
    inSandbox(<Demo />);
    await screen.findByText('8×8 pixels');
    await waitFor(() => expect(litPixels()).toBe(3));
  });

  it('loads a program onto a memory inside it', async () => {
    const onLoadMemory = vi.fn();
    function Demo() {
      return (
        <CircuitCanvas simulation={useSimulation(Fetch)} onLoadMemory={onLoadMemory} height={300} />
      );
    }
    inSandbox(<Demo />);
    await screen.findByText('IMEM');
    const input = document.querySelector('input[type="file"]');
    if (!input) throw new Error('no file input');
    const program = new File([new Uint8Array([0x13, 0, 0, 0])], 'nop.bin');
    await act(async () => {
      fireEvent.change(input, { target: { files: [program] } });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(onLoadMemory).toHaveBeenCalledWith('imem', new Map([[0, 0x13]]));
  });
});

const GOOD = `
const Pass = circuit('Pass', {
  inputs: { a: bit },
  outputs: { y: bit },
  nodes: { g: And },
  connect: ({ inputs, outputs, nodes: { g } }) => [inputs.a.to(g.a, g.b), g.out.to(outputs.y)],
})
`;

/** Source that runs, then can't open: its eval throws, which can't compile to WebAssembly. */
const THROWS = `
const Boom = circuit('Boom', {
  inputs: { a: bit },
  outputs: { y: bit },
  eval: () => { throw new Error('boom on settle') },
})
`;

describe('CircuitCanvas when a circuit fails to open', () => {
  it('keeps the last drawing up and reports the failure as a compile error', async () => {
    const seen: { sim?: UseSimulationResult } = {};
    function Demo({ source }: { source: string }) {
      const simulation = useSimulation({ source });
      seen.sim = simulation;
      return <CircuitCanvas simulation={simulation} height={300} />;
    }
    const { rerender } = inSandbox(<Demo source={GOOD} />);
    await nodeWithId('g');

    const client = clients[0];
    rerender(
      <SandboxProvider client={client}>
        <Demo source={THROWS} />
      </SandboxProvider>,
    );
    await waitFor(() =>
      expect(seen.sim?.state.compileError?.message).toMatch(/Can't compile a node:\n'.*' \(Boom\)/),
    );
    expect(seen.sim?.state.error).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await nodeWithId('g');
  });
});

describe('CircuitCanvas on an update', () => {
  it('re-renders only the nodes whose value changed', async () => {
    // Count each node's renders by wrapping the components the canvas draws nodes with.
    const renders = new Map<string, number>();
    const originals = { ...PARTS };
    for (const [type, Component] of Object.entries(originals)) {
      // Called, not rendered, so the node's own hooks run in the counted component.
      const draw = Component as (props: NodeProps) => ReactNode;
      PARTS[type] = (props: NodeProps) => {
        renders.set(props.id, (renders.get(props.id) ?? 0) + 1);
        return draw(props);
      };
    }
    try {
      const seen: { sim?: UseSimulationResult } = {};
      function Demo() {
        const simulation = useSimulation(Chain);
        seen.sim = simulation;
        return <CircuitCanvas simulation={simulation} height={300} />;
      }
      inSandbox(<Demo />);
      await nodeWithId('g1');
      await new Promise((r) => setTimeout(r, 50));
      renders.clear();

      // `b` is 0, so flipping `a` changes `a` and nothing past the first AND.
      await act(async () => {
        await seen.sim?.actions.toggle('a');
        await new Promise((r) => setTimeout(r, 50));
      });
      expect(seen.sim?.state.portValues?.get('a')).toBe(1);
      expect([...renders.keys()]).toEqual(['__boundary_in_a']);
    } finally {
      Object.assign(PARTS, originals);
    }
  });
});

describe('CircuitCanvas with placements', () => {
  it('draws a placed node where it was put, even under autoLayout, and offers a reset', async () => {
    const onPlacementsChange = vi.fn();
    function Demo({ placements }: { placements: Record<string, { x: number; y: number }> }) {
      const simulation = useSimulation(Chain);
      return (
        <CircuitCanvas
          simulation={simulation}
          height={300}
          autoLayout
          placements={placements}
          onPlacementsChange={onPlacementsChange}
        />
      );
    }
    const { rerender } = inSandbox(<Demo placements={{ a: { x: 1234, y: 567 } }} />);
    const switchA = await nodeWithId('__boundary_in_a');
    expect(switchA.style.transform).toBe('translate(1234px,567px)');

    fireEvent.click(screen.getByRole('button', { name: 'Tidy' }));
    expect(onPlacementsChange).toHaveBeenCalledWith({}, { circuit: 'Chain' });

    // Placements only for nodes that aren't drawn: nothing to reset.
    rerender(
      <SandboxProvider client={clients[0]}>
        <Demo placements={{ gone: { x: 0, y: 0 } }} />
      </SandboxProvider>,
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tidy' })).toBeNull());
  });
});

describe('CircuitCanvas tracing', () => {
  /** A drawn node, and whether a trace has faded it. */
  const drawn = (id: string) =>
    waitFor(() => {
      const node = document.querySelector(`.react-flow__node[data-id="${id}"]`);
      const wrapper = node?.firstElementChild;
      if (!node || !(wrapper instanceof HTMLElement)) throw new Error(`no ${id} yet`);
      return { node, faded: () => wrapper.style.opacity !== '1' };
    });

  it('lights what feeds a clicked node, reports it, and clears on the pane', async () => {
    const onNodeClick = vi.fn();
    function Demo() {
      return (
        <CircuitCanvas simulation={useSimulation(Chain)} onNodeClick={onNodeClick} height={300} />
      );
    }
    inSandbox(<Demo />);
    const [g1, g2] = [await drawn('g1'), await drawn('g2')];

    fireEvent.click(g1.node);
    expect(onNodeClick).toHaveBeenCalledWith('g1', { circuit: 'Chain' });
    await waitFor(() => expect(g2.faded()).toBe(true));
    expect(g1.faded()).toBe(false);

    const pane = g1.node.closest('.react-flow')?.querySelector('.react-flow__pane');
    if (!pane) throw new Error('no pane');
    fireEvent.click(pane);
    await waitFor(() => expect(g2.faded()).toBe(false));
  });

  it('reports each node opened, how deep, and whether it is from the library', async () => {
    const onNodeOpen = vi.fn();
    function Demo() {
      return (
        <CircuitCanvas simulation={useSimulation(Choose)} onNodeOpen={onNodeOpen} height={300} />
      );
    }
    inSandbox(<Demo />);
    // A Mux, from the standard library, opens to the gates it's made of.
    fireEvent.doubleClick((await drawn('m')).node);
    await waitFor(() =>
      expect(onNodeOpen).toHaveBeenLastCalledWith(
        expect.objectContaining({ circuit: 'Mux', depth: 1, library: true, reference: true }),
      ),
    );
  });
});

describe('CircuitCanvas with the open node in a URL', () => {
  it('opens down to a given path, and reports the path as nodes open', async () => {
    const changes: string[] = [];
    function Demo({ start }: { start: string }) {
      const [node, setNode] = useState(start);
      return (
        <CircuitCanvas
          simulation={useSimulation(Choose)}
          height={300}
          openNode={node}
          onOpenNodeChange={(next) => {
            changes.push(next);
            setNode(next);
          }}
        />
      );
    }
    // A link to the Mux opens it.
    inSandbox(<Demo start="m" />);
    const trail = () => document.querySelector('[data-embed-theme] .border-b')?.textContent ?? '';
    await waitFor(() => expect(trail()).toContain('m (Mux)'));
    expect(changes).toEqual([]);

    // Going back out reports the shorter path.
    fireEvent.click(screen.getByRole('button', { name: 'Close inspector' }));
    await waitFor(() => expect(changes.at(-1)).toBe(''));
  });

  it('opens as far as a path matches, and reports where it got to', async () => {
    const changes: string[] = [];
    function Demo() {
      const [node, setNode] = useState('nope.m');
      return (
        <CircuitCanvas
          simulation={useSimulation(Choose)}
          height={300}
          openNode={node}
          onOpenNodeChange={(next) => {
            changes.push(next);
            setNode(next);
          }}
        />
      );
    }
    inSandbox(<Demo />);
    await waitFor(() => expect(changes).toEqual(['']));
  });
});

describe('CircuitCanvas getting a node ready', () => {
  it('lays out the insides of a node the pointer rests on, unseen, and opens with them', async () => {
    function Demo() {
      return <CircuitCanvas simulation={useSimulation(Wrap)} height={300} />;
    }
    inSandbox(<Demo />);
    const box = await nodeWithId('chain');
    fireEvent.mouseEnter(box);
    const ready = await waitFor(() => {
      const flow = document.querySelector('[inert] .react-flow');
      if (!flow) throw new Error('not got ready yet');
      return flow;
    });

    // Opening it shows that canvas, not a new one.
    fireEvent.doubleClick(box);
    await waitFor(() => expect(ready.closest('[inert]')).toBeNull());
    expect(ready.isConnected).toBe(true);
  });
});

const BENCH = `
const Xor2 = circuit('Xor2', {
  inputs: { a: bit, b: bit },
  outputs: { result: bit },
  nodes: { xor: Xor },
  connect: ({ inputs: { a, b }, outputs: { result }, nodes: { xor } }) => [
    a.to(xor.a), b.to(xor.b), xor.out.to(result),
  ],
});

export default circuit('Bench', {
  nodes: { a: Switch, b: Switch, x: Xor2, m: Mux(), result: Led },
  connect: ({ nodes: { a, b, x, m, result } }) => [
    a.out.to(x.a, m.in0), b.out.to(x.b, m.in1, m.sel), x.result.to(result.in),
  ],
});
`;

describe('CircuitCanvas editing inside an opened circuit', () => {
  /** The opened level on top: its trail, and whether it takes wires. */
  const opened = () => {
    const panel = document.querySelector('[data-embed-theme] .border-b')?.parentElement;
    // Levels out of sight are inert.
    const levels = [...(panel?.querySelectorAll('.react-flow') ?? [])].filter(
      (f) => f.closest('[inert]') === null,
    );
    return {
      trail: document.querySelector('[data-embed-theme] .border-b')?.textContent ?? '',
      wiring: levels.some((f) => f.closest('[data-wiring]') !== null),
    };
  };

  function Demo({
    source = BENCH,
    canEdit,
    toolbar,
    onCircuitShown,
  }: {
    source?: string;
    canEdit?: (c: string) => boolean;
    toolbar?: (at: { circuit: string }) => ReactNode;
    onCircuitShown?: (at: { circuit: string }) => void;
  }) {
    return (
      <CircuitCanvas
        simulation={useSimulation({ source })}
        height={300}
        onWire={() => true}
        canEdit={canEdit}
        toolbar={toolbar}
        onCircuitShown={onCircuitShown}
      />
    );
  }

  it("edits a circuit of the page's own like the top level, and says which", async () => {
    const toolbar = vi.fn((at: { circuit: string }) => <span>add to {at.circuit}</span>);
    const shown = vi.fn();
    inSandbox(<Demo toolbar={toolbar} onCircuitShown={shown} />);
    await screen.findByText('add to Bench');
    fireEvent.doubleClick(await nodeWithId('x'));
    await screen.findByText('add to Xor2');
    await waitFor(() => expect(opened().wiring).toBe(true));
    expect(opened().trail).not.toMatch(/read-only|library/);
    expect(shown.mock.calls.map(([at]) => at.circuit)).toEqual(['Bench', 'Xor2']);
  });

  it('keeps a circuit the page holds fixed, and a library one, read-only, and says so', async () => {
    inSandbox(<Demo canEdit={(c) => c !== 'Xor2'} />);
    fireEvent.doubleClick(await nodeWithId('x'));
    await waitFor(() => expect(opened().trail).toContain('read-only'));
    expect(opened().wiring).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Close inspector' }));
    await waitFor(() => expect(opened().trail).toBe(''));
    fireEvent.doubleClick(await nodeWithId('m'));
    await waitFor(() => expect(opened().trail).toContain('library'));
    expect(opened().wiring).toBe(false);
  });

  it('offers no controls on a top level the page keeps fixed', async () => {
    const toolbar = vi.fn((at: { circuit: string }) => <span>add to {at.circuit}</span>);
    inSandbox(<Demo canEdit={(c) => c !== 'Bench'} toolbar={toolbar} />);
    await nodeWithId('x');
    expect(screen.queryByText('add to Bench')).toBeNull();
    fireEvent.doubleClick(await nodeWithId('x'));
    await screen.findByText('add to Xor2');
  });

  it('keeps what is open inside a reference build when the code changes', async () => {
    const withAdder = BENCH.replace('result: Led }', 'result: Led, sum: Adder({ width: 2 }) }');
    const { rerender } = inSandbox(<Demo source={withAdder} />);
    fireEvent.doubleClick(await nodeWithId('sum'));
    await waitFor(() => expect(opened().trail).toContain('sum (Adder)'));
    const fullAdder = await waitFor(() => {
      const node = [...document.querySelectorAll('[data-embed-theme] .react-flow__node')].find(
        (n) => n.closest('[inert]') === null && n.textContent?.includes('FullAdder'),
      );
      if (!node) throw new Error('no full adder yet');
      return node;
    });
    fireEvent.doubleClick(fullAdder);
    await waitFor(() => expect(opened().trail).toContain('(FullAdder)'));
    rerender(
      <SandboxProvider client={clients[0]}>
        <Demo source={withAdder.replace('nodes: { xor: Xor }', 'nodes: { xor: Xor, n: Not }')} />
      </SandboxProvider>,
    );
    await new Promise((r) => setTimeout(r, 600));
    expect(opened().trail).toContain('(FullAdder)');
  });

  it('stays open on the same circuit when its code changes', async () => {
    const { rerender } = inSandbox(<Demo />);
    fireEvent.doubleClick(await nodeWithId('x'));
    await waitFor(() => expect(opened().trail).toContain('x (Xor2)'));
    rerender(
      <SandboxProvider client={clients[0]}>
        <Demo source={BENCH.replace('nodes: { xor: Xor }', 'nodes: { xor: Xor, n: Not }')} />
      </SandboxProvider>,
    );
    await waitFor(() =>
      expect(document.querySelector('.react-flow__node[data-id="n"]')).not.toBeNull(),
    );
    expect(opened().trail).toContain('x (Xor2)');
  });
});
