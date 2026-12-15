import { format, parseISO } from "date-fns";
import { ChevronDown, ExternalLink, SquareTerminal } from "lucide-react";
import { Collapsible } from "radix-ui";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ToolResult } from "@/lib/agent/chat-events";
import { resolveDates, type Exclusions } from "./browse";
import type { CurrentSearch, TripResult } from "./current-search";
import type { Session } from "./search-session";

const reasons = {
  budget: "Over budget", dates: "Outside dates", seats: "Too few seats", activity: "Activity unverified",
  soldOut: "Sold out", closed: "Sales closed", started: "Already started", query: "Outside query",
} satisfies Record<keyof Exclusions, string>;

function duration(ms: number) {
  if (ms < 1) return "<1 ms";
  return ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toFixed(2) + " s";
}

function count(n: number, unit: string) {
  return n + " " + unit + (n === 1 ? "" : "s");
}

// Only repeat short, plain travel labels in the presenter view.
function travelLabel(text: string, fallback: string) {
  if (!/^[\p{L}\p{M}0-9 &'’°,.-]{1,100}$/u.test(text) || /\S{24}/.test(text)
    || /\b(bearer|basic|password|token|secret|api[ -]?key|sk-|pk-)/i.test(text)) return fallback;
  return text;
}

function constraints(filters: CurrentSearch) {
  const { from, to } = resolveDates(filters);
  const date = (value: string) => format(parseISO(value), "d MMM yyyy");
  const required = [
    filters.query?.trim() && travelLabel(filters.query.trim(), "Query hidden"),
    count(filters.partySize, "traveler"),
    "Open sales", "Departs after " + date(filters.referenceDate),
  ];
  if (from || to) {
    const range = from && to ? date(from) + " – " + date(to) : from ? "from " + date(from) : "until " + date(to!);
    required.push((filters.dateMode === "departure" ? "Depart " : "Travel window ") + range);
  }
  if (filters.budgetEur !== undefined) {
    required.push("Up to €" + filters.budgetEur.toLocaleString("en-IE") +
      (filters.budgetScope === "party" ? " for the party" : " per person"));
  }
  for (const activity of filters.requiredActivities ?? []) required.push(travelLabel(activity, "Activity hidden"));
  return required.filter(Boolean).join(" · ");
}

function Excluded({ exclusions }: { exclusions: Exclusions }) {
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1">
      {(Object.keys(reasons) as (keyof Exclusions)[]).map(reason => exclusions[reason] ? (
        <div key={reason} className="flex gap-1">
          <dt>{reasons[reason]}</dt>
          <dd className="font-semibold text-slate-950">{exclusions[reason]}</dd>
        </div>
      ) : null)}
    </dl>
  );
}

const toolLabels = {
  searchFaqs: { action: "Read only", unit: "article" },
  getTripDetails: { action: "Read only", unit: "departure" },
  showTrips: { action: "Shown", unit: "trip" },
  findActivityEvidence: { action: "Read only", unit: "candidate" },
  searchTrips: { action: "Explored", unit: "trip" },
  updateSearchFilters: { action: "Applied", unit: "trip" },
} satisfies Record<ToolResult["tool"], { action: string; unit: string }>;

function ToolRow({ event }: { event: ToolResult }) {
  const { action, unit } = toolLabels[event.tool];
  const unchanged = event.tool === "updateSearchFilters" && !event.fields?.length;
  const label = event.rejected ? "Rejected" : unchanged ? "Unchanged" : action;
  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold text-slate-950">{event.tool}</span>
        <Badge variant="secondary" className={label === "Applied" ? "bg-emerald-50 text-emerald-800" : "text-slate-700"}>{label}</Badge>
        <span className="ml-auto">{duration(event.durationMs)}</span>
      </div>
      <p>
        {event.fields?.length ? event.fields.join(", ") + " · " : ""}
        {event.rejected ? "Search unchanged" : count(event.count, event.candidates ? "candidate" : unit)}
        {event.alternatives ? " · " + count(event.alternatives, "alternative") : ""}
      </p>
      {event.exclusions && Object.keys(event.exclusions).length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-slate-700">Excluded departures</summary>
          <Excluded exclusions={event.exclusions} />
        </details>
      )}
    </li>
  );
}

