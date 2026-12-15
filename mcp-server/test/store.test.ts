import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSafeFts5Query } from "../src/db.js";
import { DecisionStore } from "../src/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLES_DIR = path.resolve(__dirname, "../../examples/decisions");

function createTempStoreWithExamples(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dejavu-test-"));
  for (const file of fs.readdirSync(EXAMPLES_DIR)) {
    if (file.endsWith(".md")) {
      fs.copyFileSync(path.join(EXAMPLES_DIR, file), path.join(tmpDir, file));
    }
  }
  return tmpDir;
}

describe("Déjà Vu DecisionStore & SQLite FTS5", () => {
  let tmpDir: string;
  let store: DecisionStore;

  beforeEach(() => {
    tmpDir = createTempStoreWithExamples();
    store = new DecisionStore(tmpDir);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("indexes all 4 sample files from examples/decisions/ cleanly", () => {
    const stats = store.listStats();
    assert.equal(stats.total, 4);
    assert.equal(stats.by_status.active, 4);
    assert.equal(stats.by_status.superseded, 0);
    assert.equal(stats.by_status.reversed, 0);
    assert.equal(stats.by_type.concession, 1);
    assert.equal(stats.by_type.pricing, 1);
    assert.equal(stats.by_type.product, 1);
    assert.equal(stats.by_type.escalation, 1);
    assert.ok(fs.existsSync(path.join(tmpDir, "index.db")));
  });

  it("finds DEC-2026-014 via synonyms in <50ms with compact payload (<1,000 tokens)", () => {
    const result = store.searchDecisions({
      queries: [
        "net 60",
        "60 days",
        "payment terms",
        "delayed payment",
        "invoice terms",
      ],
      include_inactive: false,
      limit: 5,
    });

    assert.equal(result.total_indexed, 4);
    assert.ok(result.results.length >= 1, "Expected at least 1 match");
    assert.equal(result.results[0].id, "DEC-2026-014");
    assert.ok(
      result.match_ms < 50,
      `Expected search under 50ms, got ${result.match_ms}ms`
    );

    // Approximate token budget check (~4 chars/token; 1,000 tokens ~= 4,000 chars)
    const payload = JSON.stringify(result);
    const estimatedTokens = Math.ceil(payload.length / 4);
    assert.ok(
      estimatedTokens < 1000,
      `Expected compact payload <1000 tokens, got ~${estimatedTokens} tokens`
    );
  });

  it("sanitizes FTS5 special characters without throwing", () => {
    assert.equal(buildSafeFts5Query(["$?!---\"\"***^^^()"]), null);

    const trickyQueries = [
      '"net-60" $25k?',
      "payment-terms (enterprise) OR NOT *",
      "14-day? ^free$ :trial:",
      "---$$$???",
    ];

    const result = store.searchDecisions({
      queries: trickyQueries,
      include_inactive: false,
      limit: 5,
    });

    assert.ok(Array.isArray(result.results));
    assert.ok(
      result.results.some((r) => r.id === "DEC-2026-014"),
      "Expected sanitized query to still match DEC-2026-014"
    );

    const symbolOnly = store.searchDecisions({
      queries: ["$$$???\"\"---"],
      include_inactive: false,
      limit: 5,
    });
    assert.deepEqual(symbolOnly.results, []);
  });

  it("supersedes old decision in Markdown frontmatter and hides it from default active searches", () => {
    const saved = store.saveDecision({
      title: "Allow Net 60 Above $15k After Series A Credit Line",
      type: "concession",
      domain: "contract-negotiation",
      supersedes: "DEC-2026-014",
      date: "2026-11-01",
      deal_context: "Post-Series A policy update with $2M AR credit facility",
      tags: ["payment-terms", "net-60", "enterprise"],
      verdict:
        "Allow Net 60 on annual contracts >= $15k ACV with auto-ACH enrollment.",
      give: "Net 60 payment terms on >= $15k ACV annual contracts.",
      get: "Mandatory auto-ACH or corporate card on file plus annual upfront commitment.",
      rejected_alternatives: [
        {
          option: "Net 60 with manual check payments",
          reason: "Manual checks still risk >75-day collections lag.",
        },
      ],
      assumptions: [
        {
          assumption: "Cash runway exceeds 18 months with active AR credit line.",
          revisit_if: "AR overdue rate exceeds 5% of quarterly billings.",
        },
      ],
    });

    assert.equal(saved.id, "DEC-2026-028");
    assert.equal(saved.superseded_id, "DEC-2026-014");
    assert.ok(fs.existsSync(saved.file_path));

    // Verify DEC-2026-014 frontmatter on disk was flipped to status: superseded
    const oldDecision = store.getDecision("DEC-2026-014");
    assert.ok(oldDecision);
    assert.equal(oldDecision.status, "superseded");
    assert.match(oldDecision.raw_markdown, /^status:\s*superseded$/m);
    assert.match(oldDecision.raw_markdown, /Superseded by DEC-2026-028/);

    // Default active search must exclude DEC-2026-014 and return DEC-2026-028
    const activeSearch = store.searchDecisions({
      queries: ["net 60", "payment terms"],
      include_inactive: false,
      limit: 5,
    });
    assert.ok(activeSearch.results.some((r) => r.id === "DEC-2026-028"));
    assert.ok(
      !activeSearch.results.some((r) => r.id === "DEC-2026-014"),
      "Superseded decision should be excluded from default active search"
    );

    // include_inactive: true must return both
    const allSearch = store.searchDecisions({
      queries: ["net 60", "payment terms"],
      include_inactive: true,
      limit: 5,
    });
    assert.ok(allSearch.results.some((r) => r.id === "DEC-2026-028"));
    assert.ok(allSearch.results.some((r) => r.id === "DEC-2026-014"));

    const stats = store.listStats();
    assert.equal(stats.total, 5);
    assert.equal(stats.by_status.active, 4);
    assert.equal(stats.by_status.superseded, 1);
  });

  it("updates decision status with a dated note and fetches full decision by ID", () => {
    const updated = store.updateDecisionStatus({
      id: "DEC-2026-019",
      status: "reversed",
      note: "Zero-touch onboarding launched; re-enabling 14-day trial.",
    });

    assert.equal(updated.previous_status, "active");
    assert.equal(updated.status, "reversed");

    const full = store.getDecision("DEC-2026-019");
    assert.ok(full);
    assert.equal(full.status, "reversed");
    assert.match(full.body, /Zero-touch onboarding launched/);
    assert.equal(store.getDecision("DEC-2099-999"), null);
  });
});
