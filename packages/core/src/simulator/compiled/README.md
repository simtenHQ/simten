# The compiled engine

Runs a circuit as one WebAssembly module instead of calling each part's JavaScript. Decision 0011 has the why; this is the how.

## From circuit to module

1. `compileForSimulation` turns the flat circuit into a `NumericCircuit`, as it does for the interpreter: every port a slot in one `Uint32Array`.
2. `CompiledSimulatorEngine.compile` plans each node: which state is scalar, which is memory, where each lives.
3. `translate` turns each part's `eval` and `onTick` into a WebAssembly function, from the function's source text. Parts of the same type and arguments share one.
4. The engine orders the evals by what reads what (strongly connected groups, dependencies first) and inlines them into one `settle` function. A group that loops repeats until nothing changes. `tick` calls every `onTick`.
5. `buildModule` in `wasm.ts` encodes it all. No toolchain, no `eval`.

## Memory layout

One WebAssembly memory:

```
[ port values, u32 each ][ scalar state, f64 each ][ runtime args, f64 each ]
[ one dirty byte per 4 KB page ][ memories, each page-aligned ]
```

Port values are the same slots the interpreter uses, so the canvas, history and drill-down read them unchanged. A memory is stored at its width (1, 2 or 4 bytes a word) when every write provably fits, and at 8 bytes a word otherwise. A write marks its page dirty, so a snapshot copies only the pages that changed.

## The translator

`translate.ts` parses the function with acorn and binds its parameter. The rest is in `translate/`, one layer per file, each extending the one before:

| File | Does |
|---|---|
| `types.ts` | Values, bindings, the spec in and the result out |
| `fold.ts` | Constant folding, and how many bits a value can need |
| `base.ts` | Locals, scopes, converting between f64, i32, u32 and bool |
| `expressions.ts` | Operators, comparisons, `&&` `\|\|` `??`, `?:`, names, `Math` |
| `memory.ts` | Memory reads and writes: bounds, width, dirty pages |
| `objects.ts` | Constant arrays and objects, `.map`, an element picked at run time |
| `statements.ts` | Declarations, `if`, `switch`, loops, assignment, `return` |

Everything is decided when the circuit is built. A `for` loop whose bounds are known then is unrolled, as synthesis unrolls a Verilog `for`, so names built from its counter (`` `bit${i}` ``) are constants. A parameter taken whole, `(io) =>`, has its inputs, state and memories bound up front, and any other field it reads is an argument. An object declared from a literal can gain fields outside branches, and be returned. The translator reports which inputs the code reads, and the engine orders parts by those.

The rule throughout: JavaScript's semantics exactly, or `Untranslatable`. A value is an f64 unless JavaScript itself makes it a 32-bit integer (a bitwise result, a comparison, a port). `w` on a value records that it is a non-negative integer below 2^w, which is what lets memories stay narrow. `u` records that its NaN stands for undefined.

A part that doesn't translate is a `CompileError`: each kind of part once, with the reason and the line. A loop known only at run time that turns more than ten million times in one call is an error too, rather than a hung tab. The interpreter (`engine: 'interpreter'`) still runs anything; it is the reference the tests compare against, and the off switch.

## Tests

`__tests__/compiled-engine.test.ts` holds them all:

- every example on both engines, every port and all state compared after every tick;
- each standard part's translated eval against its own JavaScript, on random inputs;
- each standard and Verilog-import part placed in a circuit, with an input left off too, ticked when it has state;
- `translate-fuzz.test.ts`: random code within the subset, translated and run against JavaScript;
- snapshot, restore, reset and `setNode`;
- the JavaScript details that have broken before, one test each.
