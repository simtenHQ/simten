---
'@simten/react': minor
---

`CircuitCanvas` takes `placements` and `onPlacementsChange`, so parts people drag stay where they were put. Placements are positions by node label (or id), like `layout`, and win over the layout engine even under `autoLayout`, so an edit still lays out every part nobody moved. The canvas reports them when a drag ends and shows a "Reset layout" button while any part is placed. Storing them is up to the page.

`useSimulation` keeps input values across a recompile: switches and inputs that the new circuit still has, at the same width, stay where they were instead of going back to `initialInputs`.
