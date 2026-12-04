---
"@cueframe/api-contract": minor
"@cueframe/sdk": minor
"cueframe": patch
---

Media `attribution` now carries `author` (the creator credit, or null), and `attribution.provider` accepts `cueframe-pack` for built-in catalog sounds and music. The SDK's media response types and validators accept both. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
