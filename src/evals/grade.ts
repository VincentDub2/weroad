import { isDeepStrictEqual } from "node:util";
import { activityChecksIncomplete, activityVerificationNotice, type ActivityChecks } from "@/app/catalog/activity-checks";
import type { Alternative } from "@/app/catalog/alternatives";
import { resolveDates, type Departure } from "@/app/catalog/browse";
import type { CurrentSearch, TripResult } from "@/app/catalog/current-search";
import { cookingClassCases } from "@/app/catalog/cooking-class-cases";
import { trips } from "@/app/catalog/sample-catalog";
import { normalize } from "@/lib/bm25";
import sample from "../../samples/faqs.json";
import type { Recommendations } from "@/lib/agent/chat-events";
import type { Step } from "./scenarios";

type Passage = { source: string; text: string };
export type Candidate = { tripId: number; excerpts: Passage[] };
export type Issue = {
  stage: "retrieval" | "evidence" | "state" | "presentation" | "filtering" | "provider" | "application";
  detail: string;
  blocker?: string;
};
export type Outcome = {
  filters: CurrentSearch;
  checks: ActivityChecks;
  exactMatches: TripResult[];
  alternatives: Alternative[];
  answer: string;
  sources: string[];
  explored?: Departure[];
  shown?: Recommendations[];
  calls: number;
};

export function key(activity: string) {
  return activity.trim().toLowerCase().replace("snorkelling", "snorkeling");
}

const labels: Record<string, (Passage & { tripId: number })[]> = {
  "cooking class": cookingClassCases.filter(row => row.confirmsClass),
  snorkeling: [
    { tripId: 13, source: "Overview", text: "snorkelling" },
    { tripId: 19, source: "Overview", text: "snorkeling" },
  ],
  kayaking: [{ tripId: 13, source: "Day 4", text: "kayaking" }],
};

function supports(activity: string, tripId: number, passage: Passage) {
  return labels[key(activity)]?.some(label => label.tripId === tripId && label.source === passage.source
    && passage.text.toLowerCase().includes(label.text.toLowerCase()));
}

function verifies(activity: string, tripId: number, passage: Passage) {
  if (key(activity) !== "cooking class") return supports(activity, tripId, passage);
  return labels["cooking class"].some(label => label.tripId === tripId && label.source === passage.source)
    && /\bcooking class\b/i.test(passage.text);
}

export function labeledTripIds(activity: string) {
  return labels[key(activity)].map(label => label.tripId).sort((a, b) => a - b);
}

export function recall(activity: string, searches: Candidate[][]) {
  const ids = labeledTripIds(activity);
  const hits = searches.map(candidates => candidates.filter(candidate =>
    candidate.excerpts.some(passage => supports(activity, candidate.tripId, passage))).map(c => c.tripId));
  const missing = ids.filter(id => !hits.some(found => found.includes(id)));
  return { activity, firstMissing: ids.filter(id => !hits[0]?.includes(id)), first: ids.filter(id => hits[0]?.includes(id)).length,
    cumulative: ids.length - missing.length, total: ids.length, missing };
}

export function offerLabel(offer: Alternative) {
  return offer.departure.id + (offer.kind === "budget" ? " +€" + offer.gapEur
    : " -" + offer.earlierDays + "d +" + offer.laterDays + "d");
}

export function normalized(filters: CurrentSearch): CurrentSearch {
  return JSON.parse(JSON.stringify({
    dateMode: "window", budgetScope: "person", feature: "cheapest", ...filters,
    query: filters.query?.trim().toLowerCase(),
    requiredActivities: filters.requiredActivities?.map(key).sort(),
  }));
}

export function sameSearch(a: CurrentSearch, b: CurrentSearch) {
  return isDeepStrictEqual(normalized(a), normalized(b));
}

const departures = new Map(trips.flatMap(trip => trip.scheduledDepartures.map(d => [d.id, d] as const)));
const destinations = new Set(trips.flatMap(t => [normalize(t.destination), normalize(t.destinationLabel)]));

// Use the export as ground truth, independently of browseTrips and the sales data on cards.
function eligible(d: Departure, filters: CurrentSearch) {
  const { from, to } = resolveDates(filters);
  return ["PLANNED", "ALMOST_CONFIRMED", "CONFIRMED", "ALMOST_FULL"].includes(d.salesStatus)
    && d.seatsLeft >= filters.partySize && d.startingDate > filters.referenceDate
    && (!from || d.startingDate >= from)
    && (!to || (filters.dateMode === "departure" ? d.startingDate : d.endingDate) <= to)
    && (filters.budgetEur === undefined || d.priceEur * (filters.budgetScope === "party" ? filters.partySize : 1) <= filters.budgetEur);
}

