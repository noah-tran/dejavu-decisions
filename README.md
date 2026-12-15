# Déjà Vu — Zero-Bloat Decision Memory for Claude

> **Stop re-debating solved problems and repeating costly concessions.**
> **0 background tokens · Local Markdown + SQLite FTS5 · Built-in Assumption Drift Check.**

<!-- 10-second animated terminal demo (record MP4/GIF anytime via: vhs demo/dejavu-demo.tape) -->
<p align="center">
  <img src="./assets/demo.svg" alt="Déjà Vu 10-second decision check demo" width="100%" />
</p>

```text
> /dejavu:check "Prospect wants to pay in 2 months on an $18k deal. Should we allow it?"

⚡ DÉJÀ VU MATCH · DEC-2026-014 (active · 2026-03-18)
Reject Net 60 on Sub-$25k Deals; Require Termination Trade-off Above $25k

PAST RULING & WHY WE SAID NO
- Verdict: Never grant Net 60 payment terms on deals under $25k ACV; above $25k, only grant Net 60 in exchange for removing the early-termination clause.
- Give–Get / Trade-off: Only granted once on a $30k deal — Gave Net 60, Got removal of 30-day termination-for-convenience.
- Why we said no: Two Q1 deals under $25k granted Net 60 slipped past 75 days overdue ($38k working-capital drag).

ASSUMPTION DRIFT CHECK
Original assumptions when this was decided:
1. Operating cash runway is under 6 months and no AR credit line is active.
   Revisit if: Cash runway exceeds 12 months, Series A / credit facility closes, or deal > $100k ACV.

Question for today: Have any of these assumptions changed for this $18k deal? If yes, log a superseding rule with /dejavu:log.

---
Searched 4 decisions · 0.64ms · 0 background tokens · Local Markdown
```

---

## Why Déjà Vu?

Teams don't lose money because they lack notes—they lose money because **past Give–Get trade-offs, rejected alternatives, and pricing guardrails** get buried in Slack threads and stale docs. Meanwhile, most AI memory plugins burn thousands of tokens watching every prompt in the background or require Docker + a Vector DB just to search a few hundred decisions.

| Capability | Default `MEMORY.md` | Background Memory Plugins | **Déjà Vu** |
| :--- | :--- | :--- | :--- |
| **Idle / background tokens** | Grows every session | High (hooks/observers on every turn) | **0 tokens (100% pull-only)** |
| **Lookup token cost** | Full file injected | 2,000–8,000+ tokens | **< 1,000 tokens (2-step progressive disclosure)** |
| **Infrastructure** | Single flat file | Vector DB / Docker / embedding API keys | **Local Markdown + 1 SQLite FTS5 file** |
| **Stale decisions** | Silently contradicts itself | Old memories resurface forever | **Auto-supersede lifecycle (`active` / `superseded` / `reversed`)** |
| **Core focus** | Generic user facts | Raw chat transcripts | **Commercial & product decisions + Assumption Drift Check** |

---

## Installation

### Option 1: Claude Plugin Marketplace (1-Line)
Add this repository as a marketplace and install the `dejavu` plugin in Claude Code:

```bash
/plugin marketplace add noah-tran/dejavu-decisions
/plugin install dejavu@dejavu-decisions
```

Then build the local MCP server once inside the installed plugin directory (or from your local clone):

```bash
cd mcp-server && npm install && npm run build
```

### Option 2: Local GitHub Clone
```bash
git clone https://github.com/noah-tran/dejavu-decisions.git
cd dejavu-decisions/mcp-server
npm install && npm run build
```

Point Claude Code or Claude Desktop's MCP config to `mcp-server/dist/index.js`:

```json
{
  "mcpServers": {
    "dejavu": {
      "command": "node",
      "args": ["/absolute/path/to/dejavu-decisions/mcp-server/dist/index.js"],
      "env": {
        "DEJAVU_STORE_PATH": "~/.dejavu/decisions"
      }
    }
  }
}
```

---

## 30-Second Cold Start

Test Déjà Vu immediately using the 4 realistic sample decisions bundled in [`examples/decisions/`](./examples/decisions):

1. **Seed your store** (or set `DEJAVU_STORE_PATH=./examples/decisions` for an instant read-only demo):
   ```text
   /dejavu:seed ./examples/decisions
   ```
2. **Run your first precedent + assumption drift check:**
   ```text
   /dejavu:check "A prospect wants to pay in 2 months on an $18k deal. Should we allow it?"
   ```
3. **Log a new or superseding decision** when conditions change:
   ```text
   /dejavu:log
   ```

---

## Commands Reference

| Command | What it does |
| :--- | :--- |
| `/dejavu:check <question>` | Expands your question into 4–6 domain synonyms, searches SQLite FTS5, fetches only the top 1–2 full Markdown logs, and runs an **Assumption Drift Check**. |
| `/dejavu:log` | Extracts a structured decision (Verdict, Give–Get, Rejected Alternatives, Assumptions) from the current chat or doc, checks for active precedents to supersede, and saves after 1-line confirmation. |
| `/dejavu:seed <folder>` | Scans a local folder of `.md`, `.txt`, or readable `.pdf` files, extracts 5–10 high-signal decisions into an approval table, and batch-saves the ones you approve. |

---

## Architecture: Why Host-LLM Query Expansion Beats Local Vector DBs

For personal and team decision logs (< 2,000 decisions), running local embedding models, Docker containers, or external vector APIs is pure overhead:

```text
User Question ("pay in 2 months on $18k deal")
       │
       ▼  1. Host LLM expands into 4-6 domain synonyms (0 extra API calls)
       │     ["net 60", "60 days", "payment terms", "delayed payment", "invoice terms"]
       ▼  2. MCP search_decisions -> SQLite FTS5 BM25 (< 2ms, mtime incremental sync)
       │     Returns <= 5 compact cards (~40-50 tokens each)
       ▼  3. MCP get_decision -> Fetches full Markdown for top 1-2 IDs only
       │
       ▼  4. Output: Past Ruling + Assumption Drift Check (< 1,000 tokens total)
```

- **Plain Markdown is the source of truth:** Version-control your `~/.dejavu/decisions` folder with Git, edit files in Obsidian or VS Code, and never worry about vendor lock-in.
- **Automatic `mtime` sync:** Edit or drop a `.md` file into your store folder and `index.db` updates incrementally on the next tool call.
- **Crash-proof FTS5 sanitization:** Quotes, hyphens, `$`, `?`, and boolean operators are sanitized before querying SQLite.

---

## Development & Tests

```bash
cd mcp-server
npm install
npm run build
npm test
```

## License

MIT — see [LICENSE](./LICENSE).
