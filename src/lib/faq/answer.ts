import type { ChatEvent } from "./chat-events";
import type { Faq } from "./search";

function normalize(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function faqAnswer(
  question: string,
  articles: ReadonlyMap<number, Faq>,
  emit: (event: ChatEvent) => void,
  tripContext?: () => { faqRequested: boolean; tripRequested: boolean; hasTripHistory: boolean },
) {
  const sources = new Set<Faq>();
  let pending = "";
  let hasAnswer = false;
  let tripReply = false;

  function write(text: string) {
    pending += text;
    if (!sources.size && !tripReply) {
      const first = pending.match(/^\s*\[FAQ (\d+)\]\s*/i);
      const article = first && articles.get(Number(first[1]));
      if (article && first) {
        sources.add(article);
        pending = pending.slice(first[0].length);
      } else {
        const scope = tripContext?.();
        if (!scope) return;
        const unavailable = pending.match(/^\s*\[FAQ unavailable\]\s*/i);
        const clarification = pending.match(/^\s*\[TRIP\]\s*/i)
          ?? (scope.tripRequested && pending.match(/^\s*\[Trip card\]\s*/i));
        if (scope.tripRequested && scope.faqRequested && unavailable) {
          tripReply = true;
          pending = pending.slice(unavailable[0].length);
          emit({ type: "text_delta", text: "I couldn’t verify the FAQ answer. " });
          hasAnswer = true;
        } else if (!scope.faqRequested && (clarification || (
          (scope.tripRequested || scope.hasTripHistory) && !!pending.trim() && !pending.trimStart().startsWith("[")
        ))) {
          tripReply = true;
          if (clarification) pending = pending.slice(clarification[0].length);
        } else {
          return;
        }
      }
    }

    // The model can cite additional articles. A token can end mid-marker.
    const open = pending.lastIndexOf("[");
    const split = open > pending.lastIndexOf("]") ? open : pending.length;
    const ready = pending.slice(0, split).replace(/ *\[FAQ (\d+)\]/gi, (_, id) => {
      const article = articles.get(Number(id));
      if (article) sources.add(article);
      return "";
    });
    pending = pending.slice(split);
    if (ready) {
      emit({ type: "text_delta", text: ready });
      hasAnswer ||= Boolean(ready.trim());
    }
  }

  function finish() {
    if (!hasAnswer) {
      // Without a usable marker, quote the FAQ itself for an exact question
      // or a substantial phrase found verbatim in a retrieved answer.
      sources.clear();
      const quote = normalize(pending);
      const article = [...articles.values()].find(({ title, body }) =>
        normalize(title) === normalize(question) ||
        (quote.split(" ").length >= 5 && normalize(body).includes(quote)),
      );
      if (article) sources.add(article);
      emit({
        type: "text_delta",
        text: article?.body ?? "I couldn’t find an answer to that in the WeRoad FAQs.",
      });
    }
    for (const { title, url } of sources) emit({ type: "source", title, url });
    emit({ type: "done" });
  }

  return { write, finish };
}