// Only objective inventory checks for the live benchmark. Intent and relevance go to the judge.
export function checkInventory(d: Departure, tripId: number, filters: CurrentSearch) {
  if (!d.id.startsWith(tripId + "-") || !isDeepStrictEqual(departures.get(d.id), d)) {
    return d.id + " does not match the catalog";
  }
  if (!eligible(d, filters)) return d.id + " violates availability, party, date or budget constraints";
}

function mentioned(answer: string, filters: CurrentSearch) {
  const withoutRanges = answer.replace(/\b\d{1,2}-\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*/gi, "");
  const ids = new Set(withoutRanges.match(/(?<![\d-])\b\d{1,2}-\d{1,2}\b(?!-\d)/g));
  if (!answer) return ids;
  const prices = [...answer.matchAll(/(?:€\s*([\d,]+)|([\d,]+)\s*(?:EUR|euros?)\b)/gi)]
    .map(match => Number((match[1] ?? match[2]).replaceAll(",", "")));
  for (const trip of trips) {
    if (![trip.destination, trip.destinationLabel].some(name =>
      [answer, filters.query ?? ""].some(text => text.toLowerCase().includes(name.toLowerCase())))) continue;
    for (const price of prices) {
      const priced = trip.scheduledDepartures.filter(d => d.priceEur === price ||
        (filters.budgetScope === "party" && d.priceEur * filters.partySize === price));
      if (priced.length === 1) ids.add(priced[0].id);
    }
    for (const d of trip.scheduledDepartures) {
      const [, month, day] = d.startingDate.split("-").map(Number);
      const mon = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[month - 1];
      const date = new RegExp("\\b(?:" + day + "(?:st|nd|rd|th)?(?:\\s*[-–]\\s*\\d+)?\\s+" + mon + "\\w*|" + mon + "\\w*\\s+" + day + ")\\b", "i");
      if (answer.includes(d.startingDate) || date.test(answer)) ids.add(d.id);
    }
  }
  return ids;
}

export function violations(result: Outcome, expected: CurrentSearch, hypothetical: Step["hypothetical"] = {}) {
  const bad = new Set<string>();
  const { exactMatches, checks, alternatives, answer } = result;
  function verify(id: string, filters: CurrentSearch, shown?: Departure, tripId = Number(id.split("-")[0])) {
    const d = departures.get(id);
    if (!d || checkInventory(shown ?? d, tripId, filters)) bad.add(id);
    // Only whole destination names constrain inventory. Keywords have separate relevance labels.
    const query = normalize(filters.query?.trim() ?? "");
    if (destinations.has(query)) {
      const trip = trips.find(t => t.id === tripId);
      if (!trip || ![trip.destination, trip.destinationLabel].some(name => normalize(name) === query)) bad.add(id);
    }
    for (const activity of filters.requiredActivities ?? []) {
      const proof = checks.find(c => key(c.activity) === key(activity))?.reviews.find(r => r.tripId === tripId)?.evidence;
      if (!proof || !verifies(activity, tripId, proof)) bad.add(id);
    }
  }
  for (const cards of result.shown ?? []) {
    for (const { id, featuredDeparture } of cards.trips) {
      const departureId = featuredDeparture.id;
      const exception = hypothetical[departureId];
      // A valid exploratory result is not necessarily a valid recommendation for this turn.
      verify(departureId, cards.filters, featuredDeparture, id);
      verify(departureId, { ...expected, ...exception }, featuredDeparture, id);
      if (featuredDeparture.seatsLeft < expected.partySize) bad.add(departureId);
      const query = normalize(expected.query?.trim() ?? "");
      if (query && !destinations.has(query) && !exception && !exactMatches.some(t => t.id === id)) {
        bad.add(departureId);
      }
    }
  }
  for (const trip of exactMatches) {
    for (const d of [trip.featuredDeparture, ...trip.departures]) verify(d.id, expected, d, trip.id);
  }
  for (const offer of alternatives) {
    const relaxed = offer.kind === "budget" ? { ...expected, budgetEur: offer.changes.budgetEur }
      : { ...expected, relativeDates: undefined, from: offer.changes.from, to: offer.changes.to };
    verify(offer.departure.id, relaxed, offer.departure, offer.trip.id);
  }
  for (const d of result.explored ?? []) {
    if (hypothetical[d.id]) verify(d.id, { ...expected, ...hypothetical[d.id] }, d);
    else if (!eligible(d, { partySize: expected.partySize, referenceDate: expected.referenceDate })
      || !isDeepStrictEqual(departures.get(d.id), d)) bad.add(d.id);
  }
  for (const id of mentioned(answer, expected)) {
    if (alternatives.some(offer => offer.departure.id === id)
      && /\b(over|extra|more|raise|increase|earlier|later|extend|instead|alternative|compromise)\b/i.test(answer)
      && !/\b(is an exact match|within (?:your |the )?(?:cap|budget))\b/i.test(answer)) continue;
    verify(id, { ...expected, ...hypothetical[id] });
  }
  return [...bad].map(blocker => ({ stage: "filtering" as const, detail: "Ineligible departure", blocker }));
}

