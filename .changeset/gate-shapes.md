---
'@simten/react': minor
---

Draw the eight simple gates (And, Or, Not, Nand, Nor, Xor, Xnor, Buffer) as their schematic shapes, with the gate's name inside, so NAND or NOT is told apart by name rather than by a bubble. Gate pins sit just outside the shape like a boxed part's, and their names use the same size and colour.

After layout, a part fed by a single wire is nudged up or down so that wire runs level, so chains like NAND to NOT to a lamp line up end to end. Every wire into a part turns at its own point, so two of them never share a vertical run and look joined, and wires within a few pixels of level draw level instead of with a small jog.
