import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';
import { isCircuitFactory } from '../circuits';
import { type InsertNodeResult, insertNode } from '../insert-node';

/** The source after a successful insert; fails the test otherwise. */
function added(source: string, circuit = 'Nand', into?: string): string {
  const r = insertNode(source, circuit, { into });
  if (!r.ok) throw new Error(`expected an insert, got ${r.reason}`);
  return r.source;
}

function ok(r: InsertNodeResult) {
  if (!r.ok) throw new Error(`expected an insert, got ${r.reason}`);
  return r;
}

const STUB = `// From here on, you add the gates yourself.

export default circuit('Or1', {
  nodes: {
    a: Switch,
    b: Switch,
    result: Led,
  },
  connect: ({ nodes: { a, b, result } }) => [
    //
  ],
});
`;

describe('insertNode', () => {
  it('adds a node to the OR stub and destructures it in connect', () => {
    expect(added(STUB)).toBe(`// From here on, you add the gates yourself.

export default circuit('Or1', {
  nodes: {
    a: Switch,
    b: Switch,
    result: Led,
    nand1: Nand,
  },
  connect: ({ nodes: { a, b, result, nand1 } }) => [
    //
  ],
});
`);
  });

  it('numbers repeat adds: nand1, nand2, nand3', () => {
    let src = STUB;
    for (const want of ['nand1', 'nand2', 'nand3']) {
      const r = ok(insertNode(src, 'Nand'));
      expect(r.name).toBe(want);
      src = r.source;
    }
    expect(src).toContain('connect: ({ nodes: { a, b, result, nand1, nand2, nand3 } })');
  });

  it('fills the lowest free number and skips names used anywhere in the file', () => {
    const src = `const nand2 = 1;
export default circuit('X', {
  nodes: { nand1: Nand, nand3: Nand },
  connect: ({ nodes: { nand1, nand3 } }) => [],
});`;
    expect(ok(insertNode(src, 'Nand')).name).toBe('nand4');
  });

  it('names a node after its circuit, first letter lowered', () => {
    expect(ok(insertNode(STUB, 'DFlipFlop')).name).toBe('dFlipFlop1');
    expect(ok(insertNode(STUB, 'Not')).name).toBe('not1');
    expect(ok(insertNode(STUB, 'Mux2')).name).toBe('mux2_1');
  });

  it('writes a circuit that takes options as a call', () => {
    const r = ok(insertNode(STUB, 'DFlipFlop'));
    expect(r.name).toBe('dFlipFlop1');
    expect(r.entry).toBe('dFlipFlop1: DFlipFlop()');
    expect(r.source).toContain('    dFlipFlop1: DFlipFlop(),\n  },');
    expect(r.source).toContain('{ a, b, result, dFlipFlop1 }');
  });

  it('works on code the player has already edited', () => {
    const src = `export default circuit('Or1', {
  nodes: {
    a: Switch,
    b: Switch,
    not1: Not,
    result: Led,
  },
  connect: ({ nodes: { a, b, not1, result } }) => [
    wire(a.out, not1.in),
    wire(not1.out, result.in),
  ],
});`;
    const out = added(src);
    expect(out).toContain('    result: Led,\n    nand1: Nand,\n  },');
    expect(out).toContain('{ a, b, not1, result, nand1 }');
    expect(out).toContain('wire(not1.out, result.in),');
  });

  it('keeps a comment on the last line, and puts the node after it', () => {
    const src = `export default circuit('X', {
  nodes: {
    a: Switch,
    result: Led, // the light
  },
  connect: ({ nodes: { a, result } }) => [],
});`;
    expect(added(src)).toContain('    result: Led, // the light\n    nand1: Nand,\n  },');
  });

  it('moves past a block comment that runs over the line end', () => {
    const src = `export default circuit('X', {
  nodes: {
    a: Switch, /* starts here,
    ends here */
  },
  connect: ({ nodes: { a } }) => [],
});`;
    expect(added(src)).toContain('    ends here */\n    nand1: Nand,\n  },');
  });

  it('adds the comma that a missing trailing comma needs, and no trailing one', () => {
    const src = `export default circuit('X', {
  nodes: {
    a: Switch,
    result: Led
  },
  connect: ({ nodes: { a, result } }) => []
});`;
    expect(added(src)).toContain('    result: Led,\n    nand1: Nand\n  },');
  });

  it('stays on one line when the object is on one line', () => {
    const src = `export default circuit('X', {
  nodes: { a: Switch, result: Led },
  connect: ({ nodes: { a, result } }) => [],
});`;
    expect(added(src)).toContain('nodes: { a: Switch, result: Led, nand1: Nand },');
  });

  it('keeps a one-line trailing comma', () => {
    const src = `export default circuit('X', {
  nodes: { a: Switch, },
  connect: ({ nodes: { a, } }) => [],
});`;
    const out = added(src);
    expect(out).toContain('nodes: { a: Switch, nand1: Nand, },');
    expect(out).toContain('{ nodes: { a, nand1, } }');
  });

  it('fills empty nodes, inline and multi-line', () => {
    expect(
      added(`export default circuit('X', { nodes: {}, connect: ({ nodes: {} }) => [] });`),
    ).toBe(
      `export default circuit('X', { nodes: { nand1: Nand }, connect: ({ nodes: { nand1 } }) => [] });`,
    );
    const multi = `export default circuit('X', {
  nodes: {
  },
  connect: ({ nodes: { } }) => [],
});`;
    expect(added(multi)).toContain('  nodes: {\n    nand1: Nand,\n  },');
  });

  it('uses tabs in a file indented with tabs', () => {
    const src = "export default circuit('X', {\n\tnodes: {\n\t},\n\tconnect: () => [],\n});";
    expect(added(src)).toContain('\tnodes: {\n\t\tnand1: Nand,\n\t},');
  });

  it('adds to nodes alone when connect takes nodes whole, or has no connect', () => {
    const whole = `export default circuit('X', {
  nodes: { a: Switch },
  connect: ({ nodes }) => [wire(nodes.a.out, nodes.a.in)],
});`;
    const out = added(whole);
    expect(out).toContain('nodes: { a: Switch, nand1: Nand }');
    expect(out).toContain('connect: ({ nodes }) =>');
    expect(added(`export default circuit('X', { nodes: { a: Switch } });`)).toBe(
      `export default circuit('X', { nodes: { a: Switch, nand1: Nand } });`,
    );
  });

  it('destructures next to inputs and outputs, and in front of a rest element', () => {
    expect(
      added(`export default circuit('X', {
  nodes: { g1: Nand },
  connect: ({ inputs, outputs, nodes: { g1 } }) => [],
});`),
    ).toContain('({ inputs, outputs, nodes: { g1, nand1 } })');
    expect(
      added(`export default circuit('X', {
  nodes: { g1: Nand },
  connect: ({ nodes: { g1, ...rest } }) => [],
});`),
    ).toContain('{ nodes: { g1, nand1, ...rest } }');
  });

  it('handles connect written as a function, and a quoted nodes key', () => {
    const src = `export default circuit('X', {
  'nodes': { a: Switch },
  connect: function ({ nodes: { a } }) { return []; },
});`;
    const out = added(src);
    expect(out).toContain(`'nodes': { a: Switch, nand1: Nand }`);
    expect(out).toContain('function ({ nodes: { a, nand1 } })');
  });

  it('picks the default export over given circuits in a region', () => {
    const src = `// #region Given parts
const Or1 = circuit('Or1', {
  nodes: { a: Switch },
  connect: ({ nodes: { a } }) => [],
});
// #endregion

export default circuit('Mux', {
  nodes: { s: Switch },
  connect: ({ nodes: { s } }) => [],
});`;
    const out = added(src);
    expect(out).toContain("circuit('Or1', {\n  nodes: { a: Switch },");
    expect(out).toContain('nodes: { s: Switch, nand1: Nand },');
    expect(out).toContain('{ nodes: { s, nand1 } }');
  });

  it('picks a circuit by name when told to', () => {
    const src = `const A = circuit('A', { nodes: { a: Switch } });
const B = circuit('B', { nodes: { b: Switch } });`;
    expect(added(src, 'Nand', 'B')).toContain(
      "circuit('B', { nodes: { b: Switch, nand1: Nand } })",
    );
    expect(insertNode(src, 'Nand', { into: 'C' })).toMatchObject({
      ok: false,
      reason: 'no-circuit',
    });
  });

  it('uses the only circuit there is, even when it is not exported', () => {
    expect(added(`const X = circuit('X', { nodes: { a: Switch } });`)).toContain('nand1: Nand');
  });

  it('refuses two circuits with no default export, and says why', () => {
    const r = insertNode(
      `export const A = circuit('A', { nodes: {} });\nexport const B = circuit('B', { nodes: {} });`,
      'Nand',
    );
    expect(r).toMatchObject({ ok: false, reason: 'ambiguous' });
    if (!r.ok) expect(r.message).toMatch(/more than one circuit/);
  });

  it('refuses code that does not parse, without changing anything', () => {
    const broken = STUB.replace('result: Led,', 'result: Led,,');
    expect(insertNode(broken, 'Nand')).toMatchObject({ ok: false, reason: 'syntax' });
    expect(insertNode('export default circuit(', 'Nand')).toMatchObject({ reason: 'syntax' });
  });

  it('treats TypeScript annotations as a syntax error rather than guessing', () => {
    const ts = `const width: number = 4;\n${STUB}`;
    expect(insertNode(ts, 'Nand')).toMatchObject({ ok: false, reason: 'syntax' });
  });

  it('refuses a file with no circuit, or a circuit with no nodes object', () => {
    expect(insertNode('const x = 1;', 'Nand')).toMatchObject({ reason: 'no-circuit' });
    expect(insertNode('', 'Nand')).toMatchObject({ reason: 'no-circuit' });
    expect(insertNode(`export default circuit('X', { connect: () => [] });`, 'Nand')).toMatchObject(
      { reason: 'no-nodes' },
    );
    expect(
      insertNode(`const n = {}; export default circuit('X', { nodes: n });`, 'Nand'),
    ).toMatchObject({ reason: 'no-nodes' });
  });

  it('returns edits that rebuild its own source, and an offset at the new entry', () => {
    const cases = [
      STUB,
      `export default circuit('X', {\n  nodes: {\n    a: Switch\n  },\n  connect: ({ nodes: { a } }) => [],\n});`,
      `export default circuit('X', { nodes: {}, connect: ({ nodes: {} }) => [] });`,
      // connect before nodes, so the pattern's edit comes first
      `export default circuit('X', {\n  connect: ({ nodes: { a } }) => [],\n  nodes: { a: Switch },\n});`,
    ];
    for (const src of cases) {
      const r = ok(insertNode(src, 'Nand'));
      let rebuilt = src;
      for (const e of [...r.edits].reverse()) {
        rebuilt = rebuilt.slice(0, e.start) + e.text + rebuilt.slice(e.end);
      }
      expect(rebuilt).toBe(r.source);
      expect(r.source.slice(r.offset, r.offset + r.entry.length)).toBe(r.entry);
      for (let i = 1; i < r.edits.length; i++) {
        expect(r.edits[i - 1]?.end ?? 0).toBeLessThanOrEqual(r.edits[i]?.start ?? 0);
      }
    }
  });

  it('always leaves code that still parses', () => {
    let src = STUB;
    for (const circuit of ['Nand', 'Not', 'And', 'Nand', 'Or']) src = added(src, circuit);
    expect(() => parse(src, { ecmaVersion: 'latest', sourceType: 'module' })).not.toThrow();
  });
});

describe('isCircuitFactory', () => {
  it('is true for a circuit written as a call, false for a plain one or an unknown name', () => {
    expect(isCircuitFactory('DFlipFlop')).toBe(true);
    expect(isCircuitFactory('Nand')).toBe(false);
    expect(isCircuitFactory('Led')).toBe(false);
    expect(isCircuitFactory('NoSuchCircuit')).toBe(false);
  });
});
