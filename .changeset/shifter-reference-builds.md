---
'@simten/core': minor
---

`LeftShifter`, `RightShifter` and `SignedRightShifter` have gate-level reference builds, so opening one on the canvas shows a barrel shifter: one stage of multiplexers per bit of the shift amount, built for the node's own width, with a shift of the width or more clamped to the fill. Like the others they are display only and proven equal to the primitive by `made-of-equivalence.verify.ts`.
