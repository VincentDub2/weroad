import { z } from "zod";
import { activityNameSchema, activityKey, type ActivityChecks, type ActivityReviews } from "@/app/catalog/activity-checks";
import { createTripIndex, tripPassages } from "@/app/catalog/retrieval";
import { trips } from "@/app/catalog/sample-catalog";

const retrieve = createTripIndex(trips, true);
const passagesByTrip = new Map(trips.map(trip => [trip.id, tripPassages(trip)]));
const titles = new Map(trips.map(({ id, title }) => [id, title]));

export function findActivityCandidates(query: string) {
  return [...retrieve(query)].map(([tripId, { excerpts }]) => ({
    tripId,
    title: titles.get(tripId),
    excerpts: excerpts.slice(0, 3),
  }));
}

export function validateActivityEvidence(checks: ActivityReviews) {
  return checks.every(({ reviews }) => reviews.every(({ tripId, evidence }) => {
    const passages = passagesByTrip.get(tripId);
    if (!passages) return false;
    if (!evidence) return true;
    return passages.some(({ source, parts }) =>
      source === evidence.source && parts.some(part => part.includes(evidence.text)),
    );
  }));
}

export function mergeActivityChecks(
  requiredActivities: string[],
  current: ActivityChecks,
  incoming: ActivityReviews,
  retrievedByActivity: Map<string, Set<number>>,
): ActivityChecks {
  return requiredActivities.map(activity => {
    const key = activityKey(activity);
    const previous = current.find(check => activityKey(check.activity) === key);
    const update = incoming.find(check => activityKey(check.activity) === key);
    const allReviews = new Map(previous?.reviews.map(review => [review.tripId, review]));
    for (const review of update?.reviews ?? []) allReviews.set(review.tripId, review);
    const candidateIds = [...new Set([...previous?.candidateIds ?? [], ...retrievedByActivity.get(key) ?? [], ...allReviews.keys()])];
    return {
      activity, candidateIds, reviews: [...allReviews.values()],
      retrievalComplete: update?.retrievalComplete ?? previous?.retrievalComplete,
    };
  });
}

export const activityAdditionSchema = z.strictObject({
  activity: activityNameSchema,
  evidenceIds: z.array(z.string()).max(50).optional(),
  unsupportedTripIds: z.array(z.int().positive()).max(50).optional(),
  retrievalComplete: z.boolean().optional(),
});

// References live only for this turn. Only catalog passages enter saved checks.
export function activityEvidenceForTurn() {
  const prefix = "p" + crypto.randomUUID().slice(0, 8);
  const retrieved = new Map<string, Set<number>>();
  const passages = new Map<string, { activity: string; tripId: number; evidence: { source: string; text: string } }>();

  function find(activity: string, query = activity) {
    const key = activityKey(activity);
    const ids = retrieved.get(key) ?? new Set<number>();
    retrieved.set(key, ids);
    return findActivityCandidates(query).map(candidate => {
      ids.add(candidate.tripId);
      const excerpts = candidate.excerpts.map(evidence => {
        const ref = prefix + "-" + (passages.size + 1);
        passages.set(ref, { activity: key, tripId: candidate.tripId, evidence });
        return { ref, ...evidence };
      });
      return { ...candidate, excerpts };
    });
  }

  function resolve(current: string[], add: z.infer<typeof activityAdditionSchema>[], remove: string[]) {
    const active = new Map(current.map(name => [activityKey(name), name]));
    const incoming: ActivityReviews = [];
    for (const name of remove) {
      const key = activityKey(name);
      if (add.some(a => activityKey(a.activity) === key)) return { error: `Choose either addActivities or removeActivities for "${name}".` };
      if (!active.delete(key)) return { error: `Cannot remove inactive "${name}". Active requirements: ${current.join(", ") || "none"}.` };
    }
    for (const { activity, evidenceIds = [], unsupportedTripIds = [], retrievalComplete } of add) {
      const key = activityKey(activity);
      if (incoming.some(a => activityKey(a.activity) === key)) return { error: `Combine reviews for "${activity}" in one addActivities entry.` };
      if (!active.has(key)) active.set(key, activity);
      const reviews: ActivityReviews[number]["reviews"] = [];
      const supported = new Set<number>();
      for (const ref of evidenceIds) {
        const passage = passages.get(ref);
        if (!passage) {
          return { error: `Invalid ref "${ref}" for "${activity}". Copy a ref from findActivityEvidence for that activity this turn.` };
        }
        if (passage.activity !== key) {
          return { error: `Ref "${ref}" belongs to "${passage.activity}". Use findActivityEvidence for "${activity}".` };
        }
        // Validate every reference, but keep only the first selected passage per trip.
        if (supported.has(passage.tripId)) continue;
        supported.add(passage.tripId);
        reviews.push({ tripId: passage.tripId, evidence: passage.evidence });
      }
      for (const tripId of new Set(unsupportedTripIds)) {
        if (supported.has(tripId)) {
          return { error: `For trip ${tripId} and "${activity}", choose either evidenceIds or unsupportedTripIds.` };
        }
        if (!retrieved.get(key)?.has(tripId)) return { error: `Look up "${activity}" with findActivityEvidence before rejecting trip ${tripId}.` };
        reviews.push({ tripId, evidence: null });
      }
      incoming.push({ activity, reviews, retrievalComplete });
    }
    if (active.size > 10) return { error: "Keep at most 10 required activities." };
    return { names: [...active.values()], incoming };
  }

  return { find, resolve, retrieved };
}
