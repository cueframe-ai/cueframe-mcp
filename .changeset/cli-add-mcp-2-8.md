---
"cueframe": patch
---

`cueframe install` now uses add-mcp 2.8.0 to detect installed agents and write their MCP server entry. Agents with TOML config files, such as Codex, are now read and written with smol-toml instead of @iarna/toml.
