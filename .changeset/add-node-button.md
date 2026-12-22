---
'@simten/react': minor
---

`@simten/react/code-editor` has `AddNodeButton`, a "+ Add node" menu of circuits that adds a node to the circuit in a `CodeEditor` and destructures it in `connect`, ready to wire. ⌘Z undoes it. Under it is `insertNode(source, circuit)`, which does the same to a string and says why when it can't. `CircuitCanvas` takes a `toolbar` for its top-left corner, where the button sits beside the canvas's own controls.
