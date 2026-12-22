---
'@simten/react': minor
'@simten/core': patch
---

`CircuitCanvas` says node, not part, to match `nodes: {}` in a circuit. Its props `onPartClick`, `onPartOpen`, `openPart` and `onOpenPartChange` are now `onNodeClick`, `onNodeOpen`, `openNode` and `onOpenNodeChange`. The `OpenedPart` type is now `OpenedNode`, and its `component` field is `circuit`. The compiled engine's error for a node it can't compile now starts "Can't compile a node:" (or "nodes"), where it said "part".
