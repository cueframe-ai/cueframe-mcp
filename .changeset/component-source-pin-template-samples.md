---
"@cueframe/api-contract": minor
"@cueframe/sdk": minor
"cueframe": patch
---

updateComponent's response now carries `sourceVersionId`, the exact immutable source pin of the updated component, and the SDK's component update response model and validator include it. applyTemplate's description says that a builtin insertion binds each unset media parameter that has a pinned sample to that sample. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
