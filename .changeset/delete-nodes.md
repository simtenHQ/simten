---
'@simten/react': minor
---

`CircuitCanvas` takes `onDeleteNode` and `canDeleteNode`: a node tapped, then the Delete button above it, or selected and Delete or Backspace pressed, is reported by name, and the other nodes are pinned where they are. `@simten/react/code-editor` has `removeNode`, which takes a node out of a circuit's source with its wires: its entry in `nodes`, its name in `connect`'s destructuring, every wire from it, and it as a target of wires into it. A node's trace clears when the node goes.
