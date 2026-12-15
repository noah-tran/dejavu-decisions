---
name: log
description: Extract and save a structured commercial, pricing, product, or contract decision (Give-Get trade-off, rejected alternatives, and assumptions) to the local Déjà Vu Markdown store.
---

# /dejavu:log — Record a High-Signal Decision

Capture a real commercial, pricing, product, or escalation decision from the current conversation or an attached document into the local Déjà Vu Markdown store.

## Quality Gate (Zero-Bloat Enforcement)
**Do NOT log trivial notes, meeting minutes, or open brainstorming.**
Every logged decision MUST include:
1. A clear **1-line Verdict**.
2. At least one real **Give–Get / Trade-off** OR **Rejected Alternative** (with why it was rejected).
3. At least one **Assumption & Revisit Trigger**.
4. Total Markdown body kept **under 400 words**.

If any of these are missing from the conversation, ask the user 1–2 targeted questions before drafting the entry.

## Step 1: Check for Superseded Precedents
Before drafting, expand the core topic into 3–5 search terms and call `search_decisions({ queries, limit: 5 })` to check if an existing `active` decision is being replaced or revised.
- If a matching active decision exists, ask or note that `supersedes: <OLD_ID>` will automatically mark `<OLD_ID>` as `superseded`.

## Step 2: Draft & Show Compact Preview
Draft the decision strictly matching the schema:
- `title`: Short descriptive title
- `type`: `concession` | `pricing` | `product` | `escalation`
- `domain`: Short kebab-case domain (e.g., `contract-negotiation`, `pricing-packaging`, `product-roadmap`, `customer-operations`)
- `supersedes`: Existing Decision ID if replacing one, otherwise `null`
- `deal_context`: Optional 1-line deal/product context
- `tags`: 3–6 lowercase kebab-case tags
- `verdict`: 1-line clear ruling
- `give_get`: Give and Get items (or primary trade-off)
- `rejected_alternatives`: Each rejected option and why it was rejected
- `assumptions`: Original assumptions and explicit "Revisit if" triggers

Present a compact preview to the user and ask for **1-line confirmation** (e.g., *"Save this decision? (Reply 'yes' or tell me what to tweak)"*).

## Step 3: Save via MCP
Only after the user confirms, call `save_decision` with the validated fields.
Report:
- The assigned Decision ID (e.g., `DEC-2026-028`)
- The saved Markdown file path
- If `supersedes` was set, confirm that `<OLD_ID>` was automatically marked `superseded` and excluded from default active searches.
