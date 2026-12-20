/**
 * The translator against JavaScript itself, on generated code.
 *
 * Each case is a random `eval` within the subset: arithmetic, bitwise and
 * comparison operators, `?:`, `&&` `||` `??`, `Math`, `let` and `const`,
 * `if`, `switch`, loops (unrolled when their bound is known, with `break`
 * and `continue`), the parameter taken whole (`io.a`), and a result built
 * field by field. It runs as JavaScript and as the
 * translated WebAssembly on random port values, and every output must match
 * bit for bit. Code the translator refuses is skipped; refusing is allowed,
 * a different answer is not.
 *
 * The seed is fixed, so a failure reproduces. Hunt further locally with
 * FUZZ_CASES=50000 and a new FUZZ_SEED.
 */

import { minifySync } from 'rolldown/experimental';
import { describe, expect, it } from 'vitest';
import type { BehaviorFn } from '../../circuit/behavior.js';
import { getStdLibrary } from '../../std/library.js';
import { translate, Untranslatable } from '../compiled/translate.js';
import { buildModule } from '../compiled/wasm.js';

const CASES = Number(process.env.FUZZ_CASES ?? 1500);
const SEED = Number(process.env.FUZZ_SEED ?? 20261219);
const INPUTS_PER_CASE = 40;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const CONSTANTS = ['0', '1', '2', '3', '7', '8', '31', '32', '255', '-1', '-7', '0.5', '1.5'];
const BIG = ['0xffffffff', '0x80000000', '2147483647', '4294967296', '1e10', '-2147483648'];
const BINARY = ['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>', '>>>'];
const COMPARE = ['<', '<=', '>', '>=', '===', '!==', '==', '!='];
const MATH1 = ['floor', 'ceil', 'trunc', 'abs'];

/** A random eval: its source, and the widths of the ports it reads. */
class Generator {
  private lines: string[] = [];
  private vars: { name: string; mutable: boolean }[] = [];
  private loops = 0;
  private inLoop = 0;
  private count = 0;

  /** `whole`: the function takes its parameter whole, `(io)`, and reads `io.a`. */
  constructor(
    private rand: () => number,
    private inputs: string[],
    private whole: boolean,
  ) {}

  private pick<T>(xs: readonly T[]): T {
    return xs[Math.floor(this.rand() * xs.length)];
  }

  expr(depth: number): string {
    if (depth <= 0 || this.rand() < 0.25) return this.leaf();
    const r = this.rand();
    if (r < 0.35) return `(${this.expr(depth - 1)} ${this.pick(BINARY)} ${this.expr(depth - 1)})`;
    if (r < 0.5) return `(${this.expr(depth - 1)} ${this.pick(COMPARE)} ${this.expr(depth - 1)})`;
    if (r < 0.6)
      return `(${this.expr(depth - 1)} ? ${this.expr(depth - 1)} : ${this.expr(depth - 1)})`;
    if (r < 0.7)
      return `(${this.expr(depth - 1)} ${this.pick(['&&', '||', '??'])} ${this.expr(depth - 1)})`;
    if (r < 0.8) return `(${this.pick(['-', '~', '!', '+'])} ${this.expr(depth - 1)})`;
    if (r < 0.88) return `Math.${this.pick(MATH1)}(${this.expr(depth - 1)})`;
    if (r < 0.94)
      return `Math.${this.pick(['min', 'max', 'imul'])}(${this.expr(depth - 1)}, ${this.expr(depth - 1)})`;
    return `((${this.expr(depth - 1)}) >>> 0)`;
  }

  private leaf(): string {
    const r = this.rand();
    if (r < 0.45) {
      const input = this.pick(this.inputs);
      if (!this.whole) return input;
      return this.rand() < 0.5 ? `io.${input}` : `io['${input}']`;
    }
    if (r < 0.65 && this.vars.length) return this.pick(this.vars).name;
    if (r < 0.9) return this.pick(CONSTANTS);
    return this.pick(BIG);
  }

  private fresh(): string {
    return `v${this.count++}`;
  }

  /** Statements at one indent; each may nest. */
  block(depth: number, indent: string): void {
    const n = 1 + Math.floor(this.rand() * 3);
    for (let k = 0; k < n; k++) this.statement(depth, indent);
  }

