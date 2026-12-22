---
'@simten/react': minor
---

`CircuitCanvas` takes `onWire` and `onUnwire`. With them, wires can be drawn by dragging from an output pin to an input pin or by tapping one then the other, and deleted by tapping a wire then its ×, or with the Delete key. Return false from either when the change wasn't made. When it was, every node is pinned, so the layout doesn't move under the pointer. Only for a circuit drawn whole, one without ports of its own. The canvas's layout reset is now a "Tidy" button rather than an arrow icon that read as Undo. `@simten/react/code-editor` adds `useSourceEdits(editor)`, which applies an `insertNode`, `insertWire` or `removeWire` to a `CodeEditor` and keeps the reason when one can't be made, and `EditProblem` to show it. `insertWire` now names the wire already driving an input it refuses. `WireEnd` is exported from both entries.
