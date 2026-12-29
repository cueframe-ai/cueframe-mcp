# cueframe

## 0.12.22

### Patch Changes

- 08b5478: Add the duplicate composition operation (`POST /v1/projects/{id}/compositions/duplicate`) to the API contract and generated clients. It copies a composition as an independent sibling in the same project, with the same format, tracks, captions, cards and scenes.
- 08b5478: Describe the linear gain scale of a clip's `volume` in the composition schema, matching `@cueframe/kernel` 0.12.0.

## 0.12.21

### Patch Changes

- e3d984b: Update the CLI's Better Auth dependency to 1.7.31.

## 0.12.20

### Patch Changes

- 7c5befd: The API key `name` length limit is no longer described in the contract, because the API does not declare it. The SDK's API key create validator no longer checks it. Keyframe `ease`, brand kit fonts and media `attribution` keep their published v1 shapes. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
- 3480275: Update the API contract and generated clients for caption staleness, dialogue-track identity and generation metadata, clip visual fade-out, and color key controls. Preserve failed-media search coverage and existing operations. Use the published kernel 0.11.0 for contract schema validation.
- 789e8e0: updateComponent's response now carries `sourceVersionId`, the exact immutable source pin of the updated component, and the SDK's component update response model and validator include it. applyTemplate's description says that a builtin insertion binds each unset media parameter that has a pinned sample to that sample. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
- be74404: Edited projects can be exported to Final Cut Pro and Premiere Pro from the web editor and the CLI. `clipSuggestionId` is optional on the FCPXML and Premiere export routes. Without it, the saved timeline is exported. Export responses list `omitted` items the format cannot carry, such as title cards. `cueframe export fcpxml|premiere` no longer needs `--suggestion`. With `--wait`, it unpacks the zip next to the download, rewrites the media links to absolute `file://` URLs and prints anything that was left out. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
- 60fb0ff: Footage search coverage can list `failedMedia`: each clip that failed to index, with its reason, so a search says which clips it could not cover.
- 64d458f: The videoClip export route has its own `VideoClipExportCreateRequest` body, which still requires `clipSuggestionId`. Only the FCPXML and Premiere routes accept a body without it.

## 0.12.19

### Patch Changes

- f46fc49: Describe upload processing without promising transcription when the server profile has it turned off.

## 0.12.18

### Patch Changes

- 8980b2b: The CLI can now upload several files or a whole folder in one command. `cueframe upload <paths...>` takes files and folders; a folder uploads the supported files directly inside it, in name order, and lists the files it skips with the reason. The next file uploads while earlier ones are still processing, one failed file does not stop the others, and the summary lists each file's result with a non-zero exit code if any failed. A single file behaves and reports as before; `--analyze` still takes a single file.

## 0.12.17

### Patch Changes

- 57ce0a8: Update the CLI's Better Auth dependency to 1.7.30.

## 0.12.16

### Patch Changes

- b76cf26: Update the CLI's development type definitions for Node.js. Nothing changes at run time.

## 0.12.15

### Patch Changes

- a5c7415: `cueframe install` now uses add-mcp 2.8.0 to detect installed agents and write their MCP server entry. Agents with TOML config files, such as Codex, are now read and written with smol-toml instead of @iarna/toml.

## 0.12.14

### Patch Changes

- 363375c: Update the CLI's Better Auth dependency to 1.7.23.

## 0.12.13

### Patch Changes

- 641d7f6: Build with tsup 9 and regenerate the SDK with orval 8.49. Request headers now merge case-insensitively, so a caller's `content-type` replaces the default `Content-Type` instead of being sent alongside it. Generated schemas also export their minimum-length constants.

## 0.12.12

### Patch Changes

- 1081af0: Skills now describe themselves the way users ask for them. A request to copy or remake a video routes to `cueframe-reference-video`, which says what done means: an editable project that matches the original, not the original placed whole. Brand-kit extraction no longer claims copy requests. Every description is at most 320 bytes, and process wording and internal test notes are gone from the skill files.

## 0.12.11

### Patch Changes

- 169a191: Revert the keyframe `ease` narrowing released in @cueframe/api-contract 11.0.0. Keyframe `ease` accepts any string again, matching the API that is served today, and the API key `name` length limit is described again. The contract and generated SDK return to the content of @cueframe/api-contract 10.0.0.

## 0.12.10

### Patch Changes

- 4b48967: Breaking: keyframe `ease` (clip.setKeyframes, patch tweens and `TimelineClip.tweens`) accepts only the named easings or a `custom(M0,0 Cx1,y1 x2,y2 1,1)` curve instead of any string. The contract is synced from the private API with kernel 0.10.7-staging-20261203051850. The API key `name` length limit is no longer described in the contract, because the synced API does not yet declare it.

## 0.12.9

### Patch Changes

- b39affa: Breaking: API key creation names are limited to 32 characters in the public contract. The SDK's generated Zod validators now reject longer names locally, matching the existing server limit. The contract is synced from the private API with kernel 0.10.2, whose embedded components and scene schema are unchanged from 0.10.0.

## 0.12.8

### Patch Changes

- 0682371: The reference-video skill returns to its previous text, without the numbered required steps.

## 0.12.7

### Patch Changes

- 9d02a3a: The reference-video skill now lists its required steps in the skill body, asks for a sound inventory before authoring, and explains how to keep a reusable starter editable.

## 0.12.6

### Patch Changes

- 09d3c53: Bump the CLI's `commander` dependency to `^15.1.0`.

## 0.12.5

### Patch Changes

- 957c25c: Sync the contract against released kernel 0.10.0. Each `setCaptionStyle` style field now also accepts `null`, which clears that field. Captions gain `lingerMs`, which sets how long a caption page stays after its last word (0 to 2000 ms). The caption plate and the bounded caption style fields are now documented.

## 0.12.4

### Patch Changes

- 351ba96: Describe the render status stream body as the raw `text/event-stream` string again (sync with private 885f60b6e). The per-event `progress`, `complete` and `error` schema moves to the `x-sse-events` extension on that response. `renders.streamRender()` returns `Promise<string>` again, and the `StreamRender200` type is removed. For parsed events, use `iterRenderEvents()`.

  The same sync removes `getReviewPacket` (`GET /v1/review/{id}`) and `recordReviewDecision` (`POST /v1/review/{id}/decision`), with their `ReviewPacketResponse` and `ReviewDecisionResponse` types. A signed-in organization member now decides a hosted review gate on the console review page; API credentials cannot answer one.

## 0.12.3

### Patch Changes

- 22df810: Document the 409 conflict response on DELETE /v1/briefs/{id} (sync with private main).

## 0.12.2

### Patch Changes

- ab47317: Sync the public OpenAPI projection with private main (ccd3894df): API boundary error shapes and validation details.

## 0.12.1

### Patch Changes

- 7c78ca9: Refresh compatible CLI dependencies and SDK generation, and correct hosted skill guidance to use the served tool catalog.
