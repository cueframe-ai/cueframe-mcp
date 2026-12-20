---
"@cueframe/api-contract": patch
"@cueframe/sdk": patch
"cueframe": patch
---

The videoClip export route has its own `VideoClipExportCreateRequest` body, which still requires `clipSuggestionId`. Only the FCPXML and Premiere routes accept a body without it.
