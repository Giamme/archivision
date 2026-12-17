[package]
name = "corner_shop"
edition = "v0.13.3"
version = "0.1.0"

[dependencies]
ael = { path = ".gen/ael" }
packs = { path = ".gen/packs" }

[ael]
# Repository-relative globs excluded from source indexing.
ignore = ["**/tests/**", "**/e2e/**", "**/conftest.py", "**/*.config.*", "packages/db/prisma/seed.ts"]
