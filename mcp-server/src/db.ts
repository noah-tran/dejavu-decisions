import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import type {
  CompactDecisionCard,
  DecisionRecord,
  DecisionStatus,
  DecisionType,
  SearchDecisionsResult,
  StoreStats,
} from "./types.js";

const FTS5_RESERVED = new Set(["AND", "OR", "NOT", "NEAR"]);

/**
 * Sanitizes an array of natural-language query strings into a safe FTS5 MATCH expression.
 * Strips/replaces all FTS5 syntax characters (quotes, hyphens, $, ?, *, ^, parens, etc.)
 * so malformed user queries never crash SQLite.
 */
export function buildSafeFts5Query(queries: string[]): string | null {
  const clauses: string[] = [];

  for (const raw of queries) {
    // Keep unicode letters, numbers, and whitespace; replace punctuation/symbols with spaces
    const cleaned = raw
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleaned) continue;

    const tokens = cleaned
      .split(" ")
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !FTS5_RESERVED.has(t.toUpperCase()));

    if (tokens.length === 0) continue;

    if (tokens.length === 1) {
      const tok = tokens[0];
      clauses.push(tok.length >= 2 ? `"${tok}"*` : `"${tok}"`);
    } else {
      const phrase = `"${tokens.join(" ")}"`;
      const allTerms = tokens
        .map((t) => (t.length >= 2 ? `"${t}"*` : `"${t}"`))
        .join(" AND ");
      clauses.push(`(${phrase} OR (${allTerms}))`);
    }
  }

  if (clauses.length === 0) {
    return null;
  }

  return clauses.join(" OR ");
}

interface IndexedFileRow {
  id: string;
  file_path: string;
  mtime_ms: number;
  size: number;
}

export class DecisionIndexDb {
  private db: Database.Database;
  private storePath: string;

