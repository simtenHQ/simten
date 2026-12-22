---
'@simten/react': minor
---

`CircuitCanvas` says node, not part, to match `nodes: {}` in a circuit. Its props `onPartClick`, `onPartOpen`, `openPart` and `onOpenPartChange` are now `onNodeClick`, `onNodeOpen`, `openNode` and `onOpenNodeChange`. The `OpenedPart` type is now `OpenedNode`, and its `component` field is `circuit`.
