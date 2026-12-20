---
"@cueframe/api-contract": minor
"@cueframe/sdk": minor
"cueframe": minor
---

Edited projects can be exported to Final Cut Pro and Premiere Pro from the web editor and the CLI. `clipSuggestionId` is optional on the FCPXML and Premiere export routes. Without it, the saved timeline is exported. Export responses list `omitted` items the format cannot carry, such as title cards. `cueframe export fcpxml|premiere` no longer needs `--suggestion`. With `--wait`, it unpacks the zip next to the download, rewrites the media links to absolute `file://` URLs and prints anything that was left out. The contract is synced from the private API with kernel 0.10.7-staging-20261204153844.