  private statement(depth: number, indent: string): void {
    const r = this.rand();
    const mutable = this.vars.filter((v) => v.mutable);
    if (r < 0.3 || depth <= 0) {
      const isLet = this.rand() < 0.6;
      const name = this.fresh();
      this.lines.push(`${indent}${isLet ? 'let' : 'const'} ${name} = ${this.expr(2)};`);
      this.vars.push({ name, mutable: isLet });
    } else if (r < 0.5 && mutable.length) {
      const v = this.pick(mutable).name;
      const op = this.pick(['=', '+=', '-=', '&=', '|=', '^=', '*=']);
      this.lines.push(`${indent}${v} ${op} ${this.expr(2)};`);
    } else if (r < 0.7) {
      this.lines.push(`${indent}if (${this.expr(2)}) {`);
      this.scoped(() => this.block(depth - 1, `${indent}  `));
      if (this.rand() < 0.5) {
        this.lines.push(`${indent}} else {`);
        this.scoped(() => this.block(depth - 1, `${indent}  `));
      }
      this.lines.push(`${indent}}`);
    } else if (r < 0.8) {
      this.lines.push(`${indent}switch (${this.expr(1)} & 3) {`);
      for (const label of ['case 0:', 'case 1:', 'default:']) {
        this.lines.push(`${indent}  ${label} {`);
        this.scoped(() => this.block(depth - 1, `${indent}    `));
        this.lines.push(`${indent}    break;`, `${indent}  }`);
      }
      this.lines.push(`${indent}}`);
    } else if (r < 0.9 && this.loops < 2) {
      // A bound known when built is unrolled; one known only at run time stays a loop.
      const i = `i${this.loops++}`;
      const bound =
        this.rand() < 0.5 ? String(1 + Math.floor(this.rand() * 6)) : `(${this.leaf()} & 3)`;
      this.lines.push(`${indent}for (let ${i} = 0; ${i} < ${bound}; ${i}++) {`);
      this.inLoop++;
      this.scoped(() => {
        this.vars.push({ name: i, mutable: false });
        this.block(depth - 1, `${indent}  `);
      });
      this.inLoop--;
      this.lines.push(`${indent}}`);
    } else if (r < 0.92 && this.loops < 2 && this.vars.some((v) => v.mutable)) {
      // A loop with no declaration, as a minifier writes `while`. The shift is in
      // the update, so a `continue` in the body can't skip it: at most 8 turns.
      const counter = this.pick(this.vars.filter((x) => x.mutable));
      const v = counter.name;
      this.lines.push(`${indent}for (${v} = ${v} & 0xff; ${v}; ${v} >>>= 1) {`);
      // The body mustn't assign it, or the loop could run forever.
      counter.mutable = false;
      this.inLoop++;
      this.scoped(() => this.block(depth - 1, `${indent}  `));
      this.inLoop--;
      counter.mutable = true;
      this.lines.push(`${indent}}`);
    } else if (r < 0.95 && this.inLoop > 0) {
      this.lines.push(`${indent}if (${this.expr(1)}) ${this.pick(['break', 'continue'])};`);
    } else {
      this.lines.push(
        `${indent}if (${this.expr(1)}) return { out: ${this.expr(2)}, out2: ${this.expr(1)} };`,
      );
    }
  }

  private scoped(f: () => void): void {
    const before = this.vars.length;
    f();
    this.vars.length = before;
  }

  source(): string {
    this.block(3, '  ');
    const head = this.whole ? '(io) => {' : `({ ${this.inputs.join(', ')} }) => {`;
    // The result as a literal, or as an object built field by field.
    const result =
      this.rand() < 0.5
        ? [`  return { out: ${this.expr(3)}, out2: ${this.expr(2)} };`]
        : [
            '  const r = {};',
            `  r.out = ${this.expr(3)};`,
            `  r['out2'] = ${this.expr(2)};`,
            '  return r;',
          ];
    return [head, ...this.lines, ...result, '}'].join('\n');
  }
}

/** A port value of a width, leaning towards the edges where bugs live. */
function portValue(rand: () => number, width: number): number {
  const max = 2 ** width - 1;
  const r = rand();
  if (r < 0.15) return 0;
  if (r < 0.3) return max;
  if (r < 0.4) return 2 ** (width - 1);
  if (r < 0.5) return 1;
  return Math.floor(rand() * (max + 1));
}

/** The function as Vite's minifier (oxc, through rolldown) leaves it. */
function minified(src: string): string {
  const { code } = minifySync('case.js', `export const f = ${src};`, {
    compress: true,
    mangle: true,
  });
  const body = code
    .trim()
    .replace(/^export const f=/, '')
    .replace(/;$/, '');
  return body;
}

