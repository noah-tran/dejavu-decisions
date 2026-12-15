import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import matter from "gray-matter";
import { DecisionIndexDb } from "./db.js";
import {
  DecisionStatusSchema,
  DecisionTypeSchema,
  SaveDecisionInputSchema,
  SearchDecisionsInputSchema,
  UpdateDecisionStatusInputSchema,
  type DecisionRecord,
  type DecisionStatus,
  type DecisionType,
  type SaveDecisionInput,
  type SearchDecisionsInput,
  type SearchDecisionsResult,
  type StoreStats,
  type UpdateDecisionStatusInput,
} from "./types.js";

export function resolveStorePath(overridePath?: string): string {
  const raw =
    overridePath ??
    process.env.DEJAVU_STORE_PATH ??
    path.join(os.homedir(), ".dejavu", "decisions");

  if (raw === "~") {
    return os.homedir();
  }
  if (raw.startsWith("~/") || raw.startsWith("~\\")) {
    return path.join(os.homedir(), raw.slice(2));
  }
  return path.resolve(raw);
}

function normalizeDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function extractVerdict(body: string): string {
  const match = body.match(
    /^##\s+Verdict\s*\r?\n+([\s\S]*?)(?=\r?\n##\s+|$)/im
  );
  if (!match) {
    const firstLine = body
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0 && !l.startsWith("#"));
    return (firstLine ?? "").slice(0, 240);
  }
  return match[1]
    .replace(/\r?\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "decision"
  );
}

function yamlEscape(value: string): string {
  if (/[:#[\]{}&*!|>'"%@`,?]/.test(value) || value.trim() !== value) {
    return JSON.stringify(value);
  }
  return value;
}

function serializeDecisionMarkdown(
  frontmatter: {
    id: string;
    title: string;
    type: DecisionType;
    domain: string;
    status: DecisionStatus;
    supersedes: string | null;
    date: string;
    deal_context?: string;
    tags: string[];
  },
  body: string
): string {
  const lines = [
    "---",
    `id: ${frontmatter.id}`,
    `title: ${yamlEscape(frontmatter.title)}`,
    `type: ${frontmatter.type}`,
    `domain: ${yamlEscape(frontmatter.domain)}`,
    `status: ${frontmatter.status}`,
    `supersedes: ${frontmatter.supersedes ?? "null"}`,
    `date: ${frontmatter.date}`,
  ];

  if (frontmatter.deal_context) {
    lines.push(`deal_context: ${JSON.stringify(frontmatter.deal_context)}`);
  }

  lines.push(`tags: [${frontmatter.tags.map(yamlEscape).join(", ")}]`);
  lines.push("---", "", body.trim(), "");
  return lines.join("\n");
}

export function parseDecisionFile(filePath: string): DecisionRecord | null {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = matter(raw);
    const data = parsed.data as Record<string, unknown>;

    const id = typeof data.id === "string" ? data.id.trim() : "";
    const title = typeof data.title === "string" ? data.title.trim() : "";
    if (!id || !title) {
      return null;
    }

    const typeResult = DecisionTypeSchema.safeParse(data.type);
    const type: DecisionType = typeResult.success ? typeResult.data : "product";

    const statusResult = DecisionStatusSchema.safeParse(data.status);
    const status: DecisionStatus = statusResult.success
      ? statusResult.data
      : "active";

    const domain =
      typeof data.domain === "string" && data.domain.trim()
        ? data.domain.trim()
        : "general";

    const supersedes =
      typeof data.supersedes === "string" && data.supersedes.trim()
        ? data.supersedes.trim()
        : null;

    const date = normalizeDate(data.date);

    const dealContext =
      typeof data.deal_context === "string" && data.deal_context.trim()
        ? data.deal_context.trim()
        : undefined;

    const tags = Array.isArray(data.tags)
      ? data.tags.map((t) => String(t).trim()).filter(Boolean)
      : [];

    const body = parsed.content.trim();
    const verdict = extractVerdict(body);

    return {
      id,
      title,
      type,
      domain,
      status,
      supersedes,
      date,
      deal_context: dealContext,
      tags,
      file_path: filePath,
      verdict,
      body,
      raw_markdown: raw,
    };
  } catch {
    return null;
  }
}

export class DecisionStore {
  public readonly storePath: string;
  private db: DecisionIndexDb;

  constructor(storePath?: string) {
    this.storePath = resolveStorePath(storePath);
    fs.mkdirSync(this.storePath, { recursive: true });
    this.db = new DecisionIndexDb(this.storePath);
    this.sync();
  }

  sync(): void {
    this.db.sync(parseDecisionFile);
  }

  searchDecisions(input: SearchDecisionsInput): SearchDecisionsResult {
    const validated = SearchDecisionsInputSchema.parse(input);
    this.sync();
    return this.db.search(validated.queries, {
      includeInactive: validated.include_inactive,
      type: validated.type,
      limit: validated.limit,
    });
  }

