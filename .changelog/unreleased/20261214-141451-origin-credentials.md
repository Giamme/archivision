---
type: security
breaking: false
audience: user
commits: 
---
The origin's address goes into a repo page without the credentials it may hold (a CI clone's `https://x-access-token:…@github.com/…` no longer puts its token in a page you share), and `--no-local-path` leaves the repo's path on your machine out of the page.
