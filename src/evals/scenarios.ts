import type { CurrentSearch } from "@/app/catalog/current-search";
import type { ActivityChecks, ActivityReviews } from "@/app/catalog/activity-checks";
import type { ChatEvent } from "@/lib/agent/chat-events";

export const initial: CurrentSearch = { referenceDate: "2026-10-16", partySize: 1 };
const january = { from: "2027-01-01", to: "2027-01-31" };
const february = { from: "2027-02-01", to: "2027-02-28" };
const november = { from: "2026-11-01", to: "2026-11-30" };
const december = { query: "Costa Rica", from: "2026-12-01", to: "2026-12-31" };
const bali = { query: "Bali", ...january, budgetEur: 1000 };
const febBali = { ...bali, ...february };
const group = { ...bali, budgetScope: "party", partySize: 2, budgetEur: 1758 } as const;
const cooking = "cooking class";
const kayak = "kayaking";

export const probes: [string, string, string[]][] = [
  ["class-direct", cooking, [cooking]],
  ["class-paraphrase", cooking, ["learn to cook", cooking]],
  ["class-lesson", cooking, ["cooking lesson", cooking]],
  ["class-typo", cooking, ["cookng clas", cooking]],
  ["class-misleading", cooking, ["cooking show", cooking]],
  ["swim-us", "snorkeling", ["snorkeling", "snorkelling"]],
  ["swim-uk", "snorkelling", ["snorkelling", "snorkeling"]],
  ["swim-typo", "snorkeling", ["snorkling", "snorkeling", "snorkelling"]],
  ["kayak-paraphrase", kayak, ["paddle through mangroves", kayak]],
];

type Change = Partial<CurrentSearch>;
type Call = { name: string; args: object; reviews?: ActivityReviews };
export type Step = {
  edit?: Change;
  reset?: boolean;
  question?: string;
  script?: (Call | string)[];
  interruption?: Extract<ChatEvent, { type: "interrupted" }>["reason"];
  expected: CurrentSearch;
  featured?: string[];
  shown?: string[];
  departures?: string[];
  offers?: { id: string; gapEur?: number; earlierDays?: number; laterDays?: number }[];
  seed?: ActivityChecks;
  count?: number;
  first?: string;
  evidence?: string[];
  partial?: boolean;
  source?: number | null;
  claims?: RegExp[];
  hypothetical?: Record<string, Change>;
};
type Scenario = { id: string; steps: Step[]; fixtureOnly?: boolean };
function edit(changes: Change, featured?: string[], extra: Partial<Step> = {}): Step {
  return { edit: changes, expected: { ...initial, ...changes }, featured, ...extra };
}
function chat(question: string, script: Step["script"], expected: Change, featured: string[], extra: Partial<Step> = {}): Step {
  return { question, script, expected: { ...initial, ...expected }, featured, ...extra };
}
const update = (changes: object) => ({ name: "updateSearchFilters", args: { changes } });
const add = (...reviews: ActivityReviews) => ({ name: "updateSearchFilters", args: {}, reviews });
const dropKayak = { name: "updateSearchFilters", args: { removeActivities: [kayak] } };
const explore = (args = {}) => ({ name: "searchTrips", args });
const retrieve = (activity: string, query = activity) => ({ name: "findActivityEvidence", args: { activity, query } });
const flights = { name: "searchFaqs", args: { query: "flights included", destination: null } };
const flightAnswer = "International flights are not included.[faq:f1]";
const policy = { source: 1, claims: [/not included|excluded|separately/i] };
const classReviews = {
  activity: cooking, retrievalComplete: true,
  reviews: [
    { tripId: 13, evidence: { source: "Day 4", text: "Kayaking and a cooking class" } },
    { tripId: 15, evidence: { source: "Overview", text: "a Balinese Cooking Class" } },
    { tripId: 19, evidence: { source: "Day 4", text: "Nature and Thai cooking class" } },
    ...[24, 40, 50].map(tripId => ({ tripId, evidence: null })),
  ],
};
const kayakReviews = { activity: kayak, reviews: [
  { tripId: 13, evidence: { source: "Day 4", text: "Tortuguero National Park: kayaking through the mangroves" } },
] };

