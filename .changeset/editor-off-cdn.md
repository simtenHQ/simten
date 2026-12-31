---
'@simten/react': minor
---

Type acquisition loads the TypeScript compiler only when the code imports a package. `useSourceEdits` takes an optional `{ source, setSource }` to change when there's no editor, so canvas edits still work if Monaco fails to load.
