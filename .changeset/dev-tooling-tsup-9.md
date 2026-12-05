---
"@cueframe/sdk": patch
"cueframe": patch
---

Build with tsup 9 and regenerate the SDK with orval 8.49. Request headers now merge case-insensitively, so a caller's `content-type` replaces the default `Content-Type` instead of being sent alongside it. Generated schemas also export their minimum-length constants.
