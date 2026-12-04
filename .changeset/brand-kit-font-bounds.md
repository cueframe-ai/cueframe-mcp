---
"@cueframe/api-contract": major
"@cueframe/sdk": minor
"cueframe": patch
---

Breaking: a brand kit's `headingFont` and `bodyFont` (createBrandKit) take an integer `fontWeight` from 1 to 1000 and a `fontFamily` of at most 255 characters, matching what the API already refuses with 400 `validation_error`. The SDK's brand kit request validators apply the same bounds. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
