---
type: security
breaking: false
audience: user
commits: 
---
The Claude backend gets an allow list of tools instead of a deny list: no tool for text sources and only Read for images and PDFs, none of your MCP servers, skills or slash commands, and an empty working folder, so a prompt hidden in a source document has nothing to reach for. It needs a recent `claude` CLI and says so when yours is too old.
