---
'@simten/react': minor
---

A circuit with ports is drawn from the inside, with a switch or number input on each input port and a lamp or display on each output, instead of as one box between them. A primitive is still drawn as one box. Every port is drawn, used or not, and a circuit with ports and nothing inside yet can be opened.

The canvas edits the same way wherever a circuit is shown: at the top level, and inside any circuit the page's code defines when it's opened in the drill-down. A wire on a port's pin is reported as the circuit's own port (`node: ''`), and a port's switch or lamp can't be deleted. `onWire`, `onUnwire`, `onDeleteNode`, `canDeleteNode`, `onNodeClick` and `onPlacementsChange` get the circuit the change was made in as a last argument (`EditAt`), and `toolbar` can be a function of it. A library circuit opens read-only, and so does one `canEdit` returns false for; the drill-down's trail says which. `placementsInside` keeps node positions inside opened circuits, by circuit. `onDropPart` gets the circuit dropped into and returns the new node's name, and the canvas places it there with the other nodes pinned. `onCircuitShown` reports the circuit on show.

`insertWire` and `removeWire` read and write ports destructured in `connect`, as in `({ inputs: { a }, outputs: { result } }) => [a.to(x.a), x.out.to(result)]`, adding a port the pattern lacks. `placeableCircuits` lists a source's circuits that can be added inside another, for `AddNodeButton`'s menu, whose `useAddNode().add` now takes an `into`.
