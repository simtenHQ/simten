# 0011. Circuits compile to WebAssembly; eval and onTick are a restricted language

**Status:** Accepted. Amends 0001 and 0006. Rollout steps 1 to 3 are done.

## Context

The interpreter spends most of its time on overhead, not logic. Profiling the RV32I computer: 39% building and reading the objects each `eval` takes and returns, 32% in the event queue, 9.5% in the CPU's own logic. It runs 23k ticks a second, the NES draws one frame every 7 to 9 seconds, and anything CPU-sized is too slow to run real programs on.

A spike compiled the same `NumericCircuit` to one WebAssembly module, in the browser or Node, by translating each part's `eval` and `onTick` from its source. Measured in Node, against the interpreter, with every port value identical on every tick:

| Circuit | Interpreter | Compiled | Compile time |
|---|---|---|---|
| RV32I computer | 23k ticks/s | 2.75M (120x) | 17 ms |
| 6502 computer | 47k | 3.0M (64x) | 26 ms |
| NES (one tick is one PPU dot) | 12k | 920k (74x) | 63 ms |
| 8-bit CPU from wide parts | 77k | 8 to 10M (about 110x) | 4 ms |
| 3,680 one-bit gates and flip-flops | 1.9k | 63k (33x) | 69 ms |

RV32I matches CXXRTL (2.9 MHz). The NES is about 4x behind CXXRTL run as one model. Generating JavaScript instead of WebAssembly was measured too: 10 to 25x, and no faster than the interpreter on the 3,680-gate circuit, where V8 declines to optimise a function that large.

## Decision

- **Circuits compile to WebAssembly.** Elaboration and the `NumericCircuit` are unchanged; only running a tick changes. Parts run once each in dependency order, and a loop of parts repeats until it settles. Every port keeps its slot in the same `Uint32Array`, which lives in WebAssembly memory, so the canvas, drill-down, live values and history read exactly what they read today. Memories are stored at their width when every write provably fits it, and at 8 bytes a word otherwise.
- **`eval` and `onTick` are a restricted subset of JavaScript:** numbers, arithmetic, bitwise operators, comparisons, `if`, `switch`, loops, local variables, constant arrays and objects, `Math` functions, and reading and writing memory. They follow JavaScript's number semantics exactly. Anything else (strings, calling functions, `Map` methods) is an error with the reason and the line, not a slower path. Code outside `eval` and `onTick` is unrestricted: it runs once, when the circuit is built, so npm packages and generated tables still work.
- **One checker.** The translator is the only definition of the subset. It runs when a circuit is built (the guarantee, everywhere: browser, Node, MCP, CLI), and the editor runs it on the source as you type and underlines what can't compile. The docs page listing the subset is generated from the same list.
- **Text and screen parts become memories.** `Console`, `UART_TX` and `PaletteDisplay` keep their contents in memory state, which the canvas decodes, instead of strings. They are the only bundled parts that use strings; every other `eval` and `onTick` in the bundled examples (118 of 121) translates today.
- **It runs where simulation runs now:** in the sandbox. WebAssembly can only do arithmetic on its own memory, so this narrows what user code can do per tick. The sandbox's security policy already allows compiling it.
- **The interpreter's run loop goes,** once the compiled engine has passed the checks below in CI for a while. Until then it is the oracle the compiled engine is tested against.

## Correctness

- Each translated part is checked against its own JavaScript `eval` on random inputs and parameters.
- During the move, every example, standard part and game level runs on both engines in CI and must match on every tick.
- After it, the conformance suites (RISC-V arch-test, Tom Harte's 6502 tests, nestest) and the Verilog differential test run on the compiled engine.

## Rollout

1. The compiled engine in core behind `SimulatorEngine`, opt-in, with the side-by-side tests. Snapshot and restore, `getState`, `setNode` and reset as the interpreter has them; snapshots copy only the 4 KB memory pages written since the last one, so per-frame history stays cheap. (#657, with fixes in #658, #659, #664.)
2. The translator covers every standard and Verilog-import part: loops with known bounds unrolled, a parameter taken whole, objects built field by field. A fuzzer checks it against JavaScript. (#662, #663, #665.)
3. `Console`, `UART_TX` and `PaletteDisplay` on memory state, each with a `view` for what the canvas shows. The fallback removed, and compiled the default in core and the sandbox, with `engine: 'interpreter'` as the off switch.
4. Deploy the sandbox. The module compiles in milliseconds, so the sandbox compiles before it runs; there is no interpreter warm-up to hand over from.
5. The checker as editor diagnostics, and a docs page for the subset generated from the translator.
6. Delete the interpreter's run loop, once the compiled engine has been the default for a while. The game's level map runs on it while the page renders on the server, a Cloudflare Worker, which can't compile WebAssembly at run time; that needs another way first.

Each step can be deployed and rolled back on its own.

## Rejected

- **Falling back to the interpreter for parts that don't translate.** It keeps arbitrary JavaScript running every tick, two execution paths, and a class of parts that are silently slow.
- **Hand-written fast versions of the standard parts.** Removed once already (`38afcd59`) after they drifted from the `eval`s they copied.
- **Generated JavaScript.** Measured at a quarter to an eighth of the speed, and it falls back to interpreter speed on large circuits.
- **CXXRTL or Verilator for the editor.** A toolchain, a server and minutes per build, and the design is compiled away, so there is no drill-down. CXXRTL stays for the full-speed NES demo.
- **An ESLint rule or TypeScript types for the subset.** A second definition of it, which would drift from the translator.

## What would change it

Users needing strings or function calls inside `eval` would bring back a fallback, or a way to call helpers the translator can inline. Large gate-level designs that are too slow would justify an optimisation pass over the translated code.
