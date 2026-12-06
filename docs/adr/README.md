# Architecture Decision Records

Each ADR records one architectural decision: the forces that prompted it, the option chosen, the alternatives rejected, and the trade-offs accepted. They capture the **why**; the architecture docs under `../architecture/` capture the current **what**.

Add a new one by copying [`template.md`](./template.md) and taking the next number.

| ADR | Title | Status | Date |
| --- | --- | --- | --- |
| [0001](./0001-cloudflare-r2-for-object-storage.md) | Cloudflare R2 for object storage | accepted | 2026-09-02 |
| [0002](./0002-browser-direct-uploads-with-quota-reservation.md) | Browser-direct uploads with server-side quota reservation | accepted | 2026-09-02 |
| [0003](./0003-refund-reserved-bytes-on-upload-cancel.md) | Refund reserved bytes on upload cancel | accepted | 2026-12-06 |

## Status lifecycle

`proposed` → `accepted` → `deprecated` or `superseded by ADR-NNNN`

A superseded ADR stays in place and links to its replacement — the history is the point.
