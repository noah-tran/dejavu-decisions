#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { DecisionStore } from "./store.js";
import {
  AssumptionTriggerSchema,
  DecisionStatusSchema,
  DecisionTypeSchema,
  GetDecisionInputSchema,
  RejectedAlternativeSchema,
  SaveDecisionInputSchema,
  SearchDecisionsInputSchema,
  UpdateDecisionStatusInputSchema,
} from "./types.js";

const store = new DecisionStore();

const server = new McpServer({
  name: "dejavu",
  version: "1.0.0",
});

server.tool(
  "search_decisions",
  "Search local decision logs using 1-6 expanded keywords/phrases via SQLite FTS5 BM25. Returns up to 5 compact cards (~40-50 tokens each).",
  {
    queries: z
      .array(z.string().min(1))
      .min(1)
      .max(6)
      .describe("1-6 expanded domain keywords or phrases"),
    include_inactive: z
      .boolean()
      .optional()
      .describe("Include superseded/reversed decisions (default: false)"),
    type: DecisionTypeSchema.optional().describe(
      "Optional filter: concession | pricing | product | escalation"
    ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(5)
      .optional()
      .describe("Max compact cards to return (1-5, default: 5)"),
  },
  async (args) => {
    const parsed = SearchDecisionsInputSchema.parse(args);
    const result = store.searchDecisions(parsed);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "get_decision",
  "Fetch full Markdown body and metadata for one decision ID. Call only for the top 1-2 matches from search_decisions.",
  {
    id: z.string().min(3).describe("Decision ID (e.g., DEC-2026-014)"),
  },
  async (args) => {
    const parsed = GetDecisionInputSchema.parse(args);
    const record = store.getDecision(parsed.id);
    if (!record) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify({ error: `Decision '${parsed.id}' not found.` }),
          },
        ],
      };
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              id: record.id,
              title: record.title,
              type: record.type,
              domain: record.domain,
              status: record.status,
              supersedes: record.supersedes,
              date: record.date,
              deal_context: record.deal_context ?? null,
              tags: record.tags,
              file_path: record.file_path,
              markdown: record.body,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "save_decision",
  "Save a new decision Markdown file with sequential ID (DEC-YYYY-NNN). Automatically marks any superseded decision as superseded and refreshes SQLite index.",
  {
    title: z.string().min(3).max(160).describe("Short descriptive title"),
    type: DecisionTypeSchema.describe(
      "concession | pricing | product | escalation"
    ),
    domain: z
      .string()
      .min(2)
      .max(80)
      .describe("Kebab-case domain (e.g., contract-negotiation)"),
    supersedes: z
      .string()
      .nullable()
      .optional()
      .describe("Optional existing Decision ID this decision replaces"),
    date: z
      .string()
      .optional()
      .describe("Optional YYYY-MM-DD date (defaults to today)"),
    deal_context: z
      .string()
      .optional()
      .describe("Optional 1-line deal or product context"),
    tags: z.array(z.string()).min(1).max(10).describe("1-10 search tags"),
    verdict: z.string().min(5).max(400).describe("1-line clear ruling"),
    give: z
      .string()
      .optional()
      .describe("What was conceded (Give–Get trade-off)"),
    get: z
      .string()
      .optional()
      .describe("What was received in return (Give–Get trade-off)"),
    rejected_alternatives: z
      .array(RejectedAlternativeSchema)
      .optional()
      .describe("Rejected options and why each was rejected"),
    assumptions: z
      .array(AssumptionTriggerSchema)
      .min(1)
      .describe("Original assumptions and explicit revisit triggers"),
  },
  async (args) => {
    const parsed = SaveDecisionInputSchema.parse(args);
    const saved = store.saveDecision(parsed);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(saved, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "update_decision_status",
  "Update a decision's lifecycle status (active | superseded | reversed) in its Markdown frontmatter and append an optional dated note.",
  {
    id: z.string().min(3).describe("Decision ID (e.g., DEC-2026-014)"),
    status: DecisionStatusSchema.describe("active | superseded | reversed"),
    note: z
      .string()
      .optional()
      .describe("Optional dated note explaining why the status changed"),
  },
  async (args) => {
    const parsed = UpdateDecisionStatusInputSchema.parse(args);
    const updated = store.updateDecisionStatus(parsed);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(updated, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "list_stats",
  "Return decision counts by status and type along with the active local store path.",
  {},
  async () => {
    const stats = store.listStats();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(stats, null, 2),
        },
      ],
    };
  }
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const shutdown = () => {
  try {
    store.close();
  } catch {
    // ignore close errors during shutdown
  }
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

main().catch((error) => {
  console.error("Failed to start Déjà Vu MCP server:", error);
  store.close();
  process.exit(1);
});
