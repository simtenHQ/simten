---
'@simten/react': minor
---

React Flow's stylesheet now comes from `@simten/react/styles.css` in its own cascade layer under the utilities, instead of being imported from JavaScript. Apps that build the canvas with their own Tailwind should add it themselves:

```css
@layer theme, base, xyflow, components, utilities;
@import "tailwindcss";
@import "@xyflow/react/dist/style.css" layer(xyflow);
```

The stylesheet's scoped resets moved into the base layer, so they no longer override border and padding utilities in an embed. Pins keep their small dot and are coloured by their value.

Switches and lamps drop their ON/OFF caption, since the toggle and lamp already show it. A part that opens is titled by its component with its name under it, and has an open button that shows on hover, on selection and always on touch screens. Double-clicking still opens it. Circuits are framed a little tighter.
