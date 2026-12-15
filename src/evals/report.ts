import { answerParts } from "@/lib/agent/chat-events";
import type { CurrentSearch } from "@/app/catalog/current-search";
import type { Assessment } from "./judge";
import type { Recording } from "./pilot";

type Turn = Recording["turns"][number];
type Result = { raw: Recording; assessment: Assessment };
const seconds = (ms: number) => (ms / 1000).toFixed(2) + " s";
const usd = (cost: number | null) => cost === null ? "unknown" : "$" + cost.toFixed(6);
const total = (rows: { costUSD: number | null }[]) => rows.every(r => r.costUSD !== null)
  ? rows.reduce((sum, r) => sum + r.costUSD!, 0) : null;
const tokens = (row: Pick<Assessment, "usage"> | Pick<Turn, "usage">) =>
  row.usage ? row.usage.input + " / " + row.usage.output : "unknown";
const cell = (s: string) => s.replaceAll("|", "\\|").replace(/\s+/g, " ");
const quote = (s: string) => s.split("\n").map(line => "> " + line).join("\n");

function search(f: CurrentSearch) {
  return [f.query, [f.from, f.to].filter(Boolean).join(" to "), f.relativeDates,
    f.partySize + (f.partySize === 1 ? " traveler" : " travelers"),
    f.budgetEur !== undefined && "€" + f.budgetEur + (f.budgetScope === "party" ? " total" : " per person"),
    f.mood, f.requiredActivities?.length && "Required • " + f.requiredActivities.join(", ")].filter(Boolean).join(" · ");
}

function toolLine(tool: Turn["tools"][number]) {
  const input = tool.input as Record<string, unknown> | undefined;
  const output = tool.output as {
    count?: number; activityChecksIncomplete?: boolean; candidates?: unknown[]; error?: string; departures?: unknown[];
    cards?: { departureId: string }[]; results?: { featuredDeparture: { id: string } }[];
    alternatives?: { departure: { id: string }; gapEur?: number }[];
  } | undefined;
  const args = JSON.stringify(input?.tripIds ?? input);
  const detail = tool.error ? "tool error" : output?.error ?? output?.cards?.map(c => c.departureId).join(", ")
    ?? (output?.candidates ? output.candidates.length + " candidates"
      : output?.departures ? output.departures.length + " eligible departures"
      : output?.count !== undefined ? [output.count + (output.count === 1 ? " match" : " matches"),
        output.activityChecksIncomplete && "activity checks incomplete",
        output.results?.map(t => t.featuredDeparture.id).join(", "),
        ...output.alternatives?.map(a => a.departure.id + (a.gapEur ? " (+€" + a.gapEur + ")" : " (date change)")) ?? [],
      ].filter(Boolean).join(" · ") : "see JSON");
  return "- **" + tool.name + "** `" + args + "` → " + detail;
}

export function verdict(raw: Recording, assessment: Assessment) {
  if (raw.turns.some(t => t.violations.length)) return "FAIL";
  if (raw.turns.some(t => t.interruption)) return "INTERRUPTED";
  return assessment.decision?.verdict ?? "UNKNOWN";
}

