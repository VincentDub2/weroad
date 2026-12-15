import { format, parseISO } from "date-fns";
import { resolveDates } from "@/app/catalog/browse";
import type { CurrentSearch } from "@/app/catalog/current-search";

function budgetLabel({ budgetEur, budgetScope }: CurrentSearch) {
  if (budgetEur === undefined) return "";
  return `€${budgetEur.toLocaleString("en-IE")} ${budgetScope === "party" ? "total" : "per person"}`;
}

export function searchBadges(filters: CurrentSearch) {
  const { query, mood, partySize, requiredActivities } = filters;
  const { from, to } = resolveDates(filters);
  const date = (value: string) => format(parseISO(value), "d MMM yyyy");
  const budget = budgetLabel(filters);
  const badges: string[] = [];
  if (query?.trim()) badges.push(`“${query.trim()}”`);
  if (mood) badges.push(`Prefer ${mood === "relax" ? "relaxation" : mood}`);
  if (from || to) {
    const range = from && to ? `${date(from)} – ${date(to)}` : from ? `from ${date(from)}` : `until ${date(to!)}`;
    badges.push(`${filters.dateMode === "departure" ? "Departure" : "Travel window"} · ${range}`);
  }
  if (partySize > 1) badges.push(`${partySize} travelers`);
  if (budget) badges.push(`Up to ${budget}`);
  for (const activity of requiredActivities ?? []) badges.push(`Must include ${activity}`);
  return badges;
}

export function suggestedQuestions(filters: CurrentSearch) {
  const amount = budgetLabel(filters);
  const budget = amount ? ` for up to ${amount}` : "";
  const group = filters.partySize > 1 ? ` for ${filters.partySize} travelers` : "";
  const dates = filters.from || filters.to || filters.relativeDates
    ? filters.dateMode === "departure" ? " departing on my dates" : " within my travel window"
    : "";

  const questions = {
    nature: [
      `Which trips offer the best scenery${budget}?`,
      `Can you find a hiking trip${group}${dates}?`,
      `Where could I see wildlife${budget}?`,
      `Which trips${dates} mix time outdoors with days to relax?`,
    ],
    culture: [
      `Where could I try local food${budget}?`,
      `Can you find a trip with a cooking class${group}${dates}?`,
      `Which trips offer a taste of local life${budget}?`,
      `Which trips${dates} include visits to local markets?`,
    ],
    history: [
      `Where could I explore ancient ruins${budget}?`,
      `Can you find a history trip${group}${dates}?`,
      `Which historic cities could I visit${budget}?`,
      `Which trips${dates} include museums and historic sites?`,
    ],
    relax: [
      `Where could I unwind by the sea${budget}?`,
      `Can you find a slow-paced trip${group}${dates}?`,
      `Which beach trips would you recommend${budget}?`,
      `Which trips${dates} leave the most free time?`,
    ],
    party: [
      `Which destinations offer great nightlife${budget}?`,
      `Can you find a trip with live music${group}${dates}?`,
      `Where could I go dancing${budget}?`,
      `Which trips${dates} combine beach days and nights out?`,
    ],
    any: [
      `Which two trips would you recommend${budget} and why?`,
      `Can you find a trip with a cooking class${group}${dates}?`,
      `Where could I go for a short break${budget}?`,
      `Which trips${dates} combine city sights and nature?`,
    ],
  }[filters.mood ?? "any"];

  return Array.from({ length: 3 }, () => questions.splice(Math.floor(Math.random() * questions.length), 1)[0]);
}
