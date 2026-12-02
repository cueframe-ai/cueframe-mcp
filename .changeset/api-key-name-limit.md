---
"@cueframe/api-contract": major
"@cueframe/sdk": minor
"cueframe": patch
---

Breaking: API key creation names are limited to 32 characters in the public contract. The SDK's generated Zod validators now reject longer names locally, matching the existing server limit. The contract is synced from the private API with kernel 0.10.2, whose embedded components and scene schema are unchanged from 0.10.0.
