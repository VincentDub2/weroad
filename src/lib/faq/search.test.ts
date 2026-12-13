import { strict as assert } from "node:assert";
import { test } from "node:test";
import sample from "../../../samples/faqs.json";
import { searchFaqs } from "./search";

test("finds the international flight policy ahead of other flight articles", () => {
  const [article] = searchFaqs("Are flights included?");
  assert.equal(article.title, "Are flights included?");
  assert.match(article.body, /return international flights are not included/i);
});

test("the full FAQ catalog is searchable within each article's scope", () => {
  assert.equal(sample.faqs.length, 50);
  for (const article of sample.faqs) {
    const [result] = searchFaqs(article.title, article.destination);
    assert.equal(result?.url, article.url, article.title);
  }
});

test("a destination-specific article needs the relevant country", () => {
  assert.equal(searchFaqs("power plugs", "Japan")[0]?.destination, "Japan");
  for (const scope of [null, "Italy"]) {
    assert.ok(searchFaqs("power plugs", scope).every((article) => article.destination !== "Japan"));
  }
});
