---
"cueframe": patch
---

The CLI can now upload several files or a whole folder in one command. `cueframe upload <paths...>` takes files and folders; a folder uploads the supported files directly inside it, in name order, and lists the files it skips with the reason. The next file uploads while earlier ones are still processing, one failed file does not stop the others, and the summary lists each file's result with a non-zero exit code if any failed. A single file behaves and reports as before; `--analyze` still takes a single file.
