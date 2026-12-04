---
'@simten/react': minor
---

Lay circuits out with ELK. Inputs run down the left and outputs down the right, each in the order they were declared, and every wire is routed at right angles in a track of its own. The layout runs on the parts as drawn, so wires end exactly on their pins. ELK loads on first use, while the sandbox compiles, and a canvas appears once it is laid out rather than moving after. A part someone drags takes its wires back to stepped paths, and Fit view now frames the wires as well as the parts.

`elkjs` is a new dependency. A canvas given a fixed `layout` never loads it.