export function conversationReport(raw: Recording, assessment: Assessment) {
  const { scenario, turns } = raw;
  const d = assessment.decision;
  const problems = turns.flatMap((t, i) => t.violations.map(v => "Turn " + (i + 1) + " — " + v));
  const lines = [
    "# " + scenario.title, "", "**" + verdict(raw, assessment) + "** · [Benchmark](summary.md) · [Raw execution](../" +
      scenario.id + ".json) · [Judge JSON](" + scenario.id + ".json)", "",
    scenario.goal, "", "**Catalog reference**  ", scenario.facts, "",
    "## Judge assessment", "", d?.summary ?? assessment.error, "",
    "**Structured inventory** · " + (problems.join(", ") || "No violation detected in returned updates or cards."), "",
  ];
  if (d) {
    lines.push("| Criterion | Score | Evidence |", "|---|---:|---|");
    for (const [name, value] of Object.entries(d.scores)) {
      const label = name[0].toUpperCase() + name.slice(1).replace(/[A-Z]/g, c => " " + c.toLowerCase());
      lines.push("| " + label + " | " + value.score + " | " + cell(value.reason) + " |");
    }
    lines.push("", "Scores range from 0 (missed) to 2 (fully met). N/A means irrelevant. Unknown means insufficient evidence.", "");
    for (const f of d.failures) {
      lines.push("### Turn " + f.turn + " · " + f.category, "", f.observation, "", "**Evidence**  ", f.evidence, "",
        "**Expected outcome**  ", f.expectedOutcome, "", "**Possible cause for investigation**  ", f.possibleCause, "");
    }
  }
  lines.push("## Conversation", "");
  turns.forEach((t, i) => {
    lines.push("### Turn " + (i + 1), "", "[Langfuse trace](" + t.traceUrl + ") · `" + t.traceId + "`" +
      (t.exportFailed ? " · Export failed" : ""), "", ...(t.manualEdit ? ["**Manual edit** · `" + JSON.stringify(t.manualEdit.change) + "` · Featured departures · " +
        (t.manualEdit.featured.join(", ") || "none"), ""] : []),
      "**Starting search** · " + search(t.before), "",
      "**Traveler**", "", quote(t.question), "", "**Assistant**", "");
    for (const { text, card } of answerParts(t.answer, t.cards[0])) {
      if (text.trim()) lines.push(quote(text.trim()), "");
      if (card) {
        const dep = card.featuredDeparture;
        lines.push("- Card `" + dep.id + "` · " + dep.startingDate + " to " + dep.endingDate +
          " · €" + dep.priceEur + " · " + dep.seatsLeft + " seats", "");
      }
    }
    if (t.interruption) lines.push("**Interrupted** · " + t.interruption.reason, "");
    if (!t.cards.length) lines.push("No cards displayed.", "");
    for (const check of t.updates.at(-1)?.checks ?? []) {
      lines.push("", "**Accepted evidence for " + check.activity + "**", "");
      for (const { tripId, evidence } of check.reviews) {
        if (evidence) lines.push("- Trip " + tripId + " · " + evidence.source + " · “" + evidence.text + "”");
      }
    }
    for (const source of t.sources) lines.push("- " + source.title + " · " + source.url);
    lines.push("", "**Search after the turn** · " + (t.updates.length ? search(t.after) : "Unchanged"), "",
      "**Tool calls**", "", ...t.tools.map(toolLine), t.tools.length ? "" : "None", "");
  });
  lines.push("## Execution", "", "| Step | Time | Model calls | Tokens in / out | Cost |",
    "|---|---:|---:|---:|---:|",
    ...turns.map((t, i) => "| Turn " + (i + 1) + " | " + seconds(t.ms) + " | " + t.calls + " | " + tokens(t) + " | " + usd(t.costUSD) + " |"),
    "| Judge | " + seconds(assessment.ms) + " | " + (assessment.ms ? 1 : 0) + " | " + tokens(assessment) + " | " + usd(assessment.costUSD) + " |",
    "", "Session `" + raw.sessionId + "` · Judge `" + assessment.model + "` · Rubric `" + assessment.rubric + "`", "");
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

export function summaryReport(run: { started: string; model: string }, results: Result[]) {
  const turns = results.flatMap(r => r.raw.turns);
  const counts = Object.entries(Object.groupBy(results, r => verdict(r.raw, r.assessment)));
  const failures = results.flatMap(r => r.assessment.decision?.failures.map(f =>
    "- [" + r.raw.scenario.title + "](" + r.raw.scenario.id + ".md) · Turn " + f.turn + " · " + f.category + " — " + f.observation) ?? []);
  return ["# WeRoad agent benchmark", "", run.started + " · [Run configuration](../run.json)", "",
    "**" + counts.map(([key, group]) => group!.length + " " + key).join(" · ") + "**", "",
    "| Conversation | Verdict | Turns | Agent time | Agent cost | Judge cost |", "|---|---|---:|---:|---:|---:|",
    ...results.map(({ raw, assessment }) => "| [" + raw.scenario.title + "](" + raw.scenario.id + ".md) | " +
      verdict(raw, assessment) + " | " + raw.turns.length + " | " + seconds(raw.turns.reduce((sum, t) => sum + t.ms, 0)) +
      " | " + usd(total(raw.turns)) + " | " + usd(assessment.costUSD) + " |"),
    "", "## Findings to review", "", ...failures,
    ...(!failures.length ? ["The judge reported no failures. Check its reasoning against the conversation and accepted evidence."] : []),
    ...results.flatMap(({ raw, assessment }) => [
      ...raw.turns.flatMap(t => t.violations.map(v => "- " + raw.scenario.id + " · " + v)),
      ...(assessment.error ? ["- " + raw.scenario.id + " · " + assessment.error] : []),
    ]),
    "", "Structured inventory violations · " + turns.flatMap(t => t.violations).length,
    "", "## Usage", "",
    "- Agent `" + run.model + "` · " + turns.length + " turns · " + turns.reduce((n, t) => n + t.calls, 0) +
      " generations · " + turns.flatMap(t => t.tools).length + " tools · " + usd(total(turns)),
    "- Judge `" + results[0].assessment.model + "` · " + results.filter(r => r.assessment.ms).length +
      " calls · " + usd(total(results.map(r => r.assessment))),
    "- Total · " + usd(total([...turns, ...results.map(r => r.assessment)])),
    "", "Costs use gateway usage when supplied. Agent times exclude trace export and judging. Each scenario ran once. Review the cited turns before drawing conclusions.", ""].join("\n");
}
