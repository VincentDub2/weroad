import type { ChatEvent, Recommendations } from "./chat-events";
import type { Faq } from "../faq/search";

function normalize(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function streamAnswer(
  question: string,
  articles: ReadonlyMap<number, Faq>,
  emit: (event: ChatEvent) => void,
  scope: () => { faqRequested: boolean; tripRequested: boolean },
  resolveTrip: (ref: string, shown: Recommendations | undefined, offset: number) => Recommendations | undefined,
) {
  const sources = new Set<Faq>();
  let pending = "";
  let offset = 0;
  let shown: Recommendations | undefined;
  let selectedRef: string | undefined;
  let faqAccepted = false;

  function send(text: string) {
    if (!text) return;
    offset += text.length;
    emit({ type: "text_delta", text });
  }

  function write(text: string) {
    pending += text;
    const { faqRequested, tripRequested } = scope();
    if (faqRequested && !faqAccepted) {
      const first = pending.match(/^\s*\[FAQ (\d+|unavailable)\]\s*/i);
      if (!first) return;
      const article = articles.get(Number(first[1]));
      if (article) sources.add(article);
      else if (tripRequested && first[1].toLowerCase() === "unavailable") send("I couldn’t verify the FAQ answer. ");
      else return;
      pending = pending.slice(first[0].length);
      faqAccepted = true;
    }

    // Only the unfinished suffix can span chunks. Offsets count visible text.
    const open = pending.lastIndexOf("[");
    const split = open > pending.lastIndexOf("]") ? open : pending.length;
    const ready = pending.slice(0, split);
    pending = pending.slice(split);
    let start = 0;
    for (const match of ready.matchAll(/ *\[FAQ (\d+|unavailable)\]|\[([^\[\]]*)\]/gi)) {
      const [, faq, token] = match;
      // Hide malformed controls and bare references without treating them as selections.
      if (!faq && !/\btrip\s*:|^r[\da-f]{8}-\d+$/i.test(token)) continue;
      send(ready.slice(start, match.index));
      start = match.index + match[0].length;
      if (faq) {
        const article = articles.get(Number(faq));
        if (article) sources.add(article);
      } else if (token.toLowerCase().startsWith("trip:")) {
        const ref = token.slice(5);
        const next = resolveTrip(ref, shown, offset);
        if (!next) continue;
        selectedRef ??= ref;
        shown = next;
        emit({ type: "trips_shown", recommendations: shown });
      }
    }
    send(ready.slice(start));
  }

  function finish() {
    if (scope().faqRequested && (!faqAccepted || (!offset && !shown))) {
      // Only a retrieved exact question or substantial verbatim quote can replace an uncited FAQ.
      sources.clear();
      const quote = normalize(pending);
      const article = [...articles.values()].find(({ title, body }) =>
        normalize(title) === normalize(question) ||
        (quote.split(" ").length >= 5 && normalize(body).includes(quote)),
      );
      if (article) sources.add(article);
      send(article?.body ?? "I couldn’t find an answer to that in the WeRoad FAQs.");
    } else {
      const suffix = pending.toLowerCase();
      const incomplete = /\btrip\s*:|^\[r[\da-f]{8}-\d*$/.test(suffix) || suffix.startsWith("[faq ") ||
        ["[trip:", "[faq "].some(prefix => prefix.startsWith(suffix));
      if (!incomplete) send(pending);
    }
    for (const { title, url } of sources) emit({ type: "source", title, url });
    emit({ type: "done" });
  }

  return { write, finish, selection: () => selectedRef && shown ? { ref: selectedRef, cards: shown.trips } : undefined };
}
