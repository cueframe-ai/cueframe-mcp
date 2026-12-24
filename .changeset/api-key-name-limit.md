---
"@cueframe/api-contract": patch
"@cueframe/sdk": patch
"cueframe": patch
---

The API key `name` length limit is no longer described in the contract, because the API does not declare it. The SDK's API key create validator no longer checks it. Keyframe `ease`, brand kit fonts and media `attribution` keep their published v1 shapes. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
