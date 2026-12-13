import type { ChatEvent } from "./chat-events";
import type { Faq } from "./search";

function normalize(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function faqAnswer(
  question: string,
  articles: ReadonlyMap<number, Faq>,
  emit: (event: ChatEvent) => void,
) {
  const sources = new Set<Faq>();
  let pending = "";
  let hasAnswer = false;

  function write(text: string) {
    pending += text;
    // Wait for a retrieved source before showing any model-generated text.
    if (!sources.size) {
      const first = pending.match(/^\s*\[FAQ (\d+)\]\s*/i);
      if (!first) return;
      const article = articles.get(Number(first[1]));
      if (!article) return;
      sources.add(article);
      pending = pending.slice(first[0].length);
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
