import { strict as assert } from "node:assert";
import { test } from "node:test";
import { searchFaqs } from "./search";

test("finds the international flight policy ahead of other flight articles", () => {
  const [article] = searchFaqs("Are flights included?");
  assert.equal(article.title, "Are flights included?");
  assert.match(article.body, /return international flights are not included/i);
});
