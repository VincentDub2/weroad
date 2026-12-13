import { z } from "zod";
import { exclude, type Exclusions } from "./browse";
import type { createTripSearch, CurrentSearch, TripResult } from "./current-search";

export const activityNameSchema = z.string().trim().min(1).max(100);

export function activityKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export const activityNamesSchema = z.array(activityNameSchema).max(10).refine(
  names => new Set(names.map(activityKey)).size === names.length,
);

const evidenceSchema = z.strictObject({
  source: z.string().trim().min(1).max(50),
  text: z.string().trim().min(1).max(240),
});

const tripReviewSchema = z.strictObject({
  tripId: z.number().int().positive(),
  evidence: evidenceSchema.nullable(),
});

export const activityReviewsSchema = z.array(z.strictObject({
  activity: activityNameSchema,
  retrievalComplete: z.boolean().optional(),
  reviews: z.array(tripReviewSchema).max(50).refine(
    reviews => new Set(reviews.map(({ tripId }) => tripId)).size === reviews.length,
  ),
})).max(10).refine(checks => activityNamesSchema.safeParse(checks.map(check => check.activity)).success);

export const activityChecksSchema = z.array(activityReviewsSchema.element.extend({
  candidateIds: z.array(z.number().int().positive()).max(50).refine(
    ids => new Set(ids).size === ids.length,
  ),
})).max(10).refine(checks => activityNamesSchema.safeParse(checks.map(check => check.activity)).success);

export type ActivityChecks = z.infer<typeof activityChecksSchema>;
export type ActivityReviews = z.infer<typeof activityReviewsSchema>;

export function keepActivityChecks(requiredActivities: string[] | undefined, checks: ActivityChecks) {
  const active = new Set(requiredActivities?.map(activityKey));
  return checks.filter(({ activity }) => active.has(activityKey(activity)));
}

export function activityChecksIncomplete(
  requiredActivities: string[] | undefined,
  checks: ActivityChecks,
) {
  const byActivity = new Map(checks.map(check => [activityKey(check.activity), check]));
  return requiredActivities?.some(name => {
    const check = byActivity.get(activityKey(name));
    if (!check?.retrievalComplete || !check.candidateIds.length) return true;
    const reviewed = new Set(check.reviews.map(({ tripId }) => tripId));
    return check.candidateIds.some(id => !reviewed.has(id));
  }) ?? false;
}

export function searchWithActivityChecks(
  search: ReturnType<typeof createTripSearch>,
  filters: CurrentSearch,
  checks: ActivityChecks,
  exclusions?: Exclusions,
): TripResult[] {
  const results = search(filters, exclusions);
  if (!filters.requiredActivities?.length) return results;

  const verified = new Map(checks.map(({ activity, reviews }) => [
    activityKey(activity), new Map(reviews.map(({ tripId, evidence }) => [tripId, evidence])),
  ]));
  const required = filters.requiredActivities.map(activity => [activity, verified.get(activityKey(activity))] as const);
  return results.flatMap(trip => {
    const activityEvidence = required.flatMap(([activity, evidenceByTrip]) => {
      const evidence = evidenceByTrip?.get(trip.id);
      return evidence ? [{ activity, ...evidence }] : [];
    });
    if (activityEvidence.length !== required.length) {
      exclude(exclusions, "activity", trip.departures.length);
      return [];
    }
    return [{ ...trip, activityEvidence }];
  });
}

export function activityVerificationNotice(hasMatches: boolean) {
  return hasMatches ? "Activity checks are incomplete. Showing verified matches."
    : "Activity checks are incomplete. No matches have been verified for your current filters.";
}
