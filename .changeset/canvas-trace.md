---
'@simten/react': minor
---

Trace signals on the canvas. Hovering a wire lights every wire driven from the same pin and shows its value, a bus in hex and decimal. Clicking a part lights everything that feeds it, back to the inputs, and fades the rest; clicking the empty canvas or pressing Escape clears it.

`CircuitCanvas` takes an `onPartClick` callback, called with the clicked part's label, so a page can point at where the part is declared. The game uses it to select the part's line in the editor.
