import { parse } from 'acorn';
import { describe, expect, it } from 'vitest';
import { insertWire, removeWire, type WireEnd, type WireResult } from '../insert-wire';

const end = (s: string): WireEnd => {
  const [node = '', port = ''] = s.includes('.') ? s.split('.') : ['', s];
  return { node, port };
};

function ok<F extends string>(r: WireResult<F>) {
  if (!r.ok) throw new Error(`expected a change, got ${r.reason}: ${r.message}`);
  return r;
}

const wired = (src: string, from: string, to: string, into?: string) =>
  ok(insertWire(src, end(from), end(to), { into })).source;
const unwired = (src: string, from: string, to: string, into?: string) =>
  ok(removeWire(src, end(from), end(to), { into })).source;

const NAND = `export default circuit('Nand1', {
  nodes: {
    a: Switch,
    b: Switch,
    n1: Nand,
    result: Led,
  },
  connect: ({ nodes: { a, b, n1, result } }) => [
    // Uncomment the lines below and see the circuit draw itself
    a.out.to(n1.a),
    // b.out.to(n1.b),
  ],
});
`;

const OR = `export default circuit('Or1', {
  nodes: { a: Switch, b: Switch, result: Led },
  connect: ({ nodes: { a, b, result } }) => [
    //
  ],
});
`;

