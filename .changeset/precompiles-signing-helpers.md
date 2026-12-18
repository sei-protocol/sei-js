---
'@sei-js/precompiles': minor
---

Add signing helpers for Sei's two addresses: `toAssociateArgs`, then `recoverMessageAddresses`, `recoverTypedDataAddresses` and `publicKeyToSeiAddress` for viem, and `recoverAddresses` and `computeSeiAddress` for ethers.

Every Sei account has an EVM address and a Sei address (`sei1…`) derived from the same public key, and neither can be computed from the other. The recovery helpers take the arguments viem's `recoverMessageAddress` and `recoverTypedDataAddress` and ethers' `recoverAddress` take, and return the signer's Sei address and public key alongside its EVM address, without a request to a node. `publicKeyToSeiAddress` and `computeSeiAddress` give the Sei address of a key directly.

`toAssociateArgs` turns a `personal_sign` signature into the arguments for the Address precompile's `associate`, which links the signer's two addresses whoever submits it, so a relayer can link an account that has no gas. The precompile hashes `customMessage` as it is and adds 27 to `v` itself, so `customMessage` has to be the EIP-191 prefixed message with its length in UTF-8 bytes, and `v` the recovery bit. A wrong `customMessage` doesn't revert: the precompile links some other key's addresses instead. `toAssociateArgs` builds both and moves a high `s` into the lower half of the curve order. It refuses signatures longer than 65 bytes, as most smart account signatures are, and messages with an unpaired surrogate, which libraries encode to different bytes. Since a smart account can also return an owner's 65-byte signature over a hash of its own, simulate the call and check the address it will link before sending. It needs no library, so the package root and the `viem` and `ethers` entrypoints all export the same function.

No dependency or peer range changes. The `ethers` entrypoint still loads without viem installed, and the `viem` entrypoint without ethers.