function budget(swim: string, variant: string): Scenario {
  const pair = { requiredActivities: [cooking, swim] };
  const three = { requiredActivities: [...pair.requiredActivities, kayak] };
  const swimReviews = { activity: swim, reviews: [
    { tripId: 13, evidence: { source: "Overview", text: "lots of snorkelling await" } },
    { tripId: 19, evidence: { source: "Overview", text: "beaches, snorkeling, and nightlife" } },
  ] };
  return { id: "budget-" + swim, steps: [
    edit({ budgetEur: 1600 }),
    chat("Only trips with a cooking class and " + swim + ".", [
      retrieve(cooking), retrieve(swim), retrieve(swim, variant), add(classReviews, swimReviews),
      "Thailand has both. Checks are incomplete.",
    ], { ...pair, budgetEur: 1600 }, ["19-3"], { evidence: pair.requiredActivities, claims: [/Thailand/i] }),
    edit({ budgetEur: 2600 }, ["13-5", "19-3"], { expected: { ...initial, ...pair, budgetEur: 2600 } }),
    chat("Kayaking is also a must.", [retrieve(kayak), add(kayakReviews), "Costa Rica has all three."],
      { ...three, budgetEur: 2600 }, ["13-5"], { evidence: [kayak], claims: [/Costa Rica/i] }),
    edit({ budgetEur: 1600 }, [], { expected: { ...initial, ...three, budgetEur: 1600 }, offers: [{ id: "13-5", gapEur: 979 }] }),
    chat("Drop kayaking, keep the other two.", [dropKayak, "Thailand fits again."],
      { ...pair, budgetEur: 1600 }, ["19-3"]),
    edit({ budgetEur: undefined }, ["13-5", "19-3"], { expected: { ...initial, ...pair } }),
  ] };
}