describe('insertWire', () => {
  it('adds a line for a new source, after the last wire and before trailing comments', () => {
    expect(wired(NAND, 'n1.out', 'result.in')).toBe(
      NAND.replace('    a.out.to(n1.a),\n', '    a.out.to(n1.a),\n    n1.out.to(result.in),\n'),
    );
  });

  it('joins an existing .to(…) for a source that already has one', () => {
    expect(wired(NAND, 'a.out', 'n1.b')).toContain('    a.out.to(n1.a, n1.b),\n');
  });

  it('fills an empty connect that holds only a comment', () => {
    const out = wired(OR, 'a.out', 'result.in');
    expect(out).toContain('=> [\n    a.out.to(result.in),\n    //\n  ],');
  });

  it('fills an empty one-line array', () => {
    const src = `export default circuit('X', { nodes: { a: Switch, l: Led }, connect: ({ nodes: { a, l } }) => [] });`;
    expect(wired(src, 'a.out', 'l.in')).toContain('=> [a.out.to(l.in)] });');
  });

  it('keeps going along a one-line array, and a one-line .to(…)', () => {
    const src = `export default circuit('X', {
  nodes: { a: Switch, n: Not, l: Led, m: Led },
  connect: ({ nodes: { a, n, l, m } }) => [a.out.to(n.in)],
});`;
    const once = wired(src, 'n.out', 'l.in');
    expect(once).toContain('[a.out.to(n.in), n.out.to(l.in)]');
    expect(wired(once, 'n.out', 'm.in')).toContain('n.out.to(l.in, m.in)');
  });

  it('adds the comma a wire without a trailing comma needs', () => {
    const src = `export default circuit('X', {
  nodes: { a: Switch, n: Not, l: Led },
  connect: ({ nodes: { a, n, l } }) => [
    a.out.to(n.in)
  ],
});`;
    expect(wired(src, 'n.out', 'l.in')).toContain('    a.out.to(n.in),\n    n.out.to(l.in)\n  ],');
  });

  it('destructures a node added by hand and not yet in connect', () => {
    const src = `export default circuit('X', {
  nodes: { a: Switch, n1: Not },
  connect: ({ nodes: { a } }) => [],
});`;
    const out = wired(src, 'a.out', 'n1.in');
    expect(out).toContain('({ nodes: { a, n1 } }) => [a.out.to(n1.in)]');
  });

  it('writes through nodes when connect takes them whole', () => {
    const src = `export default circuit('X', {
  nodes: { a: Switch, l: Led },
  connect: ({ nodes }) => [],
});`;
    expect(wired(src, 'a.out', 'l.in')).toContain('[nodes.a.out.to(nodes.l.in)]');
  });

  it('reads and writes the circuit’s own ports as inputs and outputs, adding them when missing', () => {
    const src = `const Half = circuit('Half', {
  inputs: { a: bit, b: bit },
  outputs: { sum: bit },
  nodes: { x: Xor },
  connect: ({ nodes: { x } }) => [],
});`;
    const once = wired(src, '.a', 'x.a', 'Half');
    expect(once).toContain('({ nodes: { x }, inputs }) => [inputs.a.to(x.a)]');
    const twice = wired(once, 'x.out', '.sum', 'Half');
    expect(twice).toContain(
      '({ nodes: { x }, inputs, outputs }) => [inputs.a.to(x.a), x.out.to(outputs.sum)]',
    );
    expect(wired(twice, '.a', 'x.b', 'Half')).toContain('inputs.a.to(x.a, x.b)');
  });

  it('writes destructured ports by their names, adding a port the pattern lacks', () => {
    const src = `export default circuit('Xor2', {
  inputs: { a: bit, b: bit },
  outputs: { result: bit },
  nodes: { xor: Xor },
  connect: ({ inputs: { a }, outputs: {}, nodes: { xor } }) => [
    //
  ],
});`;
    let s = wired(src, '.a', 'xor.a');
    s = wired(s, '.b', 'xor.b');
    s = wired(s, 'xor.out', '.result');
    expect(s).toContain('({ inputs: { a, b }, outputs: { result }, nodes: { xor } })');
    expect(s).toContain('a.to(xor.a),\n    b.to(xor.b),\n    xor.out.to(result),');
    // Read back too: the same wire again is refused, and one can be taken out.
    expect(insertWire(s, end('.a'), end('xor.a')).ok).toBe(false);
    expect(unwired(s, '.b', 'xor.b')).not.toContain('b.to(xor.b)');
  });

  it('gives a destructured port a local of its own when its name can’t be one', () => {
    const src = `export default circuit('Pick', {
  inputs: { in: bit, sel: bit },
  outputs: { y: bit },
  nodes: { sel: Not, n: Not },
  connect: ({ inputs: {}, outputs: { y }, nodes: { sel, n } }) => [
    //
  ],
});`;
    // `in` is a keyword, and `sel` is a node’s name already.
    let s = wired(src, '.in', 'n.in');
    s = wired(s, '.sel', 'sel.in');
    expect(s).toContain('inputs: { in: in1, sel: sel1 }');
    expect(s).toContain('in1.to(n.in),\n    sel1.to(sel.in),');
    expect(() => parse(s.replace('export default ', ''), { ecmaVersion: 'latest' })).not.toThrow();
  });

  it('refuses an input that already has a driver, naming it, and a wire already there', () => {
    expect(insertWire(NAND, end('b.out'), end('n1.a'))).toMatchObject({
      ok: false,
      reason: 'driven',
      message:
        'n1.a is already driven by a.out, and an input can only have one driver. Delete that wire first.',
    });
    expect(insertWire(NAND, end('a.out'), end('n1.a'))).toMatchObject({ reason: 'exists' });
  });

  it('ignores commented-out wires when checking what is already wired', () => {
    // `b.out.to(n1.b)` is only a comment in the stub, so n1.b is free.
    expect(wired(NAND, 'b.out', 'n1.b')).toContain('    b.out.to(n1.b),\n    // b.out.to(n1.b),');
  });

  it('picks the default export, or the circuit named by into', () => {
    const src = `const Inner = circuit('Inner', {
  nodes: { a: Switch, l: Led },
  connect: ({ nodes: { a, l } }) => [],
});
export default circuit('Outer', {
  nodes: { s: Switch, m: Led },
  connect: ({ nodes: { s, m } }) => [],
});`;
    expect(wired(src, 's.out', 'm.in')).toContain('({ nodes: { s, m } }) => [s.out.to(m.in)]');
    expect(wired(src, 'a.out', 'l.in', 'Inner')).toContain(
      '({ nodes: { a, l } }) => [a.out.to(l.in)]',
    );
  });

  it('handles connect with a block body', () => {
    const src = `export default circuit('X', {
  nodes: { a: Switch, l: Led },
  connect: ({ nodes: { a, l } }) => {
    return [];
  },
});`;
    expect(wired(src, 'a.out', 'l.in')).toContain('return [a.out.to(l.in)];');
  });

  it('says why when it can’t, and changes nothing', () => {
    expect(insertWire('export default circuit(', end('a.out'), end('b.in'))).toMatchObject({
      reason: 'syntax',
    });
    expect(insertWire('const x = 1;', end('a.out'), end('b.in'))).toMatchObject({
      reason: 'no-circuit',
    });
    expect(
      insertWire(`export default circuit('X', { nodes: {} });`, end('a.out'), end('b.in')),
    ).toMatchObject({ reason: 'no-connect' });
    const mapped = `export default circuit('X', {
  nodes: { a: Switch },
  connect: ({ nodes }) => Object.values(nodes).map((n) => n.out.to(n.in)),
});`;
    expect(insertWire(mapped, end('a.out'), end('a.in'))).toMatchObject({ reason: 'unsupported' });
    const noParam = `export default circuit('X', { nodes: { a: Switch }, connect: () => [] });`;
    expect(insertWire(noParam, end('a.out'), end('a.in'))).toMatchObject({ reason: 'unsupported' });
  });

  it('returns edits that rebuild its own source, an offset at what it added, and code that parses', () => {
    const cases: [string, string, string][] = [
      [NAND, 'n1.out', 'result.in'],
      [NAND, 'a.out', 'n1.b'],
      [OR, 'a.out', 'result.in'],
    ];
    for (const [src, from, to] of cases) {
      const r = ok(insertWire(src, end(from), end(to)));
      let rebuilt = src;
      for (const e of [...r.edits].reverse()) {
        rebuilt = rebuilt.slice(0, e.start) + e.text + rebuilt.slice(e.end);
      }
      expect(rebuilt).toBe(r.source);
      expect(r.source.slice(r.offset)).toMatch(/^(n1\.out\.to\(result\.in\)|n1\.b|a\.out\.to)/);
      expect(() => parse(r.source, { ecmaVersion: 'latest', sourceType: 'module' })).not.toThrow();
    }
  });
});

