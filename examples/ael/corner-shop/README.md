# The Corner Shop as an AEL spec (prototype)

An [AEL](https://ael.sh) spec for `examples/corner-shop`, used to try `scripts/ael-map.mjs`, which turns an AEL spec into an archivision map.

- `system.k`, `kcl.mod`: the spec. Copy them into `.ael/` at the root of a git repo holding the corner shop, since AEL reads `.ael/` at the root of a worktree.
- `inspect.json`, `check.json`: what `ael inspect --all --json` and `ael check --json` (AEL 0.3.0) print for it, so the converter runs without AEL.

```bash
node scripts/ael-map.mjs --inspect examples/ael/corner-shop/inspect.json --check examples/ael/corner-shop/check.json --out shop.ael.map.json
node bin/archivision.js repo examples/corner-shop --map shop.ael.map.json --out shop.ael.html --open
```

The spec forbids the web app from importing `@corner/db`. Four files do, so `ael check` reports four errors, and the map lists them as two walkthroughs under «Rules broken».
