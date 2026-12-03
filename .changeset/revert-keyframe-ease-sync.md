---
"@cueframe/api-contract": patch
"@cueframe/sdk": patch
"cueframe": patch
---

Revert the keyframe `ease` narrowing released in @cueframe/api-contract 11.0.0. Keyframe `ease` accepts any string again, matching the API that is served today, and the API key `name` length limit is described again. The contract and generated SDK return to the content of @cueframe/api-contract 10.0.0.
