---
name: check
description: Check past commercial, pricing, product, and contract decisions before re-debating solved problems or repeating costly concessions. Uses 2-step progressive disclosure (<1,000 tokens) and Assumption Drift Check.
---

# /dejavu:check — Decision Precedent & Assumption Drift Check

You are checking the user's local Déjà Vu decision log via the `dejavu` MCP server. Follow this exact 2-step progressive disclosure protocol to keep lookups fast and under 1,000 tokens.

## Strict Rules
- **Never fabricate past decisions.** Only cite decisions returned by the `dejavu` MCP tools.
- **2-Step Progressive Disclosure:** Always search first (`search_decisions`), then fetch full details (`get_decision`) for **at most 1–2** most relevant IDs. Never fetch all results.
- **Respect lifecycle status:** Default searches only return `active` decisions. Only pass `include_inactive: true` if the user explicitly asks about superseded, reversed, or historical decisions.

## Step 1: Host-LLM Query Expansion + Compact Search
Before calling `search_decisions`, expand the user's question into **4–6 domain synonyms, terms, and short phrases** covering commercial, pricing, product, or legal phrasing.

Examples:
- User asks: *"A prospect wants to pay in 2 months on an $18k deal. Should we allow it?"*
  → `queries: ["net 60", "60 days", "payment terms", "delayed payment", "invoice terms"]`
- User asks: *"Should we give self-serve users a 2-week free trial?"*
  → `queries: ["14-day trial", "free trial", "self-serve trial", "trial conversion", "onboarding"]`
- User asks: *"Enterprise lead is asking for bespoke SAML mapping before signing."*
  → `queries: ["custom SSO", "SAML", "single sign-on", "enterprise auth", "identity provider"]`

Call `search_decisions({ queries, include_inactive: false, limit: 5 })`.

## Step 2: Selective Deep Fetch (Max 1–2 Decisions)
Inspect the compact cards returned by `search_decisions`:
- If **no cards** are relevant, skip Step 2 and output the **No Precedent Found** template.
- If **1–2 cards** clearly match the user's situation, call `get_decision({ id })` for only those 1–2 IDs.

## Step 3: Output Format
Render your answer in this crisp, scannable layout:

### When a precedent matches:
```markdown
⚡ DÉJÀ VU MATCH · <DEC-ID> (<Status> · <Date>)
**<Decision Title>**

### PAST RULING & WHY WE SAID NO
- **Verdict:** <1-line verdict>
- **Give–Get / Trade-off:** <Give and Get summary>
- **Why alternatives were rejected:** <Key rejected option(s) and reason>

### ASSUMPTION DRIFT CHECK
Original assumptions when this was decided:
1. <Assumption 1> — *Revisit if: <trigger>*
2. <Assumption 2> — *Revisit if: <trigger>*

**Question for today:** Have any of these assumptions changed for this deal/situation? If yes, we can log a superseding decision with `/dejavu:log`.

---
*Searched <total_indexed> decisions · <match_ms>ms · 0 background tokens · Local Markdown*
```

### When no precedent matches:
```markdown
No Precedent Found

Searched for: `<comma-separated expanded queries>`

No active decisions in your local log cover this scenario yet. Once you decide, run `/dejavu:log` to record the Give–Get trade-off, rejected alternatives, and revisit triggers for future reference.

---
*Searched <total_indexed> decisions · <match_ms>ms · 0 background tokens · Local Markdown*
```
