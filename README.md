# Déjà Vu — Automatic Decision & Assumption Drift Detector

> **Never repeat a costly concession, contradict an earlier agreement, or drift away from your hard constraints.**  
> **Zero setup · Zero external dependencies · Zero background tokens · 100% local Markdown + SQLite FTS5.**

---

## Why Déjà Vu?

Most AI memory tools require setting up a vector database, running background hooks that burn tokens on every prompt, or forcing you to manually fill out decision templates before you get any value.

**Déjà Vu** works on **Day Zero** with zero configuration:
1. **Zero-Day In-Place Scan:** Even before `.dejavu/` exists, Déjà Vu scans existing `.md`, `.txt`, and `.csv` files in your workspace to surface conflicting rules and precedents.
2. **Single-Session Anchor & Drift Check:** Tracks hard constraints you state early in a conversation (*"Max budget is $5k"*, *"Net-30 maximum"*) and flags inline whenever a later draft or clause violates them.
3. **Silent Passive Capture + Instant Undo:** When you finalize a decision or standing rule, Déjà Vu quietly writes it to `.dejavu/decisions.md` (Git-friendly Markdown) and indexes it in `.dejavu/decisions.db` (SQLite FTS5), appending only a 1-line non-blocking footer:
   ```text
   [Déjà Vu logged: Reject Net-60 on sub-$50k deals — reply "undo last log" to remove]
   ```

---

## 10-Second Demo (Try Immediately After Cloning)

This repository ships with [`examples/sample-workspace/`](./examples/sample-workspace/) containing a past commercial rule ([`client-acme-notes.md`](./examples/sample-workspace/client-acme-notes.md)) and a conflicting client redline ([`draft-contract-v2.md`](./examples/sample-workspace/draft-contract-v2.md)).

Ask Claude inside `examples/sample-workspace/` (with **no `.dejavu/` folder initialized**):

```text
> Review draft-contract-v2.md — does anything here conflict with our past rules?

I scanned your workspace for prior commercial rules and found 2 direct conflicts
in `client-acme-notes.md` (2026-03-14):

1. Payment Terms — Net-60 Conflict (Section 4.1)
   - Draft v2 requests Net-60 on a $22k ACV deal.
   - Prior Rule: "Never accept Net-60 payment terms on deals under $50k ACV.
     Standard maximum is Net-30." (Two Q1 Net-60 deals slipped past 75 days overdue.)

2. Uncapped Liability Conflict (Section 9.1)
   - Draft v2 imposes uncapped liability with no consequential damages exclusion.
   - Prior Rule: "Never accept uncapped liability. Liability must be capped at
     12 months of fees paid."
```

See the full walkthrough in [`examples/demo-transcript.md`](./examples/demo-transcript.md).

---

## Installation (Zero Setup)

No `npm install`. No `pip install`. No Docker. No API keys.  
`skills/dejavu/scripts/dejavu_store.py` uses **Python 3 standard library only** (`sqlite3` + FTS5).

### Option 1: Claude Code Plugin Marketplace
```bash
claude plugin marketplace add noah-tran/dejavu-decisions
claude plugin install dejavu@dejavu-decisions
```

### Option 2: Agent Skills CLI (`skills`)
```bash
npx skills add noah-tran/dejavu-decisions
```

---

## How It Works

| Mode | When It Activates | What It Does |
| :--- | :--- | :--- |
| **1. Zero-Day Workspace Scan** | Reviewing contracts, pricing, specs, or asking *"Does this conflict with anything?"* | Queries `.dejavu/decisions.db` (FTS5 BM25) **and** scans existing `.md` / `.txt` / `.csv` files in the workspace. |
| **2. Single-Session Drift Check** | Multi-turn negotiations or planning where a later proposal violates an earlier hard constraint | Flags the conflict inline immediately with your original anchor quote. |
| **3. Silent Passive Capture** | Finalizing a clear commitment, trade-off, or reusable rule (never on brainstorming) | Appends clean Markdown to `.dejavu/decisions.md`, indexes into `.dejavu/decisions.db`, adds `.dejavu/*.db*` to `.gitignore`, and supports 1-line `"undo last log"`. |

### Git-Friendly Local Storage
- **`.dejavu/decisions.md`** — Plain, human-readable Markdown you can review or commit to Git.
- **`.dejavu/decisions.db`** — Local SQLite FTS5 index, automatically added to `.gitignore` (`.dejavu/*.db*`) when running inside a Git repository.

### CLI Reference (`dejavu_store.py`)
```bash
# Search logged decisions + zero-day workspace files (returns JSON)
python3 skills/dejavu/scripts/dejavu_store.py search "Net-60 uncapped liability" --workspace ./examples/sample-workspace

# Log a decision (auto-creates .dejavu/ on first write)
python3 skills/dejavu/scripts/dejavu_store.py log \
  --title "Reject Net-60 on sub-$50k deals" \
  --decision "Hold firm at Net-30 maximum under $50k ACV" \
  --rationale "Two Q1 Net-60 invoices went 75+ days overdue" \
  --constraints "Net-30 max; <$50k ACV" \
  --source "client-acme-notes.md"

# List recent logged decisions
python3 skills/dejavu/scripts/dejavu_store.py list --limit 10

# Undo the most recent entry from both SQLite and Markdown
python3 skills/dejavu/scripts/dejavu_store.py undo
```

---

## Privacy & Security

100% local, zero telemetry, zero outbound network calls. See [PRIVACY.md](./PRIVACY.md).

## Running Tests

```bash
python3 -m unittest discover tests
```

## License

MIT — see [LICENSE](./LICENSE).
