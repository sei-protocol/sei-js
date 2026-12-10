---
'@sei-js/precompiles': patch
---

Stop pointing readers of the log walk at `sei_getLogs`. The README and the `streamLogsInRange` docs said it returns the logs Sei synthesises for CosmWasm and pointer activity, which `eth_getLogs` leaves out, but sei-chain v6.7 removed it.
