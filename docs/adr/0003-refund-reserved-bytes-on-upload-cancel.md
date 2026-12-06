# ADR-0003: Refund reserved bytes on upload cancel

**Date**: 2026-12-06
**Status**: accepted
**Deciders**: SrjAdhikari (project owner)

## Context

[ADR-0002](./0002-browser-direct-uploads-with-quota-reservation.md) made cancel (`POST /api/files/:id/cancel`) shorten the reservation window and nothing else, because a presigned PUT URL cannot be revoked. The bytes stayed counted until the sweep settled the row, about six minutes later, so the storage bar showed a cancelled file that nothing listed (#108). The upload URL signs `Content-Length`, so a late PUT is capped at the declared size.

## Decision

Cancel refunds the reserved bytes in the same transaction that marks the row cancelled, and records `refundedAt`. The row is kept until its window lapses. The sweep then **discards** a refunded row, deleting it and any object that landed, and never promotes or refunds it again. Every `initiateUpload` first settles the owner's lapsed refunded rows.

## Alternatives Considered

### Multipart for every upload, abort on cancel

- **Pros**: `AbortMultipartUpload` kills every part URL, so the refund is immediate and nothing can land afterwards.
- **Cons**: new mint/complete contract, the frontend sends parts and collects ETags, one more round-trip per upload, and confirm must verify the assembled size.
- **Why not**: much larger change on both sides, and R2 support for presigned `UploadPart` and the in-flight-part-after-abort case were unverified.

### Keep ADR-0002's behaviour

- **Pros**: no change; cancelled bytes can never be stored uncounted.
- **Cons**: the storage bar is wrong for up to six minutes after every cancel.
- **Why not**: a visible, recurring accounting error for every user, to guard against an abuse that the rate limit and size cap already bound.

## Consequences

### Positive

- The storage bar drops the moment the cancel returns.
- Single presigned PUT is kept; no frontend upload contract change.

### Negative

- A PUT that completes after cancel is deleted, not kept. This reverses PR #105, where such a PUT was promoted to `ready`.
- Every mint pays one indexed lookup for lapsed refunded rows; the R2 lookups and transaction run only when one exists.
- The frontend must refresh storage usage after the cancel request settles, not only when the user aborts.

### Risks

- **Uncounted bytes after cancel.** A client can mint, cancel, and finish the PUT anyway. The object sits in R2 uncounted until the owner's next mint, storage-usage read, or blocked upload settles the row. Settling on every mint means a repeated loop holds at most what the upload rate limit allows within one window (TTL plus a minute), each object capped by the signed `Content-Length`. This is billing exposure, not a quota bypass.
- **Double refund.** Every path that subtracts a row's bytes (sweep, `deleteFile`) skips refunded rows and filters on `refundedAt`, so a cancel landing between the read and the write cannot refund twice. Directory deletion subtracts directory totals, which already exclude refunded rows.
- **Rows cancelled before this change** have `cancelledAt` but no `refundedAt`; their bytes are still counted, so the sweep keeps treating them as ADR-0002 did.

### Revisit when

Uncounted post-cancel storage shows up in R2 billing, or uploads move to multipart for other reasons.
