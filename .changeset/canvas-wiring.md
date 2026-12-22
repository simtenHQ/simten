---
'@simten/react': minor
---

`CircuitCanvas` takes `onWire` and `onUnwire`. With them, wires can be drawn by dragging from an output pin to an input pin or by tapping one then the other, and deleted by tapping a wire then its ×, or with the Delete key. Every node is pinned first, so the layout doesn't move under the pointer. An input that already has a wire can't take another. Only for a circuit drawn whole, one without ports of its own. `@simten/react/code-editor` adds `useSourceEdits(editor)`, which applies an `insertNode`, `insertWire` or `removeWire` to a `CodeEditor` and keeps the reason when one can't be made, and `EditProblem` to show it. `WireEnd` is exported from both entries.
