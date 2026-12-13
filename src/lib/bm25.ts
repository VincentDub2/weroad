const stopWords = new Set(
  "a an are at be can do does for how i in is it me my of on or our should the their there to trip travel we what when where which who will with would you your".split(" "),
);

export function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function words(text: string) {
  return normalize(text).matchAll(/[a-z0-9]+/g);
}

export function tokenize(text: string) {
  return Array.from(words(text), match => match[0]).filter(word => !stopWords.has(word));
}

export function createBM25<T>(documents: readonly T[], getText: (document: T) => string) {
  const documentFrequencies = new Map<string, number>();
  const corpus = documents.map((document) => {
    const tokens = tokenize(getText(document));
    const frequencies = new Map<string, number>();
    for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    for (const word of frequencies.keys()) {
      documentFrequencies.set(word, (documentFrequencies.get(word) ?? 0) + 1);
    }
    return { document, frequencies, length: tokens.length };
  });
  const averageLength = corpus.reduce((sum, entry) => sum + entry.length, 0) / corpus.length;
  const k1 = 1.2;
  const b = 0.75;

  return (tokens: ReadonlySet<string>) => {
    const terms = [...tokens].map((word) => {
      const df = documentFrequencies.get(word) ?? 0;
      const idf = Math.log(1 + (corpus.length - df + 0.5) / (df + 0.5));
      return { word, idf };
    });
    if (!terms.length) return [];
    return corpus
      .map(({ document, frequencies, length }) => {
        const lengthFactor = 1 - b + b * length / averageLength;
        let score = 0;
        let matched = 0;
        for (const { word, idf } of terms) {
          const tf = frequencies.get(word);
          if (!tf) continue;
          matched++;
          score += idf * tf * (k1 + 1) / (tf + k1 * lengthFactor);
        }
        return { document, score, coverage: matched / terms.length };
      })
      .filter(({ score }) => score > 0);
  };
}
