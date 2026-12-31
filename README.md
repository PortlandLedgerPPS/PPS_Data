# Portland Ledger public records

Find a document in the [CSV catalog](catalog.csv) or [JSON catalog](catalog.json). Each row links to its Ledger record, the original Ledger file URL and an independent [GitHub release download](https://github.com/PortlandLedgerPPS/PPS_Data/releases). Check the [latest sync](status.json) for coverage. The [Ledger](https://www.portlandledger.org/public-records) provides full-text search.

One file may apply to several records. The download name uses the SHA-256 checksum of the original bytes. The catalog keeps the published filename and record title. Verify a download with `sha256sum` or PowerShell `Get-FileHash`. Dates are document dates when the publisher supplied them.

The catalog publisher checks approved attachments against the current public edition every day. It verifies new downloads and rechecks the full collection weekly. Use the manual workflow after an urgent correction or withdrawal. Only the live Ledger can confirm current publication status. Copies previously saved by others can remain available.

Dated catalog releases include both indexes and the verification scripts in the source packages. The document files are individual downloads in the numbered releases. Shared documents have a single download URL. A corrected or withdrawn document can make an older link unavailable.

The pilot PDF in this repository is retained for existing links. The catalog and its release files are the current public collection. Source documents retain their original rights and attribution.
