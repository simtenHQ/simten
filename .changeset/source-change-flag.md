---
'@simten/react': minor
---

`@simten/react/code-editor` has `isApplyingSourceChange(editor)`: true inside the editor's change listeners while `applySourceChange` lands an edit, so a page can tell a change made from the canvas or a menu from one typed.
