---
type: fixed
breaking: false
audience: user
commits: 
---
A map glob with an unclosed `{` no longer hangs `archivision repo` forever: the brace is read as a literal and the build warns about it.
