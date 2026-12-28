---
'@simten/react': minor
---

A circuit with ports is drawn from the inside, with a switch or number input on each input port and a lamp or display on each output, instead of as one box between them. It can be wired and edited like a circuit without ports: a wire drawn to a port's pin is reported as the circuit's own port (`node: ''`), and a port's switch or lamp can't be deleted. Every port is drawn, used or not. A primitive is still drawn as one box. `insertWire` and `removeWire` read and write ports destructured in `connect`, as in `({ inputs: { a }, outputs: { result } }) => [a.to(x.a), x.out.to(result)]`, adding a port the pattern lacks.
