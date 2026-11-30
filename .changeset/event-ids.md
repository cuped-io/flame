---
'@cuped-io/flame': minor
---

flame loses and duplicates fewer events when ember's ingest is slow or fails closed (flame#69). Every event carries an `id`, a UUIDv7 minted when the event is made, and an `occurred_at`; a resend carries the same ones, so ember stores the event once (ember#446). A batch sent by beacon is stored first and sent again by fetch on the next page load, since a beacon never sees a 503. A retry waits out ember's `Retry-After`, then a random share of a window that doubles from 1 s to 30 s, so browsers that failed together do not come back together, and events made during the wait wait with it. The offline store keeps up to 500 events, up from 100.
