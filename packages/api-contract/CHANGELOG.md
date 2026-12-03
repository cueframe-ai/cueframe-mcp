# @cueframe/api-contract

## 11.0.1

### Patch Changes

- 169a191: Revert the keyframe `ease` narrowing released in @cueframe/api-contract 11.0.0. Keyframe `ease` accepts any string again, matching the API that is served today, and the API key `name` length limit is described again. The contract and generated SDK return to the content of @cueframe/api-contract 10.0.0.

## 11.0.0

### Major Changes

- 4b48967: Breaking: keyframe `ease` (clip.setKeyframes, patch tweens and `TimelineClip.tweens`) accepts only the named easings or a `custom(M0,0 Cx1,y1 x2,y2 1,1)` curve instead of any string. The contract is synced from the private API with kernel 0.10.7-staging-20261203051850. The API key `name` length limit is no longer described in the contract, because the synced API does not yet declare it.

## 10.0.0

### Major Changes

- b39affa: Breaking: API key creation names are limited to 32 characters in the public contract. The SDK's generated Zod validators now reject longer names locally, matching the existing server limit. The contract is synced from the private API with kernel 0.10.2, whose embedded components and scene schema are unchanged from 0.10.0.

## 9.0.0

### Major Changes

- 957c25c: Sync the contract against released kernel 0.10.0. Each `setCaptionStyle` style field now also accepts `null`, which clears that field. Captions gain `lingerMs`, which sets how long a caption page stays after its last word (0 to 2000 ms). The caption plate and the bounded caption style fields are now documented.

## 8.0.1

### Patch Changes

- e4015c4: Record the merged private commit `3943f0e1e` as the contract's source. 8.0.0 named `885f60b6e`, a pull request head that was squashed before merging, so private builds could not prove the contract came from their own history. The API document, scene schema and scene examples are byte-identical to 8.0.0.

## 8.0.0

### Major Changes

- 351ba96: Describe the render status stream body as the raw `text/event-stream` string again (sync with private 885f60b6e). The per-event `progress`, `complete` and `error` schema moves to the `x-sse-events` extension on that response. `renders.streamRender()` returns `Promise<string>` again, and the `StreamRender200` type is removed. For parsed events, use `iterRenderEvents()`.

  The same sync removes `getReviewPacket` (`GET /v1/review/{id}`) and `recordReviewDecision` (`POST /v1/review/{id}/decision`), with their `ReviewPacketResponse` and `ReviewDecisionResponse` types. A signed-in organization member now decides a hosted review gate on the console review page; API credentials cannot answer one.

## 7.0.4

### Patch Changes

- 22df810: Document the 409 conflict response on DELETE /v1/briefs/{id} (sync with private main).

## 7.0.3

### Patch Changes

- ab47317: Sync the public OpenAPI projection with private main (ccd3894df): API boundary error shapes and validation details.
