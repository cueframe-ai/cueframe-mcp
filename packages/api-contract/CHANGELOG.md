# @cueframe/api-contract

## 11.3.0

### Minor Changes

- 2891796: Publishing a template (`POST /v1/templates`) documents a `409` conflict when an active library import has reserved the template's slug.

## 11.2.0

### Minor Changes

- 08b5478: Add the duplicate composition operation (`POST /v1/projects/{id}/compositions/duplicate`) to the API contract and generated clients. It copies a composition as an independent sibling in the same project, with the same format, tracks, captions, cards and scenes.

### Patch Changes

- 08b5478: Document the `402` payment-required response and `x-payment-info` price for the duplicate composition operation (`POST /v1/projects/{id}/compositions/duplicate`).
- 08b5478: Describe the linear gain scale of a clip's `volume` in the composition schema, matching `@cueframe/kernel` 0.12.0.

## 11.1.0

### Minor Changes

- 3480275: Update the API contract and generated clients for caption staleness, dialogue-track identity and generation metadata, clip visual fade-out, and color key controls. Preserve failed-media search coverage and existing operations. Use the published kernel 0.11.0 for contract schema validation.
- 789e8e0: updateComponent's response now carries `sourceVersionId`, the exact immutable source pin of the updated component, and the SDK's component update response model and validator include it. applyTemplate's description says that a builtin insertion binds each unset media parameter that has a pinned sample to that sample. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
- be74404: Edited projects can be exported to Final Cut Pro and Premiere Pro from the web editor and the CLI. `clipSuggestionId` is optional on the FCPXML and Premiere export routes. Without it, the saved timeline is exported. Export responses list `omitted` items the format cannot carry, such as title cards. `cueframe export fcpxml|premiere` no longer needs `--suggestion`. With `--wait`, it unpacks the zip next to the download, rewrites the media links to absolute `file://` URLs and prints anything that was left out. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.

### Patch Changes

- 7c5befd: The API key `name` length limit is no longer described in the contract, because the API does not declare it. The SDK's API key create validator no longer checks it. Keyframe `ease`, brand kit fonts and media `attribution` keep their published v1 shapes. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
- eb6110f: The contract manifest's source provenance now names the landed API commit that the contract was synced from. The OpenAPI document, scene schema and examples are byte-identical.
- f8df05e: The contract manifest's source provenance now names the merged API commit the contract was synced from. The OpenAPI document, scene schema and examples are byte-identical.
- 60fb0ff: Footage search coverage can list `failedMedia`: each clip that failed to index, with its reason, so a search says which clips it could not cover.
- 64d458f: The videoClip export route has its own `VideoClipExportCreateRequest` body, which still requires `clipSuggestionId`. Only the FCPXML and Premiere routes accept a body without it.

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
