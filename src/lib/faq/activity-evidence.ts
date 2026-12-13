import { activityKey, type ActivityChecks, type ActivityReviews } from "@/app/catalog/activity-checks";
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
