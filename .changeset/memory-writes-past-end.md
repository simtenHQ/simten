---
'@simten/core': patch
---

A memory write past the memory's last word is now dropped, as Verilog drops a write outside an array, instead of growing the memory. A memory sized by its component's options, such as `DualPortRAM({ addressWidth: 13 })`, now gets that size even when the same circuit has another size of the same component.
