---
'@simten/core': minor
---

Circuits run on the compiled engine by default: each part's `eval` and `onTick` compile to WebAssembly, 50 to 200 times faster than before. Code that can't compile is a `CompileError` naming the part, the reason and the line, instead of running slowly. The subset is numbers, operators, `if`, `switch`, loops, local variables, constant arrays and objects, `Math`, and memory; a factory's variables have to be destructured from the eval's argument rather than read from the factory. `simulate(circuit, { engine: 'interpreter' })` runs the old engine, which takes any JavaScript.

`Console`, `UART_TX` and `PaletteDisplay` keep their contents in memory state. A part can now give a `view`: what the canvas shows of its state. `peripherals()` returns `Console` and `UART_TX` text as before, and a `PaletteDisplay` frame as a `Uint8Array` of colour indexes.
