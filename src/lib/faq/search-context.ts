import { z } from "zod";
import { activityNamesSchema } from "@/app/catalog/activity-checks";
import { resolveDates } from "@/app/catalog/browse";
import type { CurrentSearch } from "@/app/catalog/current-search";

const date = z.iso.date();
const query = z.string().max(1000);
const partySize = z.number().int().positive();
const budget = z.number().min(0);
const preferences = {
  dateMode: z.enum(["window", "departure"]),
  relativeDates: z.enum(["this-month", "next-month"]),
  budgetScope: z.enum(["person", "party"]),
  mood: z.enum(["party", "relax", "nature", "culture", "history"]),
  feature: z.enum(["cheapest", "earliest"]),
};

export const currentSearchSchema = z.strictObject({
  query: query.optional(),
  requiredActivities: activityNamesSchema.optional(),
  from: date.optional(),
  to: date.optional(),
  budgetEur: budget.optional(),
  ...z.object(preferences).partial().shape,
  partySize,
  referenceDate: date,
}).refine(({ from, to }) => !from || !to || from <= to, "End date must be on or after start date");

export const searchChangesSchema = z.strictObject({
  query: query.trim().min(1).nullable(),
  requiredActivities: activityNamesSchema.nullable(),
  from: date.nullable(),
  to: date.nullable(),
  budgetEur: budget.nullable(),
  partySize,
  dateMode: preferences.dateMode.nullable(),
  relativeDates: preferences.relativeDates.nullable(),
  budgetScope: preferences.budgetScope.nullable(),
  mood: preferences.mood.nullable(),
  feature: preferences.feature.nullable(),
}).partial();

export const chatHistorySchema = z.array(z.object({
  question: z.string().max(1000),
  answer: z.string().max(4000),
  cards: z.array(z.object({
    tripId: z.int().positive(), departureId: z.string().max(80),
  })).max(3).optional(),
})).max(8);

export type ChatHistory = z.infer<typeof chatHistorySchema>;

export function applySearchChanges(current: CurrentSearch, changes: z.infer<typeof searchChangesSchema>) {
  const replacingRelativeDates = current.relativeDates &&
    (changes.from !== undefined || changes.to !== undefined);
  const next = { ...current, ...(replacingRelativeDates && resolveDates(current)), ...changes };
  // Explicit dates replace a relative preset, and a new preset replaces absolute dates.
  if (changes.relativeDates) {
    if (changes.from || changes.to) return null;
    delete next.from;
    delete next.to;
  } else if (changes.from !== undefined || changes.to !== undefined) {
    delete next.relativeDates;
  }
  for (const key of Object.keys(changes) as (keyof typeof changes)[]) {
    if (changes[key] === null) delete next[key];
  }
  const parsed = currentSearchSchema.safeParse(next);
  return parsed.success ? parsed.data : null;
}
