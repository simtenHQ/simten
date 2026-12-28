---
'@simten/react': minor
'@simten/sandbox': patch
---

Inside an opened circuit, its inputs are switches showing what comes in from outside. Flipping one runs that circuit on its own, in a second session started from the values its inputs had, and later flips go to it; the page's simulation doesn't change. Leaving the circuit puts it back on the live values. Registers in a circuit running on its own start from reset. A primitive's gate-level reference build runs the same way, following the primitive's inputs until one is flipped. `SimulationState` has `compiled`, the compile the session runs.

The sandbox opens a circuit by name that the code only uses, such as one from the standard library, as well as the ones it defines.