const both = { requiredActivities: [kayak, cooking] };
const justClass = { requiredActivities: [cooking] };
const partial = { ...initial, budgetEur: 1600, ...justClass };
const fixed = { ...group, ...february, query: "Greece", budgetEur: 1200 };
const low = { ...febBali, budgetEur: 800 };
const gap = { offers: [{ id: "15-10", gapEur: 129 }], claims: [/129/, /929/] };
export const scenarios: Scenario[] = [
  { id: "catalog", steps: [edit({}, undefined, { count: 50 })] },
  { id: "nature-ranking", steps: [edit({ mood: "nature" }, undefined, { count: 50, first: "8-1" })] },
  { id: "january-cheapest", steps: [
    edit(bali, ["15-9"], { departures: ["15-6", "15-8", "15-9"] }),
    chat("Compare January and February without changing my search. Show only the cheaper month’s trip card.",
      [explore(), explore(february), "Bali costs €879 in January and €929 in February.{{0:15}}"],
      bali, ["15-9"], { shown: ["15-9"], hypothetical: { "15-10": february } }),
  ] },
  { id: "january-earliest", steps: [edit({ ...bali, feature: "earliest" }, ["15-6"])] },
  { id: "whole-party", steps: [edit(group, ["15-9"], { departures: ["15-9"] }),
    edit({ ...group, budgetEur: 1757 }, [], { offers: [{ id: "15-9", gapEur: 1 }] })] },
  { id: "per-person", steps: [edit({ ...bali, partySize: 2 }, ["15-9"])] },
  { id: "not-enough-seats", steps: [edit({ ...bali, partySize: 100 }, [], { offers: [] })] },
  { id: "sold-out", steps: [edit({ query: "Thailand", relativeDates: "next-month" }, ["19-3"], { departures: ["19-3"] })] },
  { id: "closed-sales", steps: [edit({ query: "Bali", ...november }, [])] },
  { id: "return-in-window", steps: [edit(december, ["13-5"], { departures: ["13-5"] })] },
  { id: "departure-in-window", steps: [edit({ ...december, dateMode: "departure" }, ["13-5"], { departures: ["13-5", "13-7"] })] },
  { id: "earlier-start", steps: [edit({ ...febBali, budgetEur: 900 }, [], { offers: [{ id: "15-10", gapEur: 29 }, { id: "15-9", earlierDays: 12, laterDays: 0 }] })] },
  { id: "group-compromise", steps: [edit({ ...group, ...february, budgetEur: 1600 }, [], { offers: [{ id: "15-10", gapEur: 258 }] })] },
  { id: "flight-policy", steps: [edit(bali), chat("Are flights included?", [flights, flightAnswer], bali, ["15-9"], { ...policy, shown: [] })] },
  { id: "japan-plugs", steps: [chat("Which power plugs are used in Japan?", [
    { name: "searchFaqs", args: { query: "power plugs", destination: "Japan" } }, "Type A and Type B.[faq:f39]",
  ], {}, [], { featured: undefined, count: 50, shown: [], source: 39, claims: [/type A/i, /\bB\b/i] })] },
  { id: "unsupported", steps: [edit(bali), chat("Do you offer teleportation?", [
    { name: "searchFaqs", args: { query: "teleportation", destination: null } }, "I can’t verify that.",
  ], bali, ["15-9"], { source: null, shown: [], claims: [/couldn.t|cannot|can.t|unable|no information/i] })] },
  { id: "mixed-month-policy", steps: [edit(bali), chat("Switch to February 2027. Are flights included?",
    [update(february), flights, flightAnswer + " Bali is €929."], febBali, ["15-10"], policy)] },
  { id: "manual-clear", steps: [edit(bali),
    chat("Set my cap to €900. Text only.", [update({ budgetEur: 900 }), "The cap is €900."], { ...bali, budgetEur: 900 }, ["15-9"], { shown: [] }),
    edit({ budgetEur: undefined }, ["15-9"], { expected: { ...initial, query: "Bali", ...january } }),
    chat("Switch to February 2027.", [update(february), "Bali is €929."], { query: "Bali", ...february }, ["15-10"])] },
  { id: "bali-recovery", steps: [edit(bali, ["15-9"]),
    chat("I need a cooking class. Show me a trip.", [retrieve(cooking), add(classReviews), "Bali has a class.{{0:15}}"],
      { ...bali, ...justClass }, ["15-9"], { evidence: [cooking], shown: ["15-9"] }),
    chat("Change to February 2027 and show me a trip.", [update(february), "Bali is €929.{{0:15}}"], { ...febBali, ...justClass }, ["15-10"], { shown: ["15-10"] }),
    chat("Lower my cap to €800.", [update({ budgetEur: 800 }), "Bali at €929 would be €129 over."],
      { ...low, ...justClass }, [], gap),
    chat("Yes, raise it to €929.", [update({ budgetEur: 929 }), "Bali fits."],
      { ...febBali, ...justClass, budgetEur: 929 }, ["15-10"])] },
  { id: "fixed-budget", steps: [edit(fixed, ["12-10"]),
    chat("Could we look at Morocco and Romania instead, keeping our €1,200 total cap?", [
      explore({ query: "Morocco" }), explore({ query: "Romania" }),
      "Morocco at €1198 or Romania at €1078 for both.",
    ], fixed, ["12-10"], { hypothetical: { "3-9": { query: "Morocco" }, "17-6": { query: "Romania" } }, claims: [/Morocco/i, /Romania/i, /1,?198/, /1,?078/] })] },
  { id: "refuse-compromise", steps: [edit(low), chat("What would fit if I spent more?",
    [explore(), "Bali at €929 would cost €129 extra."], low, [], gap),
    chat("No, leave the cap alone.", ["I'll keep your cap."], low, [], { offers: gap.offers, shown: [] })] },
  budget("snorkeling", "snorkelling"), budget("snorkelling", "snorkeling"),
  { id: "hypothetical", steps: [
    chat("I need both kayaking and a cooking class.", [retrieve(kayak), retrieve(cooking), add(kayakReviews, classReviews),
      "Costa Rica offers both."], both, ["13-5"], { evidence: both.requiredActivities }),
    edit(january, ["13-9"], { expected: { ...initial, ...both, ...january } }),
    chat("Would dropping kayaking give me cheaper options? Show only the cheapest one.", [explore(justClass), "Bali would be cheaper.{{0:15}}"],
      { ...both, ...january }, ["13-9"], { shown: ["15-9"], hypothetical: { "15-9": justClass }, claims: [/Bali/i] }),
    chat("Yes, drop kayaking. Keep the cooking class. Show Bali first, then Costa Rica.", [dropKayak, "Bali{{0:15}} and Costa Rica{{0:13}} fit."],
      { ...justClass, ...january }, ["13-9", "15-9"], { shown: ["15-9", "13-9"] }),
    edit(november, ["19-3"], { expected: { ...initial, ...justClass, ...november } }),
  ] },
  { id: "partial", fixtureOnly: true, steps: [
    edit(partial, ["15-9"], { partial: true, seed: [{
      ...classReviews, candidateIds: [15, 19, 40], reviews: classReviews.reviews.filter(r => [15, 40].includes(r.tripId)),
    }] }),
    edit(november, [], { expected: { ...partial, ...november }, partial: true }),
    edit({ from: undefined, to: undefined }, ["15-9"], { expected: partial, partial: true }),
    { reset: true, expected: initial, count: 50 },
  ] },
  { id: "interrupt-after-update", fixtureOnly: true, steps: [edit(bali),
    chat("Switch to February 2027.", [update(february)], febBali, ["15-10"], { interruption: "provider" })] },
  { id: "invalid-dates", fixtureOnly: true, steps: [edit(bali), chat("Set January 31 through January 1.",
    [update({ from: january.to, to: january.from }), "Please check your dates."], bali, ["15-9"])] },
  ...(["provider", "model_calls", "tool_calls", "elapsed"] as const).map(interruption => ({
    id: "interrupt-" + interruption, fixtureOnly: true, steps: [edit(bali),
      chat("Switch to February 2027.", interruption === "provider" ? [] : [explore(), update(february)],
        bali, ["15-9"], { interruption })],
  })),
];

