# @cueframe/skills

## 0.4.10

### Patch Changes

- 1081af0: Skills now describe themselves the way users ask for them. A request to copy or remake a video routes to `cueframe-reference-video`, which says what done means: an editable project that matches the original, not the original placed whole. Brand-kit extraction no longer claims copy requests. Every description is at most 320 bytes, and process wording and internal test notes are gone from the skill files.

## 0.4.9

### Patch Changes

- 0682371: The reference-video skill returns to its previous text, without the numbered required steps.

## 0.4.8

### Patch Changes

- 9d02a3a: The reference-video skill now lists its required steps in the skill body, asks for a sound inventory before authoring, and explains how to keep a reusable starter editable.

## 0.4.7

### Patch Changes

- 7c78ca9: Refresh compatible CLI dependencies and SDK generation, and correct hosted skill guidance to use the served tool catalog.