  constructor(storePath: string) {
    this.storePath = storePath;
    fs.mkdirSync(storePath, { recursive: true });
    const dbPath = path.join(storePath, "index.db");
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS decisions_meta (
        id TEXT PRIMARY KEY,
        file_path TEXT UNIQUE NOT NULL,
        mtime_ms REAL NOT NULL,
        size INTEGER NOT NULL,
        title TEXT NOT NULL,
        type TEXT NOT NULL,
        domain TEXT NOT NULL,
        status TEXT NOT NULL,
        supersedes TEXT,
        date TEXT NOT NULL,
        deal_context TEXT,
        tags TEXT NOT NULL,
        verdict TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS decisions_fts USING fts5(
        id UNINDEXED,
        title,
        verdict,
        tags,
        domain,
        deal_context,
        body,
        tokenize = 'unicode61'
      );
    `);
  }

  /**
   * Incrementally synchronizes Markdown files in storePath with SQLite FTS5 using file mtime & size.
   */
  sync(parseFile: (filePath: string) => DecisionRecord | null): void {
    if (!fs.existsSync(this.storePath)) {
      fs.mkdirSync(this.storePath, { recursive: true });
    }

    const entries = fs.readdirSync(this.storePath, { withFileTypes: true });
    const diskFiles = new Map<string, { mtimeMs: number; size: number }>();

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      const fullPath = path.join(this.storePath, entry.name);
      const stat = fs.statSync(fullPath);
      diskFiles.set(fullPath, { mtimeMs: stat.mtimeMs, size: stat.size });
    }

    const existingRows = this.db
      .prepare("SELECT id, file_path, mtime_ms, size FROM decisions_meta")
      .all() as IndexedFileRow[];

    const existingByPath = new Map<string, IndexedFileRow>();
    for (const row of existingRows) {
      existingByPath.set(row.file_path, row);
    }

    const toDelete: IndexedFileRow[] = [];
    for (const row of existingRows) {
      if (!diskFiles.has(row.file_path)) {
        toDelete.push(row);
      }
    }

    const toUpsert: Array<{
      record: DecisionRecord;
      mtimeMs: number;
      size: number;
      oldId?: string;
    }> = [];

    for (const [filePath, stat] of diskFiles.entries()) {
      const existing = existingByPath.get(filePath);
      if (
        existing &&
        existing.mtime_ms === stat.mtimeMs &&
        existing.size === stat.size
      ) {
        continue;
      }

      const record = parseFile(filePath);
      if (!record) continue;

      toUpsert.push({
        record,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        oldId: existing?.id,
      });
    }

    if (toDelete.length === 0 && toUpsert.length === 0) {
      return;
    }

    const deleteMetaStmt = this.db.prepare(
      "DELETE FROM decisions_meta WHERE id = ?"
    );
    const deleteFtsStmt = this.db.prepare(
      "DELETE FROM decisions_fts WHERE id = ?"
    );
    const insertMetaStmt = this.db.prepare(`
      INSERT OR REPLACE INTO decisions_meta (
        id, file_path, mtime_ms, size, title, type, domain, status,
        supersedes, date, deal_context, tags, verdict
      ) VALUES (
        @id, @file_path, @mtime_ms, @size, @title, @type, @domain, @status,
        @supersedes, @date, @deal_context, @tags, @verdict
      )
    `);
    const insertFtsStmt = this.db.prepare(`
      INSERT INTO decisions_fts (id, title, verdict, tags, domain, deal_context, body)
      VALUES (@id, @title, @verdict, @tags, @domain, @deal_context, @body)
    `);

    const tx = this.db.transaction(() => {
      for (const row of toDelete) {
        deleteMetaStmt.run(row.id);
        deleteFtsStmt.run(row.id);
      }

      for (const item of toUpsert) {
        if (item.oldId && item.oldId !== item.record.id) {
          deleteMetaStmt.run(item.oldId);
          deleteFtsStmt.run(item.oldId);
        }
        deleteFtsStmt.run(item.record.id);

        insertMetaStmt.run({
          id: item.record.id,
          file_path: item.record.file_path,
          mtime_ms: item.mtimeMs,
          size: item.size,
          title: item.record.title,
          type: item.record.type,
          domain: item.record.domain,
          status: item.record.status,
          supersedes: item.record.supersedes,
          date: item.record.date,
          deal_context: item.record.deal_context ?? "",
          tags: JSON.stringify(item.record.tags),
          verdict: item.record.verdict,
        });

        insertFtsStmt.run({
          id: item.record.id,
          title: item.record.title,
          verdict: item.record.verdict,
          tags: item.record.tags.join(" "),
          domain: item.record.domain,
          deal_context: item.record.deal_context ?? "",
          body: item.record.body,
        });
      }
    });

    tx();
  }

  search(
    queries: string[],
    options: { includeInactive: boolean; type?: DecisionType; limit: number }
  ): SearchDecisionsResult {
    const start = performance.now();
    const totalRow = this.db
      .prepare("SELECT COUNT(*) as count FROM decisions_meta")
      .get() as { count: number };
    const totalIndexed = totalRow.count;

    const ftsQuery = buildSafeFts5Query(queries);
    if (!ftsQuery || totalIndexed === 0) {
      const matchMs = Number((performance.now() - start).toFixed(2));
      return { results: [], total_indexed: totalIndexed, match_ms: matchMs };
    }

    const whereClauses: string[] = ["decisions_fts MATCH @ftsQuery"];
    const params: Record<string, unknown> = {
      ftsQuery,
      limit: Math.min(Math.max(options.limit, 1), 5),
    };

    if (!options.includeInactive) {
      whereClauses.push("m.status = 'active'");
    }
    if (options.type) {
      whereClauses.push("m.type = @type");
      params.type = options.type;
    }

    // Weight title (5.0), verdict (3.0), tags (3.0), domain (1.5), deal_context (1.0), body (1.0)
    const sql = `
      SELECT
        m.id,
        m.date,
        m.type,
        m.status,
        m.title,
        m.verdict,
        m.tags,
        bm25(decisions_fts, 0.0, 5.0, 3.0, 3.0, 1.5, 1.0, 1.0) AS rank
      FROM decisions_fts
      JOIN decisions_meta m ON m.id = decisions_fts.id
      WHERE ${whereClauses.join(" AND ")}
      ORDER BY rank ASC, m.date DESC
      LIMIT @limit
    `;

    const rows = this.db.prepare(sql).all(params) as Array<{
      id: string;
      date: string;
      type: DecisionType;
      status: DecisionStatus;
      title: string;
      verdict: string;
      tags: string;
    }>;

    const matchMs = Number((performance.now() - start).toFixed(2));
    const results: CompactDecisionCard[] = rows.map((row) => ({
      id: row.id,
      date: row.date,
      type: row.type,
      status: row.status,
      title: row.title,
      verdict: row.verdict,
      tags: JSON.parse(row.tags) as string[],
      match_ms: matchMs,
    }));

    return {
      results,
      total_indexed: totalIndexed,
      match_ms: matchMs,
    };
  }

  getFilePathById(id: string): string | null {
    const row = this.db
      .prepare("SELECT file_path FROM decisions_meta WHERE UPPER(id) = UPPER(?)")
      .get(id) as { file_path: string } | undefined;
    return row?.file_path ?? null;
  }

  getAllIds(): string[] {
    const rows = this.db
      .prepare("SELECT id FROM decisions_meta")
      .all() as Array<{ id: string }>;
    return rows.map((r) => r.id);
  }

  getStats(): StoreStats {
    const statusCounts: Record<DecisionStatus, number> = {
      active: 0,
      superseded: 0,
      reversed: 0,
    };
    const typeCounts: Record<DecisionType, number> = {
      concession: 0,
      pricing: 0,
      product: 0,
      escalation: 0,
    };

    const statusRows = this.db
      .prepare("SELECT status, COUNT(*) as count FROM decisions_meta GROUP BY status")
      .all() as Array<{ status: DecisionStatus; count: number }>;
    for (const r of statusRows) {
      if (r.status in statusCounts) {
        statusCounts[r.status] = r.count;
      }
    }

    const typeRows = this.db
      .prepare("SELECT type, COUNT(*) as count FROM decisions_meta GROUP BY type")
      .all() as Array<{ type: DecisionType; count: number }>;
    for (const r of typeRows) {
      if (r.type in typeCounts) {
        typeCounts[r.type] = r.count;
      }
    }

    const total =
      statusCounts.active + statusCounts.superseded + statusCounts.reversed;

    return {
      store_path: this.storePath,
      total,
      by_status: statusCounts,
      by_type: typeCounts,
    };
  }

  close(): void {
    this.db.close();
  }
}
