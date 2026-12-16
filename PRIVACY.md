# Privacy Policy — Déjà Vu (`dejavu-decisions`)

**100% Local. Zero Telemetry. Zero External Network Calls.**

- **Local Storage Only:** All logged decisions are stored strictly inside your local workspace at `.dejavu/decisions.md` (plain Markdown) and `.dejavu/decisions.db` (local SQLite FTS5 index).
- **Zero External Dependencies or APIs:** `dejavu_store.py` uses only the Python 3 standard library (`sqlite3`, `argparse`, `pathlib`, `re`, `json`, `datetime`). It makes zero outbound HTTP requests, collects zero analytics, and requires zero external API keys.
- **Zero Background Scanning:** Déjà Vu never runs background daemons, file watchers, or transcript hooks. It only reads files or queries `.dejavu/decisions.db` when explicitly triggered in your active session.
- **Full Ownership & Instant Removal:** Delete any individual entry with `"undo last log"` (`dejavu_store.py undo`) or delete the `.dejavu/` folder at any time to completely remove all local state.
