---
'@simten/core': patch
---

`NIC_FIFO` keeps its queues as two memories, `tx` and `rx`, and its pointers as state fields (`txCount`, `drainPtr`, `draining`, `rxWp`, `rxRp`, `rxCount`) instead of one map with registers at fixed addresses. Its ports and behaviour are unchanged, apart from each queue now wrapping at 4096 words instead of the receive queue overrunning the registers.
