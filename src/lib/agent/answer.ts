import type { ChatEvent, Recommendations } from "./chat-events";
import type { Faq } from "../faq/search";

export function streamAnswer(
  articles: ReadonlyMap<string, Faq>,
  emit: (event: ChatEvent) => void,
  resolveTrip: (ref: string, shown: Recommendations | undefined, offset: number) => Recommendations | undefined,
) {
  const sources = new Set<Faq>();
  let pending = "";
  let offset = 0;
  let shown: Recommendations | undefined;
  let selectedRef: string | undefined;

  function send(text: string) {
    if (!text) return;
    offset += text.length;
    emit({ type: "text_delta", text });
  }

  function write(text: string) {
    pending += text;
    // Only the unfinished suffix can span chunks. Offsets count visible text.
    const open = pending.lastIndexOf("[");
    let split = open > pending.lastIndexOf("]") ? open : pending.length;
    // Keep a possible citation's leading space so "text [faq:f1]." becomes "text." across chunks.
    if (pending[split - 1] === " ") split--;
    const ready = pending.slice(0, split);
    pending = pending.slice(split);
    let start = 0;
    for (const match of ready.matchAll(/\[([^\[\]]*)\]/g)) {
      const token = match[1];
      const [, kind, ref] = /^(faq|trip):(.*)$/i.exec(token) ?? [];
      // Preserve ordinary brackets. Discard malformed controls without resolving them.
      if (!kind && !/\b(?:faq|trip)\s*:|(?:^|:)r[\da-f]{8}-\d+$|^f\d+$/i.test(token)) continue;
      const faq = kind?.toLowerCase() === "faq";
      const end = faq && ready[match.index - 1] === " " ? match.index - 1 : match.index;
      send(ready.slice(start, end));
      start = match.index + match[0].length;
      if (faq) {
        const article = articles.get(ref);
        if (article) sources.add(article);
      } else if (kind) {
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
    const suffix = pending.trimStart().toLowerCase();
    const incomplete = /\b(?:faq|trip)\s*:|^\[r[\da-f]{8}-\d*$|^\[f\d+$/.test(suffix) ||
      ["[trip:", "[faq:"].some(prefix => prefix.startsWith(suffix));
    if (!suffix || !incomplete) send(pending);
    for (const { title, url } of sources) emit({ type: "source", title, url });
    emit({ type: "done" });
  }

  return { write, finish, selection: () => selectedRef && shown ? { ref: selectedRef, cards: shown.trips } : undefined };
}
