import sample from "../../../samples/faqs.json";

export type Faq = (typeof sample.faqs)[number];

const stopWords = new Set(
  "a an are at be can do does for how i in is it me my of on or our should the their there to trip travel we what when where which who will with would you your".split(" "),
);

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function tokenize(text: string) {
  return (normalize(text).match(/[a-z0-9]+/g) ?? []).filter((word) => !stopWords.has(word));
}

const corpus = sample.faqs.map((article) => {
  const tokens = tokenize(`${article.title} ${article.title} ${article.title} ${article.body}`);
  const frequencies = new Map<string, number>();
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  return { article, frequencies, length: tokens.length };
});
const averageLength = corpus.reduce((sum, document) => sum + document.length, 0) / corpus.length;
const documentFrequencies = new Map<string, number>();
for (const { frequencies } of corpus) {
  for (const word of frequencies.keys()) {
    documentFrequencies.set(word, (documentFrequencies.get(word) ?? 0) + 1);
  }
}

export function searchFaqs(query: string, destination?: string | null) {
  const scope = normalize(destination?.trim() ?? "");
  const scopeTerms = new Set(tokenize(scope));
  const terms = [...new Set(tokenize(query))].filter((word) => !scopeTerms.has(word));
  const k1 = 1.2;
  const b = 0.75;
  return corpus
    .filter(({ article }) => article.destination === null || normalize(article.destination) === scope)
    .map(({ article, frequencies, length }) => {
      const lengthFactor = 1 - b + b * length / averageLength;
      const score = terms.reduce((sum, word) => {
        const tf = frequencies.get(word) ?? 0;
        const df = documentFrequencies.get(word) ?? 0;
        const idf = Math.log(1 + (corpus.length - df + 0.5) / (df + 0.5));
        return sum + idf * tf * (k1 + 1) / (tf + k1 * lengthFactor);
      }, 0);
      return { article, score };
    })
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 3)
    .map(({ article }) => article);
}

const destinations = [...new Set(sample.faqs.flatMap(({ destination }) => destination ? [destination] : []))];

export function mentionedDestinations(question: string) {
  const words = ` ${normalize(question).replace(/[^a-z0-9]+/g, " ")} `;
  return destinations.filter((destination) => words.includes(` ${normalize(destination)} `));
}