describe('insertWire with port widths', () => {
  const BUS = `export default circuit('X', {
  nodes: { a: Input({ width: 4 }), bits: Splitter({ width: 4 }), wide: Splitter({ width: 4 }), g: Nand, w: Led },
  connect: ({ nodes: { a, bits, wide, g, w } }) => [
    a.out.to(bits.in),
  ],
});`;
  /** a.out and both splitters' in are 4 wide; everything else is a bit. */
  const widthOf = (e: WireEnd) =>
    e.node === 'a' || (e.port === 'in' && e.node !== 'w' && e.node !== 'g') ? 4 : 1;

  it('refuses a wide output into a one-bit input, saying what to wire instead', () => {
    expect(insertWire(BUS, end('a.out'), end('g.a'), { widthOf })).toMatchObject({
      ok: false,
      reason: 'width',
      message: 'a.out is 4 bits wide, but g.a takes 1. Wire it a single bit.',
    });
  });

  it('says how many bits a wider input takes', () => {
    const r = insertWire(BUS, end('a.out'), end('w.in'), {
      widthOf: (e) => (e.node === 'a' ? 8 : 4),
    });
    expect(r).toMatchObject({
      reason: 'width',
      message: 'a.out is 8 bits wide, but w.in takes 4. Wire it the 4 bits it needs.',
    });
  });

  it('allows equal widths, a narrow output into a wide input, and widths it doesn’t know', () => {
    expect(insertWire(BUS, end('bits.bit0'), end('g.a'), { widthOf }).ok).toBe(true);
    expect(insertWire(BUS, end('g.out'), end('wide.in'), { widthOf }).ok).toBe(true);
    expect(insertWire(BUS, end('a.out'), end('g.a'), { widthOf: () => undefined }).ok).toBe(true);
  });
});

describe('removeWire', () => {
  const FAN = `export default circuit('X', {
  nodes: { a: Switch, n1: Nand, n2: Nand, l: Led },
  connect: ({ nodes: { a, n1, n2, l } }) => [
    a.out.to(n1.a, n1.b, n2.a), // a feeds three
    n1.out.to(l.in),
  ],
});`;

  it('takes one target out of a fan-out, first, middle or last', () => {
    expect(unwired(FAN, 'a.out', 'n1.a')).toContain('a.out.to(n1.b, n2.a), // a feeds three');
    expect(unwired(FAN, 'a.out', 'n1.b')).toContain('a.out.to(n1.a, n2.a), // a feeds three');
    expect(unwired(FAN, 'a.out', 'n2.a')).toContain('a.out.to(n1.a, n1.b), // a feeds three');
  });

  it('takes out the whole line, with its comment, when it was the only target', () => {
    const src = FAN.replace(
      'a.out.to(n1.a, n1.b, n2.a), // a feeds three',
      'a.out.to(n1.a), // only one',
    );
    expect(unwired(src, 'a.out', 'n1.a')).toContain('=> [\n    n1.out.to(l.in),\n  ],');
    expect(unwired(FAN, 'n1.out', 'l.in')).toContain('// a feeds three\n  ],');
  });

  it('takes a wire out of a one-line array', () => {
    const src = `export default circuit('X', {
  nodes: { a: Switch, n: Not, l: Led },
  connect: ({ nodes: { a, n, l } }) => [a.out.to(n.in), n.out.to(l.in)],
});`;
    expect(unwired(src, 'a.out', 'n.in')).toContain('=> [n.out.to(l.in)],');
    expect(unwired(src, 'n.out', 'l.in')).toContain('=> [a.out.to(n.in)],');
    const once = unwired(src, 'n.out', 'l.in');
    expect(unwired(once, 'a.out', 'n.in')).toContain('=> [],');
  });

  it('says when the wire isn’t written as a .to(…)', () => {
    expect(removeWire(FAN, end('l.out'), end('n1.a'))).toMatchObject({
      ok: false,
      reason: 'not-found',
    });
  });

  it('undoes insertWire exactly', () => {
    for (const [from, to] of [
      ['n1.out', 'result.in'],
      ['a.out', 'n1.b'],
      ['b.out', 'n1.b'],
    ] as const) {
      expect(unwired(wired(NAND, from, to), from, to)).toBe(NAND);
    }
  });
});
