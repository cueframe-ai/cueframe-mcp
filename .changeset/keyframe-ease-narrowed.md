---
"@cueframe/api-contract": major
"@cueframe/sdk": minor
"cueframe": patch
---

Breaking: keyframe `ease` (clip.setKeyframes, patch tweens and `TimelineClip.tweens`) accepts only the named easings or a `custom(M0,0 Cx1,y1 x2,y2 1,1)` curve instead of any string. The contract is synced from the private API with kernel 0.10.7-staging-20261203051850. The API key `name` length limit is no longer described in the contract, because the synced API does not yet declare it.
