import { createBM25, normalize, tokenize } from "../bm25";
import sample from "../../../samples/faqs.json";

export type Faq = (typeof sample.faqs)[number];

const scoreArticles = createBM25(sample.faqs, (article) =>
  `${article.title} ${article.title} ${article.title} ${article.body}`,
);

export function searchFaqs(query: string, destination?: string | null) {
  const scope = normalize(destination?.trim() ?? "");
  const scopeTerms = new Set(tokenize(scope));
  const terms = tokenize(query).filter((word) => !scopeTerms.has(word));
  return scoreArticles(new Set(terms))
    .sort((left, right) => right.score - left.score)
    .map(({ document }) => document)
    .filter((article) => article.destination === null || normalize(article.destination) === scope)
    .slice(0, 3);
}

const destinations = [...new Set(sample.faqs.flatMap(({ destination }) => destination ? [destination] : []))];

export function mentionedDestinations(question: string) {
  const words = ` ${normalize(question).replace(/[^a-z0-9]+/g, " ")} `;
  return destinations.filter((destination) => words.includes(` ${normalize(destination)} `));
}