  getDecision(id: string): DecisionRecord | null {
    this.sync();
    const filePath = this.db.getFilePathById(id.trim());
    if (!filePath || !fs.existsSync(filePath)) {
      return null;
    }
    return parseDecisionFile(filePath);
  }

  private generateNextId(year: string): string {
    const ids = this.db.getAllIds();
    const prefix = `DEC-${year}-`;
    let maxSeq = 0;

    for (const id of ids) {
      if (id.toUpperCase().startsWith(prefix)) {
        const suffix = Number.parseInt(id.slice(prefix.length), 10);
        if (!Number.isNaN(suffix) && suffix > maxSeq) {
          maxSeq = suffix;
        }
      }
    }

    const nextSeq = String(maxSeq + 1).padStart(3, "0");
    return `${prefix}${nextSeq}`;
  }

  saveDecision(input: SaveDecisionInput): {
    id: string;
    file_path: string;
    status: DecisionStatus;
    superseded_id: string | null;
  } {
    const validated = SaveDecisionInputSchema.parse(input);
    this.sync();

    const date = validated.date ?? new Date().toISOString().slice(0, 10);
    const year = date.slice(0, 4);
    const id = this.generateNextId(year);

    const supersedesId = validated.supersedes?.trim() || null;
    let supersededTarget: DecisionRecord | null = null;
    if (supersedesId) {
      supersededTarget = this.getDecision(supersedesId);
      if (!supersededTarget) {
        throw new Error(
          `Cannot supersede '${supersedesId}': decision ID not found in store.`
        );
      }
    }

    const bodySections: string[] = [];
    bodySections.push(`## Verdict\n${validated.verdict}`);

    if (validated.give || validated.get) {
      const giveGetLines = ["## Give–Get / Trade-off"];
      if (validated.give) giveGetLines.push(`- **Give:** ${validated.give}`);
      if (validated.get) giveGetLines.push(`- **Get:** ${validated.get}`);
      bodySections.push(giveGetLines.join("\n"));
    }

    if (validated.rejected_alternatives.length > 0) {
      const rejectedLines = [
        "## Rejected Alternatives",
        ...validated.rejected_alternatives.map(
          (alt) => `- **${alt.option}:** ${alt.reason}`
        ),
      ];
      bodySections.push(rejectedLines.join("\n"));
    }

    const assumptionLines = [
      "## Assumptions & Revisit Triggers",
      ...validated.assumptions.flatMap((a) => [
        `- **Assumption:** ${a.assumption}`,
        `- **Revisit if:** ${a.revisit_if}`,
      ]),
    ];
    bodySections.push(assumptionLines.join("\n"));

    const markdown = serializeDecisionMarkdown(
      {
        id,
        title: validated.title,
        type: validated.type,
        domain: validated.domain,
        status: "active",
        supersedes: supersededTarget?.id ?? null,
        date,
        deal_context: validated.deal_context,
        tags: validated.tags,
      },
      bodySections.join("\n\n")
    );

    const filename = `${id}-${slugify(validated.title)}.md`;
    const filePath = path.join(this.storePath, filename);
    fs.writeFileSync(filePath, markdown, "utf8");

    if (supersededTarget) {
      this.updateDecisionStatus({
        id: supersededTarget.id,
        status: "superseded",
        note: `Superseded by ${id}.`,
      });
    } else {
      this.sync();
    }

    return {
      id,
      file_path: filePath,
      status: "active",
      superseded_id: supersededTarget?.id ?? null,
    };
  }

  updateDecisionStatus(input: UpdateDecisionStatusInput): {
    id: string;
    previous_status: DecisionStatus;
    status: DecisionStatus;
    file_path: string;
  } {
    const validated = UpdateDecisionStatusInputSchema.parse(input);
    this.sync();

    const record = this.getDecision(validated.id);
    if (!record) {
      throw new Error(`Decision '${validated.id}' not found.`);
    }

    const today = new Date().toISOString().slice(0, 10);
    let updatedBody = record.body;
    if (validated.note) {
      updatedBody = `${updatedBody}\n\n> **Status Update (${today}):** Marked \`${validated.status}\` — ${validated.note}`;
    }

    const updatedMarkdown = serializeDecisionMarkdown(
      {
        id: record.id,
        title: record.title,
        type: record.type,
        domain: record.domain,
        status: validated.status,
        supersedes: record.supersedes,
        date: record.date,
        deal_context: record.deal_context,
        tags: record.tags,
      },
      updatedBody
    );

    fs.writeFileSync(record.file_path, updatedMarkdown, "utf8");
    this.sync();

    return {
      id: record.id,
      previous_status: record.status,
      status: validated.status,
      file_path: record.file_path,
    };
  }

  listStats(): StoreStats {
    this.sync();
    return this.db.getStats();
  }

  close(): void {
    this.db.close();
  }
}
