---
'@simten/react': minor
---

`AddNodeButton` draws each circuit in its menu as the node it becomes. In the `toolbar` of a `CircuitCanvas` with `onDropPart`, those drawings can be dragged out onto the canvas, with a mouse or a finger, and `onDropPart` gets the circuit and the point it was let go at, in the coordinates `placements` uses; the menu fades while a part is carried and closes after. `DraggablePart` and `usePartDrag` make any element a draggable part, and `NodePicture` draws a circuit as its node off any canvas. `@simten/react/code-editor` has `useAddNode`, the hook behind `AddNodeButton`, to add a node to the editor's code from anywhere.
