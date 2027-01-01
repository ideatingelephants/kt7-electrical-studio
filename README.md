# KT7/2402 Electrical Planning Studio (Web)

PIN-protected static web interface for the KT7/2402 Electrical Planning Studio (v7.4.5).

- **Zero apartment data & zero API keys** are stored in this repository.
- Live sheet data is fetched dynamically from a private Google Apps Script Web App after server-side PIN verification (`VIEW_PIN` for read + local what-if sandbox, `PUSH_PIN` for live sheet push & Gemini AI).
- Supports concurrent multi-user sessions with per-browser local drafts (`localStorage`), server-side `LockService`, dynamic blank-row appends, and cell-level conflict detection.
