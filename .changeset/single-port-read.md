---
'@simten/core': patch
'@simten/sandbox': patch
---

Reading a value every tick is much faster. `get()` and `read()` used to build a map of every port in the circuit to return one number; now they read just that port. On the compiled engine, a loop of `tick()` and `get()` runs 6× to 46× faster depending on the circuit, and the sandbox's `sample` and `scan` get the same speedup. Values are unchanged: a test checks every port of every bundled example, on both engines, after every tick.
