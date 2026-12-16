# Déjà Vu — 10-Second Zero-Day Demo Transcript

Run inside `examples/sample-workspace/` immediately after installing the plugin (no `.dejavu/` folder exists yet):

```text
User:
Review draft-contract-v2.md — does anything here conflict with our past rules?

Claude (Déjà Vu — Mode 1: Zero-Day Workspace Scan):
I scanned your workspace for prior commercial rules and found 2 direct conflicts
in `client-acme-notes.md` (2026-03-14):

1. Payment Terms — Net-60 Conflict (Section 4.1)
   - Draft v2: Requests Net-60 payment terms on a $22k ACV deal.
   - Prior Rule (`client-acme-notes.md`): "Never accept Net-60 payment terms on
     deals under $50k ACV. Standard maximum is Net-30." (Two Q1 Net-60 deals
     slipped past 75 days overdue, causing $38k in working-capital drag.)

2. Uncapped Liability Conflict (Section 9.1)
   - Draft v2: Imposes uncapped liability with no consequential damages exclusion.
   - Prior Rule (`client-acme-notes.md`): "Never accept uncapped liability.
     Liability must be capped at 12 months of fees paid."

Recommended redlines:
- Counter Section 4.1 with Net-30.
- Counter Section 9.1 with a 12-month fees-paid liability cap.
```

---

### Follow-up Turn (Mode 3: Silent Passive Capture + Undo)

```text
User:
Good catch. Final rule for all 2026 deals: reject termination-for-convenience
clauses on annual contracts too.

Claude:
Got it — I'll flag Section 11.1 (30-day termination for convenience) alongside
the Net-60 and uncapped liability redlines in your response to Northstar.

[Déjà Vu logged: Reject termination-for-convenience on annual contracts — reply "undo last log" to remove]
```
