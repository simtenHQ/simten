---
'@simten/core': patch
'@simten/react': minor
---

A wire from a wider output into a narrower input now says what's wrong and what to do, the same way wherever it's caught: "b.out is 4 bits wide, but ha.b takes 1. Wire it a single bit." (`tooWide` in `@simten/core/internal`). `insertWire` takes an optional `widthOf` and refuses such a wire before it reaches the code, and `portWidths(circuit)` from `@simten/react` makes one from a compiled circuit.
