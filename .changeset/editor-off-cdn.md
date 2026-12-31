---
'@simten/react': minor
---

Type acquisition loads the TypeScript compiler only when the code imports a package. `useSourceEdits`, `useAddNode` and `AddNodeButton` take an optional `{ source, setSource }` to change when there's no editor, so canvas edits and Add node still work if Monaco fails to load.