/**
 * Translate `src` and run it on each of `values` against JavaScript. True,
 * or why the translator refuses it; a different answer fails the test.
 */
function agrees(
  src: string,
  spec: Omit<Parameters<typeof translate>[0], 'fn'>,
  values: Record<string, number>[],
  label: string,
): true | string {
  const fn = new Function(`return (${src})`)() as BehaviorFn;
  let t: ReturnType<typeof translate>;
  try {
    t = translate({ ...spec, fn });
  } catch (e) {
    if (e instanceof Untranslatable) return e.message;
    throw new Error(`${label} threw while translating:\n${src}\n${e}`);
  }
  const mem = new WebAssembly.Memory({ initial: 1 });
  const module = new WebAssembly.Module(buildModule([], [{ ...t.func, exportName: 'f' }], 1));
  const f = new WebAssembly.Instance(module, { env: { mem } }).exports.f as (
    ...xs: number[]
  ) => number[];
  for (const v of values) {
    const want = fn(v) as Record<string, unknown>;
    const got = f(...t.params.map((p) => v[p.name]));
    for (const [i, out] of spec.outputNames.entries()) {
      if ((Number(want[out]) | 0) !== (got[i] | 0)) {
        expect.fail(
          `${label}, ${out}: JavaScript ${String(want[out])}, WebAssembly ${got[i] | 0}\n` +
            `inputs ${JSON.stringify(v)}\n${src}`,
        );
      }
    }
  }
  return true;
}

describe('translator against JavaScript on generated code', () => {
  it(
    `${CASES} random evals give the same bits as JavaScript`,
    () => {
      const rand = mulberry32(SEED);
      let translated = 0;
      for (let n = 0; n < CASES; n++) {
        const inputs = ['a', 'b', 'c'];
        const widths = inputs.map(() => [1, 4, 8, 16, 31, 32][Math.floor(rand() * 6)]);
        const src = new Generator(rand, inputs, rand() < 0.3).source();
        const spec = {
          role: 'eval' as const,
          inputNames: inputs,
          inputWidths: Object.fromEntries(inputs.map((x, k) => [x, widths[k]])),
          args: {},
          scalarState: [],
          memoryState: [],
          outputNames: ['out', 'out2'],
        };
        const values = Array.from({ length: INPUTS_PER_CASE }, () =>
          Object.fromEntries(inputs.map((x, i) => [x, portValue(rand, widths[i])])),
        );
        if (agrees(src, spec, values, `case ${n}`) !== true) continue;
        translated++;
        // The same code as a page's bundle ships it: what the sandbox gets for a circuit built there.
        const small = minified(src);
        const why = agrees(small, spec, values, `case ${n}, minified`);
        if (why !== true)
          expect.fail(`case ${n} translates, but not once minified (${why}):\n${small}`);
      }
      // Most generated code is inside the subset; a drop here means the generator drifted.
      expect(translated / CASES).toBeGreaterThan(0.5);
    },
    Math.max(120_000, CASES * 20),
  );
});

describe('the standard parts, as a page bundle ships them', () => {
  // A circuit built on a page reaches the sandbox as minified source.
  const lib = getStdLibrary();
  for (const [name, behavior] of lib.behaviors) {
    const component = lib.definitions.resolveCircuit(name);
    for (const [role, fn] of [
      ['eval', behavior.evalFn],
      ['onTick', behavior.onTickFn],
    ] as const) {
      if (!fn || String(fn) === '() => ({})') continue;
      const spec = {
        role,
        inputNames: behavior.inputNames,
        args: { width: 8 },
        scalarState: (component?.state ?? [])
          .filter((b) => b.stateType.kind !== 'memory')
          .map((b) => b.name),
        memoryState: (component?.state ?? [])
          .filter((b) => b.stateType.kind === 'memory')
          .map((b) => ({ name: b.name, depth: 256, width: 8, bytes: 8 as const })),
        outputNames: behavior.outputNames,
      };
      const translates = (f: BehaviorFn) => {
        try {
          translate({ ...spec, fn: f });
          return true;
        } catch (e) {
          if (e instanceof Untranslatable) return e.message;
          throw e;
        }
      };
      if (translates(fn) !== true) continue;
      it(`${name} ${role}`, () => {
        const small = new Function(`return (${minified(String(fn))})`)() as BehaviorFn;
        expect(translates(small)).toBe(true);
      });
    }
  }
});
