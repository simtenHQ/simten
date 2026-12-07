---
'@simten/react': minor
---

`CircuitCanvas` takes `onPartOpen`, called whenever a part's insides open in the drill-down, with its component, how deep it is, whether the standard library has a component of that name, and whether it's the gate-level build of a primitive. The canvas sends nothing anywhere itself; it's there for a page that wants to know which parts people look inside.
