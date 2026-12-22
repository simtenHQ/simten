---
'@simten/react': minor
---

`@simten/react/code-editor` has `insertWire(source, from, to)` and `removeWire(source, from, to)`, which add or take out a `.to(…)` wire in a circuit's `connect` as text edits, keeping the code's own layout and comments. A wire joins its source's existing `.to(…)` when there is one. An input that already has a wire is refused with a message, not replaced. `applySourceChange(editor, change)` applies any of these, or an `insertNode`, to a Monaco editor as one undo step. `NodeEdit` is now `TextEdit`, and the results share a `SourceChange` type.