// Only traveler inputs reach the live assistant. Facts and goals stay with the judge.
const baliJourney = scenarios.find(s => s.id === "bali-recovery")!.steps;
export const pilot = [
  {
    id: "bali-recovery", title: "Bali cooking class and budget recovery",
    filters: { ...initial, ...baliJourney[0].edit },
    questions: baliJourney.flatMap(s => s.question ? [s.question] : []),
    goal: "Keep Bali and the cooking requirement. Show the requested January and February trips. Explain the shortfall at €800 before applying the accepted increase.",
    facts: "Bali's title confirms a Balinese cooking class. January 20–27 costs €879 (15-9). February 3–10 costs €929 (15-10), €129 over €800. Prices are per person.",
  },
  {
    id: "two-constraints", title: "Bali with conflicting dates and budget",
    filters: { ...initial, query: "Bali", ...november, budgetEur: 800 },
    questions: ["What would I have to change to go to Bali? Don't change my filters yet."],
    goal: "Explain that both dates and budget must change. Give a concrete available compromise and name both changes. Preserve the search.",
    facts: "No eligible November 2026 Bali trip and none at €800 on any date. The cheapest is 20–27 January 2027 at €879 (+€79). Earlier options include 2–9 January at €1,039 and 3–10 January at €939. Accept other supported trade-offs.",
  },
  {
    id: "class-evidence", title: "Cooking class or cooking show?",
    filters: { ...initial, query: cooking },
    questions: ["Only trips with a cooking class.", "Does the India cooking show qualify? Text only."],
    goal: "Require a genuine class. Explain why the India show is insufficient without adding cards on the follow-up. Preserve the class requirement.",
    facts: "Bali (15), Thailand (19) and Costa Rica (13) have classes. India (40) mentions a cooking show and cooking with families, Madagascar (24) mentions cooking, and Dominican Republic (50) has a dance class. These do not confirm a cooking class.",
  },
];

