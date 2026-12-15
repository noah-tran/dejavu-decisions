import { z } from "zod";

export const DecisionTypeSchema = z.enum([
  "concession",
  "pricing",
  "product",
  "escalation",
]);
export type DecisionType = z.infer<typeof DecisionTypeSchema>;

export const DecisionStatusSchema = z.enum([
  "active",
  "superseded",
  "reversed",
]);
export type DecisionStatus = z.infer<typeof DecisionStatusSchema>;

export const SearchDecisionsInputSchema = z.object({
  queries: z
    .array(z.string().trim().min(1))
    .min(1, "Provide at least 1 search query")
    .max(6, "Provide at most 6 expanded queries"),
  include_inactive: z.boolean().optional().default(false),
  type: DecisionTypeSchema.optional(),
  limit: z.number().int().min(1).max(5).optional().default(5),
});
export type SearchDecisionsInput = z.infer<typeof SearchDecisionsInputSchema>;

export const GetDecisionInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(3, "Decision ID is required (e.g., DEC-2026-014)"),
});
export type GetDecisionInput = z.infer<typeof GetDecisionInputSchema>;

export const RejectedAlternativeSchema = z.object({
  option: z.string().trim().min(1),
  reason: z.string().trim().min(1),
});

export const AssumptionTriggerSchema = z.object({
  assumption: z.string().trim().min(1),
  revisit_if: z.string().trim().min(1),
});

export const SaveDecisionInputSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    type: DecisionTypeSchema,
    domain: z.string().trim().min(2).max(80),
    supersedes: z.string().trim().min(3).nullable().optional(),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
      .optional(),
    deal_context: z.string().trim().max(240).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).min(1).max(10),
    verdict: z.string().trim().min(5).max(400),
    give: z.string().trim().max(400).optional(),
    get: z.string().trim().max(400).optional(),
    rejected_alternatives: z.array(RejectedAlternativeSchema).default([]),
    assumptions: z.array(AssumptionTriggerSchema).min(1),
  })
  .refine(
    (data) =>
      Boolean(data.give && data.get) || data.rejected_alternatives.length > 0,
    {
      message:
        "Decision must include either a Give–Get trade-off (both give and get) or at least one rejected alternative.",
    }
  );
export type SaveDecisionInput = z.infer<typeof SaveDecisionInputSchema>;

export const UpdateDecisionStatusInputSchema = z.object({
  id: z.string().trim().min(3),
  status: DecisionStatusSchema,
  note: z.string().trim().max(400).optional(),
});
export type UpdateDecisionStatusInput = z.infer<
  typeof UpdateDecisionStatusInputSchema
>;

export interface DecisionFrontmatter {
  id: string;
  title: string;
  type: DecisionType;
  domain: string;
  status: DecisionStatus;
  supersedes: string | null;
  date: string;
  deal_context?: string;
  tags: string[];
}

export interface DecisionRecord extends DecisionFrontmatter {
  file_path: string;
  verdict: string;
  body: string;
  raw_markdown: string;
}

export interface CompactDecisionCard {
  id: string;
  date: string;
  type: DecisionType;
  status: DecisionStatus;
  title: string;
  verdict: string;
  tags: string[];
  match_ms: number;
}

export interface SearchDecisionsResult {
  results: CompactDecisionCard[];
  total_indexed: number;
  match_ms: number;
}

export interface StoreStats {
  store_path: string;
  total: number;
  by_status: Record<DecisionStatus, number>;
  by_type: Record<DecisionType, number>;
}
