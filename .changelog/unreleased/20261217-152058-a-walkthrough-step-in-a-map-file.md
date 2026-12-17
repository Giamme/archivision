---
type: added
breaking: false
audience: user
commits: 
---
A walkthrough step in a map file can be given by its `file` and `line`, without a symbol, so a map can point at what a checker reports. `scripts/ael-map.mjs` is a prototype that uses it to draw an AEL spec (ael.sh) as a map, with what `ael check` finds listed as walkthroughs under «Rules broken».