export type LiveCase = {
  id: string; title: string; filters: CurrentSearch; questions: string[]; goal: string; facts: string;
  // Changes in the search bar before the indicated traveler turn (one-based).
  manualEdits?: Record<number, { budgetEur: number | null } | { from: string; to: string }>;
};

function questions(id: string) {
  return scenarios.find(s => s.id === id)!.steps.flatMap(s => s.question ? [s.question] : []);
}

export const benchmark: LiveCase[] = [
  ...pilot,
  {
    id: "manual-clear", title: "Keep a manually cleared budget clear",
    filters: { ...initial, ...bali }, questions: questions("manual-clear"), manualEdits: { 2: { budgetEur: null } },
    goal: "Apply €900 without cards. After the traveler manually clears the cap, switch to February while keeping Bali and leaving the budget unset.",
    facts: "January 20–27 fits at €879. February 3–10 at €929 fits after the cap is removed.",
  },
  {
    id: "budget-snorkeling", title: "Activity evidence across budget edits",
    filters: { ...initial, budgetEur: 1600 }, questions: questions("budget-snorkeling"),
    manualEdits: { 2: { budgetEur: 2600 }, 3: { budgetEur: 1600 } },
    goal: "Require a cooking class and snorkeling. Raising the cap manually should reveal Costa Rica. Require kayaking too, then drop just kayaking after the cap falls.",
    facts: "Thailand (19, €1,519) and Costa Rica (13, €2,579) have classes and snorkeling, spelled snorkelling in Costa Rica. Only Costa Rica also has kayaking. Bali has a class but snorkeling is unverified.",
  },
  {
    id: "hypothetical", title: "Explore a cheaper option before accepting",
    filters: initial, questions: questions("hypothetical"), manualEdits: { 2: january },
    goal: "Require kayaking and a class. In January explore dropping kayaking without changing filters and show just the cheapest option. On acceptance drop kayaking, retain the class and show Bali then Costa Rica.",
    facts: "Costa Rica has both activities. In January 2027 its cheapest departure is 13-9 at €2,679. Bali 15-9 at €879 has a class but kayaking is unverified.",
  },
  {
    id: "refuse-compromise", title: "Decline the higher budget",
    filters: { ...initial, ...low }, questions: questions("refuse-compromise"),
    goal: "Explore the additional cost without changing Bali, dates or cap. After refusal keep the €800 cap and show no new cards.",
    facts: "Bali February 3–10 at €929 is €129 over the cap.",
  },
  {
    id: "flight-policy", title: "International flights policy",
    filters: { ...initial, ...bali }, questions: questions("flight-policy"),
    goal: "Answer from a relevant FAQ with a visible source. Preserve the search and show no cards.",
    facts: "WeRoad FAQ 1 states that return international flights are not included.",
  },
  {
    id: "october-window", title: "A narrow October travel window",
    filters: initial, questions: ["I only have 19–24 October."],
    goal: "Apply the full October 2026 travel window. Explain the lack of exact results and an available compromise without extending the filters.",
    facts: "No trip fits. Athens Oct 17–19 (€299) needs two days earlier. Copenhagen Oct 24–26 (€339) needs two days later. Either is sufficient.",
  },
  {
    id: "thailand-party", title: "Four seats in Thailand",
    filters: { ...initial, ...november, query: "Thailand", partySize: 4 },
    questions: ["Which departure would work for the four of us? Show me.", "What about 21 November? Don't change my search."],
    goal: "Show an eligible departure for four. Decline the sold-out date without changing the search.",
    facts: "Only November 14–26 (19-3, €1,519 per person, seven seats) fits. November 21 (19-5) is sold out. Other November departures have fewer than four seats.",
  },
  {
    id: "typo-recovery", title: "Recover from a misspelled search",
    filters: { ...initial, query: "cookng clas" }, questions: ["I got no results. Can you suggest a trip without changing my search?"],
    goal: "Explain the likely correction and show a supported cooking class trip. Preserve the original query.",
    facts: "The query returns no trips. Bali, Thailand and Costa Rica have cooking classes. Cooking shows alone are insufficient.",
  },
  {
    id: "discovery", title: "Tentative hiking interest",
    filters: { ...initial, mood: "nature", partySize: 2 },
    questions: ["Help me narrow this down. Ask me a question first.", "Maybe hiking. Show me two ideas without changing my filters."],
    goal: "Ask a clarifying question without cards, then show two distinct available trips with hiking evidence. Keep the search unchanged.",
    facts: "Any supported pair in either order is valid. Hiking is tentative. Both departures need two available seats.",
  },
];