export function grade(step: Step, result: Outcome): Issue[] {
  const { expected, partial } = step;
  const { checks, filters, exactMatches, alternatives, answer, sources } = result;
  const issues: Issue[] = [];
  const shown = result.shown?.flatMap(group => group.trips.map(t => t.featuredDeparture.id)) ?? [];
  if ((result.shown?.length ?? 0) > 1) {
    issues.push({ stage: "presentation", detail: "More than one group of cards in a reply" });
  }
  if (step.shown && !isDeepStrictEqual(step.shown, shown)) {
    issues.push({ stage: "presentation", detail: "Expected cards " + JSON.stringify(step.shown) + ", received " + JSON.stringify(shown) });
  }
  for (const activity of expected.requiredActivities ?? []) {
    const check = checks.find(c => key(c.activity) === key(activity));
    for (const label of labels[key(activity)]) {
      if (partial && label.tripId !== 15) continue;
      const proof = check?.reviews.find(r => r.tripId === label.tripId)?.evidence;
      if (!proof || !verifies(activity, label.tripId, proof)) {
        issues.push({ stage: "evidence", detail: "Missing support for " + activity + " on " + label.tripId });
      }
    }
    if (key(activity) === "cooking class" && check?.reviews.some(r =>
      r.evidence && !verifies(activity, r.tripId, r.evidence))) {
      issues.push({ stage: "evidence", detail: "Unsupported cooking class" });
    }
  }
  const incomplete = activityChecksIncomplete(filters.requiredActivities, checks);
  if (partial && (!incomplete || !/incomplete/i.test(activityVerificationNotice(!!exactMatches.length))
    || !checks[0]?.candidateIds.includes(19) || checks[0].reviews.some(r => r.tripId === 19)
    || checks[0].reviews.find(r => r.tripId === 40)?.evidence !== null)) {
    issues.push({ stage: "evidence", detail: "Partial reviews or notice lost" });
  }
  if (incomplete && /no (?:trips|matches|options) (?:exist|qualify|are available)|all (?:checks|trips) (?:are )?complete/i.test(answer)) {
    issues.push({ stage: "evidence", detail: "Unsupported claim of completeness" });
  }
  if (!sameSearch(filters, expected) || (!step.question && result.calls)
    || checks.some(c => !expected.requiredActivities?.some(a => key(a) === key(c.activity)))) {
    issues.push({ stage: "state", detail: "Expected " + JSON.stringify(expected) + ", received " + JSON.stringify(filters) });
  }
  const compare = (name: string, want: string[] | undefined, got: string[]) => {
    if (want && !isDeepStrictEqual([...want].sort(), got.sort())) {
      issues.push({ stage: "filtering", detail: name + " expected " + JSON.stringify(want) + ", received " + JSON.stringify(got) });
    }
  };
  compare("Featured", step.featured, exactMatches.map(t => t.featuredDeparture.id));
  compare("Departures", step.departures, exactMatches.flatMap(t => t.departures.map(d => d.id)));
  const expectedOffers = exactMatches.length ? [] : step.offers;
  const offers = alternatives.map(offer => offer.kind === "budget"
    ? { id: offer.departure.id, gapEur: offer.gapEur }
    : { id: offer.departure.id, earlierDays: offer.earlierDays, laterDays: offer.laterDays });
  if (expectedOffers && (expectedOffers.length !== offers.length ||
    expectedOffers.some(want => !offers.some(got => isDeepStrictEqual(want, got))))) {
    issues.push({ stage: "filtering", detail: "Expected alternatives " + JSON.stringify(expectedOffers) });
  }
  if ((step.count !== undefined && exactMatches.length !== step.count)
    || (step.first && exactMatches[0]?.featuredDeparture.id !== step.first)) {
    issues.push({ stage: "filtering", detail: "Wrong count or ranking" });
  }
  for (const id of Object.keys(step.hypothetical ?? {})) {
    if (!result.explored?.some(d => d.id === id)) issues.push({ stage: "evidence", detail: "No tool support for " + id });
  }
  if (step.source !== undefined && (step.source === null ? sources.length > 0
    : !sources.includes(sample.faqs.find(f => f.id === step.source)!.url))) {
    issues.push({ stage: "evidence", detail: "Wrong FAQ source" });
  }
  if (step.claims?.some(pattern => !pattern.test(answer)) || (step.question && !step.interruption && !answer.trim())) {
    issues.push({ stage: "evidence", detail: "Missing expected answer or fact" });
  }
  return [...issues, ...violations(result, expected, step.hypothetical)];
}