function TurnLog({ turns, streaming }: Pick<Session, "turns" | "streaming">) {
  const [index, setIndex] = useState(turns.length - 1);
  const turn = turns[index];
  if (!turn) return <p>Send a message to inspect tool calls and timing.</p>;
  const pending = streaming && index === turns.length - 1;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          aria-label="Inspect turn"
          className="rounded-md border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-900"
          value={index}
          onChange={event => setIndex(Number(event.target.value))}
        >
          {turns.map((_, i) => <option key={i} value={i}>Turn {i + 1}{i === turns.length - 1 ? " (latest)" : ""}</option>)}
        </select>
        <span>
          {turn.status ? "Interrupted · " : ""}
          {pending ? "Streaming…" : turn.durationMs === undefined ? "Timing unavailable" : duration(turn.durationMs) + " total"}
        </span>
      </div>
      {turn.tools?.length ? (
        <ol className="divide-y divide-slate-200">
          {turn.tools.map((event, i) => <ToolRow key={i} event={event} />)}
        </ol>
      ) : <p className="mt-2">{pending ? "Waiting for tools…" : "No tool results recorded."}</p>}
      {turn.recommendations && <p>Shown · {count(turn.recommendations.trips.length, "trip")}</p>}
      {turn.traceUrl && (
        <a className="inline-flex items-center gap-1 font-semibold text-rose-800 underline" href={turn.traceUrl} target="_blank" rel="noreferrer">
          Open trace <ExternalLink size={13} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

export function DeveloperPanel({ session, results, exclusions }: {
  session: Session;
  results: TripResult[];
  exclusions: Exclusions;
}) {
  const { filters, turns, streaming } = session;
  const departures = results.reduce((sum, trip) => sum + trip.departures.length, 0);
  return (
    <Collapsible.Root className="@container mt-2 text-xs leading-5 text-slate-600 tabular-nums">
      <Collapsible.Trigger asChild>
        <Button type="button" variant="ghost" size="sm" className="group cursor-pointer text-slate-600">
          <SquareTerminal aria-hidden="true" /> Developer panel
          <ChevronDown aria-hidden="true" className="group-data-[state=open]:rotate-180" />
        </Button>
      </Collapsible.Trigger>
      <Collapsible.Content role="region" aria-label="Search inspection"
        className="mt-1 grid min-w-0 gap-4 rounded-2xl border border-slate-200 bg-white p-4 @2xl:grid-cols-2">
        <div className="min-w-0 space-y-2 wrap-anywhere">
          <h3 className="text-sm font-bold text-slate-950">Current search</h3>
          <p>{count(results.length, "trip")} · {count(departures, "departure")}</p>
          <div>
            <h4 className="font-semibold text-slate-900">Hard constraints</h4>
            <p>{constraints(filters)}</p>
          </div>
          <div>
            <h4 className="font-semibold text-slate-900">Soft constraints</h4>
            <p>{filters.mood ? filters.mood[0].toUpperCase() + filters.mood.slice(1) : "No mood preference"}
              {" · "}{filters.feature === "earliest" ? "Earliest" : "Cheapest"} departure first</p>
          </div>
          <div>
            <h4 className="font-semibold text-slate-900">Excluded departures</h4>
            <Excluded exclusions={exclusions} />
            <p className="text-slate-600">Each departure counts under its first failed check.</p>
          </div>
        </div>
        <div className="min-w-0 border-t border-slate-200 pt-3 @2xl:border-t-0 @2xl:border-l @2xl:pt-0 @2xl:pl-4">
          <TurnLog key={turns.length} turns={turns} streaming={streaming} />
        </div>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
