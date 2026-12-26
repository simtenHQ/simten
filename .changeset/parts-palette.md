---
'@simten/react': minor
---

`CircuitCanvas` takes `parts`: circuits drawn down the canvas's left side as the nodes they become. Drag one onto the canvas, with a mouse or a finger, and `onAdd` gets the point it was let go at, in the coordinates `placements` uses; tap one and `onAdd` gets no point. `NodePicture` draws a circuit as its node off any canvas. `@simten/react/code-editor` has `useAddNode`, the hook behind `AddNodeButton`, to add a node to the editor's code from anywhere.
