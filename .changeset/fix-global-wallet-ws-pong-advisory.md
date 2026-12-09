---
'@sei-js/sei-global-wallet': patch
---

Move the scoped npm `ws` override to `8.23.1`, and verify consumers against `viem@2.58.10`.

The [Required consumer overrides](https://github.com/sei-protocol/sei-js/blob/main/packages/sei-global-wallet/README.md#required-consumer-overrides) npm blocks pinned `ws@8.21.0` under `viem`, which is inside the high-severity `GHSA-37g9-w4hg-h9qr` (CVSS 7.5): memory exhaustion through unbounded automatic pong responses in `ws` 8.0.0 through 8.22.2. Every Viem before 2.58.10, back to 2.7.12, pins an affected `ws` exactly. Viem 2.58.10, published on December 4, moved its own pin to `ws@8.23.1`, so the old override was holding current Viem on the affected release. The blocks now pin `ws@8.23.1`, which also covers every older Viem; if you copied the earlier blocks, update that entry. On Viem 2.58.10 the override changes nothing. Because it pins exactly, it would hold a later Viem that pins a newer `ws` back on `8.23.1`, so raise or drop it when you upgrade to one.

The consumer verifier's full consumers now install `viem@2.58.10`, because Bun cannot scope the `ws` override and every earlier Viem leaves the Bun consumer on an affected `ws`. The [Optional peer versions](https://github.com/sei-protocol/sei-js/blob/main/packages/sei-global-wallet/README.md#optional-peer-versions) table lists it as the verified version.

No published dependency or peer range changes.
