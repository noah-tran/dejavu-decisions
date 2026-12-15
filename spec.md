# Déjà Vu (`dejavu-decisions`) — Technical Specification

## 1. Overview
**Déjà Vu** is a local-first, zero-bloat commercial and product decision memory plugin for Claude (Claude Code & Claude Desktop). It stores high-signal decisions (pricing rules, contract Give–Get trade-offs, rejected alternatives, and explicit assumptions) as human-readable Markdown files indexed into a single local SQLite FTS5 database.

## 2. Engineering Constraints
1. **0 Background Tokens (100% Pull-Only):** No background hooks, transcript observers, or passive system-prompt injection. Tokens are spent only when the user explicitly invokes `/dejavu:check`, `/dejavu:log`, or `/dejavu:seed`.
2. **< 1,000 Tokens per Check (2-Step Progressive Disclosure):**
   - **Step 1 (`search_decisions`):** Host LLM expands the user's query into 4–6 domain synonyms/phrases and queries SQLite FTS5 (BM25). Returns at most 5 compact cards (~40–50 tokens each).
   - **Step 2 (`get_decision`):** Full Markdown is fetched only for the 1–2 most relevant IDs.
3. **Zero Vector DB / Zero Docker / Zero External API Keys:** Plain Markdown + YAML frontmatter is the source of truth. A single local `index.db` (SQLite FTS5 with `unicode61` tokenizer) syncs incrementally via file `mtime` and byte size.
4. **Lifecycle Hygiene:** Every decision carries `status: active | superseded | reversed`. Saving a new decision with `supersedes: <OLD_ID>` automatically updates `<OLD_ID>`'s Markdown frontmatter to `status: superseded`, appends a dated status note, and excludes it from default active searches.

## 3. Storage & File Schema
- **Store Path:** `DEJAVU_STORE_PATH` environment variable (defaults to `~/.dejavu/decisions`). Auto-created on startup.
- **Index File:** `<DEJAVU_STORE_PATH>/index.db` (auto-rebuilt incrementally from `.md` files).
- **Decision Size Cap:** Under 400 words per Markdown file.

```markdown
---
id: DEC-2026-014
title: Short descriptive title
type: concession # concession | pricing | product | escalation
domain: contract-negotiation
status: active # active | superseded | reversed
supersedes: null # optional Decision ID
date: 2026-10-12
deal_context: "Optional deal/product context"
tags: [payment-terms, net-60, enterprise]
---

## Verdict
1-line clear ruling.

## Give–Get / Trade-off
- **Give:** ...
- **Get:** ...

## Rejected Alternatives
- **Option:** Why it was rejected.

## Assumptions & Revisit Triggers
- **Assumption:** ...
- **Revisit if:** ...
```

## 4. MCP Server Tools (`mcp-server/`)
Exposed over stdio via `@modelcontextprotocol/sdk`:

| Tool | Purpose | Key Behavior |
| :--- | :--- | :--- |
| `search_decisions` | Compact FTS5 BM25 lookup | Accepts 1–6 expanded queries, sanitizes all FTS5 special characters, defaults to `status = 'active'`, caps at 5 cards (`id`, `date`, `type`, `status`, `title`, `verdict`, `tags`, `match_ms`) + `total_indexed`. |
| `get_decision` | Selective full read | Returns full Markdown body + metadata for one ID. |
| `save_decision` | Persist & supersede | Auto-generates `DEC-YYYY-NNN`, writes Markdown, flips `supersedes` target to `superseded`, syncs SQLite. |
| `update_decision_status` | Lifecycle update | Updates frontmatter `status` (`active` / `superseded` / `reversed`) and appends optional dated note. |
| `list_stats` | Store summary | Returns decision counts by `status` and `type`, plus `store_path`. |

## 5. Skills (`skills/`)
- **`/dejavu:check`**: Host-LLM query expansion (4–6 synonyms) -> `search_decisions` -> selective `get_decision` (max 1–2) -> **Verdict + Past Ruling + Assumption Drift Check**.
- **`/dejavu:log`**: Enforces trade-off / rejected-alternative quality gate -> checks for active precedents to supersede -> compact preview + 1-line confirmation -> `save_decision`.
- **`/dejavu:seed`**: Scans a local folder (`.md`, `.txt`, readable `.pdf`) -> extracts 5–10 high-signal decisions -> approval table -> batch `save_decision`.
