import { createBM25, tokenize, words } from "@/lib/bm25";
import type { BrowseTrip } from "./browse";

type TripMatch = {
  score: number;
  excerpts: { source: string; text: string }[];
};

function excerpt(parts: string[], terms: Set<string>, verbatim = false) {
  // Quote one original field instead of stitching the title and description together.
  for (const text of parts) {
    for (const word of words(text)) {
      if (!terms.has(word[0])) continue;
      if (text.length <= 240) return text;

      const start = Math.max(0, word.index - 90);
      const end = start + 238;
      if (verbatim) return text.slice(start, end).trim();
      return (start ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
    }
  }
  return "";
}

export function tripPassages(trip: BrowseTrip) {
  return [
    {
      tripId: trip.id,
      source: "Overview",
      parts: [...new Set([
        trip.title, trip.destinationLabel, trip.destination, trip.shortDescription, trip.description,
      ])],
    },
    ...trip.itinerary.map((day) => ({
      tripId: trip.id,
      source: `Day ${day.day}`,
      parts: [day.title, ...day.highlights],
    })),
  ];
}

export function createTripIndex(trips: readonly BrowseTrip[], forEvidence = false) {
  const passages = trips.flatMap(tripPassages);
  const scorePassages = createBM25(passages, (passage) => passage.parts.join(" "));

  return (query: string) => {
    const matches = new Map<number, TripMatch>();
    const terms = new Set(tokenize(query));
    // Favor passages covering the full query over strong one-word matches.
    const ranked = scorePassages(terms)
      .map(({ document, score, coverage }) => ({ ...document, score: score * coverage }))
      .sort((left, right) => right.score - left.score);
    for (const { tripId, source, parts, score } of ranked) {
      // The best passage sets each trip's score so longer itineraries get no bonus.
      const match = matches.get(tripId) ?? { score, excerpts: [] };
      const texts = forEvidence ? parts.map(part => excerpt([part], terms, true)).filter(Boolean)
        : [excerpt(parts, terms)];
      for (const text of texts) match.excerpts.push({ source, text });
      matches.set(tripId, match);
    }
    return matches;
  };
}
