---
name: storage-quota-persistence
description: Browser storage limits for the gallery — navigator.storage.estimate and persist, per-browser quotas, LRU eviction, Safari's 7-day rule, private browsing, and the export/backup UX. Use when designing storage UI, handling quota errors, or explaining why a gallery disappeared.
---

# Storage quota, persistence & export (S13)

Owner: indexeddb-expert · Also used by: Wren, qa-test-engineer
Source: MDN "Storage quotas and eviction criteria".

## Facts
| | |
|---|---|
| Default mode | **Best-effort**: can be evicted silently under storage pressure |
| Persistent | `navigator.storage.persist()`; evicted only if the user deletes it. Firefox prompts; Chrome/Edge/Safari decide automatically from engagement |
| Chrome | up to ~60% of total disk per origin |
| Firefox | best-effort: min(10% disk, 10 GiB) per site group; persistent up to 50% |
| Safari 17+ | ~60% of disk (browser apps). With tracking prevention, **script data is deleted after 7 days of browser use without user interaction** |
| Eviction | LRU across best-effort origins; **all-or-nothing** per origin |
| Measure | `navigator.storage.estimate()` → `{usage, quota}` (padded estimate) |
| Private windows | data lasts only for the session |

## App behaviour (contract)
1. After the first successful save, call `navigator.storage.persist()` once; remember the result in `settings`.
2. Repair panel shows `usage / quota` in MB and the persistence state.
3. On `QuotaExceededError`: friendly message + "Delete oldest 10" + "Export".
4. **Export** downloads every sketch (original + sketch, plus a JSON of metadata) so users can keep their work.
5. First-run note in the gallery: "Sketches are stored only in this browser."

## UX copy (Wren owns wording)
- Persistent granted: "Your gallery is protected from automatic cleanup."
- Not granted: "Your browser may clear old sketches if space runs low. Export to keep copies."
