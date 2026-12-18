---
'@simten/react': patch
---

Lay the canvas out again whenever a part, pin or wire changes, not only when parts are added or removed. A wire typed in after its parts used to take a stepped detour across the layout the parts had before they were wired. Dragged parts stay where they were put through every edit, on any canvas: one whose page keeps no placements keeps them itself while it is open.
