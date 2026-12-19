---
'@simten/core': minor
---

Removes `Eth_FrameInput`, `Eth_FrameParser` and `Eth_CRC32` from the standard library. Nothing on simten.dev used them, and they kept their registers inside a `Map` in a way the compiled engine can't run. `Eth_ProtocolDecoder` and `Eth_AddrClassifier` stay.
