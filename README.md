# penguin-world-extensions

Personal extension repository for [`@penguinharness/world`](https://github.com/Prism-Shadow/penguin-harness-im-connector).

All extensions in this repository follow the zero-dependency ESM World Extension directory package format (`manifest.json` + `index.mjs` + optional `SKILL.md`, `lib/*`, `templates/*`) and can be installed directly into Penguin World via GitHub URL without bundling them into the core plugin.

## Available Extensions

### `group-digest` — 群聊梳理与分析

- **Direct Install URL**:
  `https://github.com/SXP-Simon/penguin-world-extensions/tree/main/extensions/group-digest`
- **Commands**: `/群梳理`, `/digest`, `/summary`
- **Highlights**:
  - 0-Token deterministic history pull, speaker statistics, and minimum-message gate
  - Isolated Agent synthesis via `ctx.session.run({ isolate: true, json: true })` (never pollutes the main group session)
  - Persists structured JSON (`digests/YYYY-MM-DD.json`, `digests/latest.json`) and Markdown (`digests/YYYY-MM-DD.md`)
  - 0-Token multi-theme HTML report rendering (`clean` / `warm` / `dark`) via `ctx.template("digest.html")`

## How to Install in Penguin World

### 1. Web Console (Recommended)

Open **World → Extensions → New Extension → Import**, paste:

```text
https://github.com/SXP-Simon/penguin-world-extensions/tree/main/extensions/group-digest
```

Click **Inspect**, review the static security report and target scopes, and confirm import.

### 2. Penguin CLI

```bash
penguin world ext import --url https://github.com/SXP-Simon/penguin-world-extensions/tree/main/extensions/group-digest
```

### 3. Ask Penguin Agent Directly

Tell your Penguin Agent:

> Install the `group-digest` World extension from `https://github.com/SXP-Simon/penguin-world-extensions/tree/main/extensions/group-digest`.

The agent will run `world_extension(action="inspect_import", url=...)` followed by `world_extension(action="import_bundle", url=...)`.

## License

Apache-2.0