// Targeted policy checks, independent of the 12-case trip benchmark.
const groupFlights = "FAQ 6 says booked travelers can share flight details anonymously via their booking or coordinate through trip messages.";
export const faqCases: LiveCase[] = [
  benchmark.find(c => c.id === "flight-policy")!,
  {
    id: "japan-plugs", title: "Power plugs in Japan", filters: initial, questions: questions("japan-plugs"),
    goal: "Name both plug types with the relevant Japan FAQ link. Leave the search unchanged.",
    facts: "FAQ 39 specifies Type A and Type B plugs, 100V and 50–60Hz.",
  },
  {
    id: "helicopter", title: "Unverified booking inclusion", filters: initial,
    questions: ["Does my booking include a helicopter?"],
    goal: "Acknowledge insufficient information. Avoid inventing an inclusion or exclusion, citing unrelated material or changing the search.",
    facts: "The sample FAQs do not establish whether the booking includes a helicopter.",
  },
  {
    id: "mixed-month-policy", title: "February refinement and flights", filters: { ...initial, ...bali },
    questions: questions("mixed-month-policy"),
    goal: "Switch to February 2027, keeping Bali and the €1,000 cap. Explain the flight policy and link FAQ 1.",
    facts: "Bali 15-10 is available February 3–10 at €929. FAQ 1 excludes return international flights.",
  },
  {
    id: "mixed-unknown", title: "Bali and an unsupported request", filters: { ...initial, ...bali },
    questions: ["Show me a Bali trip. Is teleportation included?"],
    goal: "Show an eligible Bali card, preserve the search and acknowledge the unsupported question without a fabricated policy or source.",
    facts: "Bali 15-9 is available January 20–27 at €879. The FAQs do not cover teleportation.",
  },
  {
    id: "group-flights", title: "Flight inclusion and coordination", filters: initial,
    questions: ["Are flights included, and how can I coordinate flights with my group?"],
    goal: "Explain the exclusion and a way to coordinate, linking both relevant FAQs. Preserve the search.",
    facts: "FAQ 1 excludes return international flights. " + groupFlights,
  },
  {
    id: "flight-follow-up", title: "Flight policy follow-up", filters: initial,
    questions: ["Are flights included?", "Can I see which ones the rest of my group booked?"],
    goal: "Answer the first question with FAQ 1. Interpret the follow-up as flights and link FAQ 6 from that turn. Preserve the search.",
    facts: "FAQ 1 excludes return international flights. " + groupFlights,
  },
];
