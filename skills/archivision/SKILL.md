---
name: archivision
description: Map a codebase or an architecture as a 3D iso page with the archivision CLI. Use when asked to map, visualise or explain a repo's structure, to draw an architecture from documents or diagrams, or to fix or tune an archivision map.
---

# archivision

archivision writes one HTML page: a 3D isometric map of a codebase (`archivision repo`, parsed, no AI) or of an
architecture (`archivision arch`, drawn by an AI CLI from documents and diagrams). Blocks hold parts, parts hold
functions and files, and on repo pages every block, part, function, cable and walkthrough step links to its lines.

Your job with it is usually: run it, read what it reports, improve the map file by hand, run it again, and hand the
person the page.

## Run it

```bash
npx archivision@latest repo path/to/repo --out maps/app.html --json
```

- Write the page outside the repo, or give `--out`, so the page and its map do not land in the repo.
- `--json` prints one JSON object on stdout (the progress lines go to stderr). Read that rather than parsing text.
  On a failure it is `{"ok": false, "error": "…"}` and the exit code is 1 (2 for a bad command line).
- `--offline` puts three.js in the page (about 1.2 MB more) so it opens with no network. Use it when the page will
  be mailed, archived or opened behind a proxy; otherwise the page fetches three.js from jsDelivr on first open.
- `--open` opens the page when it is written. Do not use it in CI or a headless session.
- Repo mode needs Node 20 and git; Python repos need `python3` 3.10 or later; Go needs ripwire 0.6.7 on the PATH
  (without it Go files are counted, not read). Nothing in the repo is written or run; only `--fetch` touches it
  (`git fetch --prune`).

## Read what it reports

The `--json` object for `repo` has:

| Field | What to look at |
|---|---|
| `scan.summary` | files, symbols, calls, data calls, data resources by store, branch comparisons |
| `scan.filesByLang`, `scan.adapters` | what was read, and by which adapter |
| `scan.unresolved` | per adapter, what it could not follow (calls on unknown types, data calls on unknown receivers…) |
| `map.path`, `map.how` | the map file and whether it was `new`, `saved` (reused), `given` (`--map`), `remap` or `refreshed` |
| `map.changes` | with `--refresh`: every change it made to the map |
| `build.placed` | `byGlob`, `byFolder`, and the `unplaced` files |
| `build.warnings` | every place the map and the code disagree (below) |
| `build.coverage` | what the page says it maps and leaves out |
| `page.path` | the page to hand over |

A good map has `build.placed.unplaced` empty, few files `byFolder`, and no warnings. Without `--json` the same facts
are the `3 build` lines: `files placed by glob N/M · by folder X · unplaced Y`, then the warnings, then `coverage`.

Build warnings, and what to do about each:

| Warning | Fix in the map |
|---|---|
| `glob matches nothing: block/part glob` | the files moved or went: fix or remove the glob |
| `part has no files: block/part` / `block has no files: block` | earlier globs take its files, or they are gone: fix the globs or remove it |
| `parts outside any zone in block: …` | add the part ids to one of the block's `zones` |
| `unknown model in group: Name` / `model twice: Name` | fix the group's `models` list |
| `models in no group, added to «Other»: …` | put each in a `dbGroups` entry |
| `journey «name»: unknown module / unknown part / symbol not found` | fix the step's `module`, `part`, `symbol` or `file`, or drop the walkthrough |

## Tune the map by hand

The map is `<page>.map.json`, next to the page. The first run writes it from the code; later runs reuse it, so edits
stick. It is plain JSON:

```json
{
  "intro": "What the map shows, two sentences.",
  "layers": [{ "id": "area-top", "name": "Top-level pages", "blurb": "7 blocks", "tip": "…" }],
  "modules": [{
    "id": "actions", "layer": "area-top", "name": "Actions", "short": "Actions", "role": "6 server-action files", "tip": "…",
    "zones": [{ "name": "Entry points", "tip": "…", "parts": ["server-actions"] }],
    "parts": [{ "id": "server-actions", "name": "Server actions", "kind": "gate", "what": "6 files in app/actions",
                "tip": "…", "globs": ["apps/web/src/app/actions/**"] }]
  }],
  "dbGroups": [{ "id": "orders", "name": "Orders", "tip": "…", "models": ["Order", "OrderLine"] }],
  "journeys": [{ "name": "/checkout → Stock", "group": "Checkout", "caption": "…",
    "steps": [{ "module": "checkout", "part": "pages", "symbol": "CheckoutPage", "file": "apps/web/src/app/checkout/page.tsx", "note": "…" }] }]
}
```

- **modules** are the blocks, **layers** the areas they sit in, **parts** the boxes inside a block, **zones** the
  rows of parts in a block, in the order a request flows (screens, entry points, logic, data, outside services).
- **globs** place files in parts: `*` and `?` within a folder, `**` across folders, `{a,b}` alternatives, and a
  plain folder path (`src/orders`) for everything under it. Paths are from the repo root. A file goes to the first
  part, in file order of the map, whose glob matches; a file no glob takes goes to the part that holds most files in
  its nearest folder ("by folder"), else nowhere ("unplaced").
- **kind** of a part: `ui`, `endpoint`, `gate`, `process`, `config`, `store`, `external`, `model`.
- **dbGroups** group the data resources (Prisma models, Drizzle tables, TypeORM entities, Sequelize models, SQL
  tables, DynamoDB tables, buckets, queues) into the ports of the data rail, by the names the warnings use.
- **journeys** are walkthroughs: each step names a block, a part, and a symbol in a file. The build checks every
  step against the code and links it to its lines.
- ids are what links to the page (`page.html#…`) name: rename `name`, keep `id`, and old links keep working.

Typical edits: rename blocks and parts to the words the team uses; merge tiny blocks or split a big one by moving
globs; move a misplaced file by adding its exact path to the right part's globs and taking it out of the glob that
took it (a file goes to the first part, in the map's order, that matches it); write a walkthrough for the flow the
person asked about.

Then run the same command again. It reuses the edited map and checks every glob and step.

## When the code changed

- `--refresh` updates the saved map and keeps the edits: new files join the block and part the code says they belong
  with, a new package comes in as a block, and globs, parts, blocks, models and walkthroughs the code no longer has go.
  It lists each change (`map.changes`). Use it after the code moved on.
- `--remap` writes the map again from the code and throws the edits away. Use it only when the person asks, or when
  the map is beyond repair.
- `--map other.json` uses a map from somewhere else (one you wrote) instead of the saved one.

## Architecture mode (AI)

```bash
npx archivision@latest arch docs/ diagrams/system.drawio --name "Payments" --out maps/payments.html --json
npx archivision@latest render maps/payments.arch.json --out maps/payments.html
```

- `arch` reads Markdown, text, Mermaid, PlantUML, draw.io, HTML, SVG, images and PDFs (files or folders), and has a
  logged-in AI CLI draw the model: `--ai auto` (default), `claude` or `codex`; `--model`, `--effort`, `--focus "…"`.
  It needs `claude` or `codex` on the PATH and logged in; it never asks for an API key.
- It writes `<page>.arch.json`: the model, checked and repaired. Its `--json` lists the `repairs` and what the
  sources left `unclear`: read both, and tell the person what was unclear.
- Edit the `.arch.json` (blocks, parts, pieces, flows, journeys, an optional numbered bus) and run `render` to draw it
  again without calling a model. `render` checks and repairs it the same way.

## Hand it over

Give the person the page path (and the map or model path if they will edit it). Say what the page leaves out when
the coverage says so: other languages counted not mapped, calls not followed, Go without ripwire, files unplaced.
