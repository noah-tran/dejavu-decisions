---
name: seed
description: Cold-start your Déjà Vu decision log by scanning a local folder of docs, specs, or contracts to extract 5–10 high-signal commercial and product decisions.
---

# /dejavu:seed — Cold-Start Decision Extraction

Populate a new or sparse Déjà Vu store by scanning a user-specified local folder (`.md`, `.txt`, and readable `.pdf` files) for high-signal commercial, pricing, product, and contract decisions.

## Step 1: Locate & Scan Target Folder
1. If the user passed a folder path (e.g., `/dejavu:seed ./examples/decisions` or `/dejavu:seed ./docs/pricing`), use it. Otherwise ask which local folder to scan.
2. Read the readable documents in that folder. Look specifically for:
   - **Pricing & packaging rules** (discounts, trials, tiers, minimum deal sizes)
   - **Contract concessions & Give–Get trade-offs** (payment terms, SLAs, termination clauses, liability caps)
   - **Rejected product features or custom requests** (why we said no, engineering vs. revenue trade-offs)
   - **Escalation & credit policies** (delay credits, refund thresholds, executive approvals)
3. Ignore fluff, status updates, and generic documentation that contain no actual ruling or trade-off.

## Step 2: Check Existing Store
Call `list_stats()` (and `search_decisions` if the store already has entries) so you avoid duplicating decisions that are already logged.

## Step 3: Present Approval Table
Extract **5–10 high-signal candidate decisions** (or fewer if the folder has fewer real decisions—never pad with low-signal notes). Present them in a concise Markdown table for user approval:

| # | Type | Title | 1-Line Verdict | Key Trade-off / Rejected Option | Source File |
|---|------|-------|----------------|----------------------------------|-------------|
| 1 | `concession` | ... | ... | ... | `file.md` |

Ask the user: *"Which rows should I save? (e.g., `all`, `1, 2, 4`, or suggest edits)"*

## Step 4: Batch Save Approved Decisions
For each approved row, call `save_decision` with complete, concise fields (keeping each decision under 400 words with explicit Give–Get, Rejected Alternatives, and Assumptions & Revisit Triggers).

When finished, summarize the saved IDs and run `list_stats()` to show the updated store summary.
