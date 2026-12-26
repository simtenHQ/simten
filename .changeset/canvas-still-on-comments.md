---
'@simten/react': patch
---

The canvas no longer jumps when an edit leaves the circuit's nodes, pins and wires as they were, such as typing a comment: it keeps every position instead of laying the circuit out again. When it does lay out again, nodes wait where they are for the new layout rather than flashing to a quick one first. `autoLayout` is deprecated and has no effect, since a change to nodes, pins or wires is always laid out again.
