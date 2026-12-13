import { format, parseISO } from "date-fns";
import { CalendarDays, ChevronDown, RotateCcw, Search, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { resolveDates, type Mood } from "./browse";
import type { CurrentSearch } from "./current-search";

type Controls = {
  filters: CurrentSearch;
  update: (changes: Partial<CurrentSearch>) => void;
};

function TravelDates({ filters, update }: Controls) {
  const dates = resolveDates(filters);
  const from = dates.from ? parseISO(dates.from) : undefined;
  const to = dates.to ? parseISO(dates.to) : undefined;
  const reference = parseISO(filters.referenceDate);
  const [month, setMonth] = useState(from ?? reference);
  const departureOnly = filters.dateMode === "departure";

  function preset(relativeDates?: CurrentSearch["relativeDates"]) {
    if (relativeDates) {
      const { from } = resolveDates({ ...filters, relativeDates });
      if (from) setMonth(parseISO(from));
    }
    update({ relativeDates, from: undefined, to: undefined });
  }

  return (
    <div>
      <label id="travel-dates-label" htmlFor="travel-dates">
        {departureOnly ? "Departure dates" : "Travel window"}
      </label>
      <Dialog.Root onOpenChange={(open) => {
        if (open) setMonth(from ?? reference);
      }}>
        <Dialog.Trigger asChild>
          <Button
            type="button"
            variant="outline"
            id="travel-dates"
            aria-labelledby="travel-dates-label travel-dates"
            className="h-11 w-full cursor-pointer justify-between"
          >
            <CalendarDays aria-hidden="true" />
            {from && to ? `${format(from, "d MMM yy")} – ${format(to, "d MMM yy")}`
              : from ? `From ${format(from, "d MMM yyyy")}` : to ? `Until ${format(to, "d MMM yyyy")}` : "Any dates"}
            <ChevronDown aria-hidden="true" />
          </Button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="travel-dates-overlay">
            <Dialog.Content className="catalog-calendar travel-dates-panel">
              <div className="flex items-center justify-between">
                <Dialog.Title className="text-lg font-bold">Choose dates</Dialog.Title>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" aria-label="Close date picker">
                    <X aria-hidden="true" />
                  </Button>
                </Dialog.Close>
              </div>
              <fieldset className="travel-dates-mode">
                <legend className="sr-only">What needs to fit?</legend>
                <label>
                  <input type="radio" name="date-mode" checked={!departureOnly}
                    onChange={() => update({ dateMode: "window" })} />
                  Entire trip
                </label>
                <label>
                  <input type="radio" name="date-mode" checked={departureOnly}
                    onChange={() => update({ dateMode: "departure" })} />
                  Departure only
                </label>
              </fieldset>
              <Dialog.Description className="text-sm text-slate-600" aria-live="polite">
                {from && !to ? `From ${format(from, "d MMM yyyy")}. Pick an end date.`
                  : departureOnly ? "Your trip can end after these dates." : "Leave and return within these dates."}
              </Dialog.Description>
              <Calendar
                mode="range"
                resetOnSelect
                weekStartsOn={1}
                today={reference}
                month={month}
                onMonthChange={setMonth}
                selected={{ from, to }}
                onSelect={(range) => {
                  update({
                    relativeDates: undefined,
                    from: range?.from && format(range.from, "yyyy-MM-dd"),
                    to: range?.to && format(range.to, "yyyy-MM-dd"),
                  });
                }}
                fixedWeeks
                className="travel-dates-grid p-0"
                classNames={{ week: "mt-1 flex w-full" }}
              />
              <div className="travel-dates-presets">
                <Button variant="outline" onClick={() => preset("this-month")}>This month</Button>
                <Button variant="outline" onClick={() => preset("next-month")}>Next month</Button>
                <Button variant="ghost" onClick={() => preset()}>Clear</Button>
              </div>
            </Dialog.Content>
          </Dialog.Overlay>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

export function SearchControls({ filters, update }: Controls) {
  const [emptyParty, setEmptyParty] = useState(false);

  return (
    <div className="catalog-search-fields">
      <label>
        Destination or activity
        <span className="relative block">
          <Search size={18} aria-hidden="true" className="absolute top-3 left-3 text-slate-500" />
          <input type="search" placeholder="Try Bali or cooking class" value={filters.query ?? ""}
            onChange={(event) => update({ query: event.target.value })} />
        </span>
      </label>
      <TravelDates filters={filters} update={update} />
      <label>
        Travelers
        <input type="number" min={1} step={1} value={emptyParty ? "" : filters.partySize}
          onChange={(event) => {
            setEmptyParty(event.target.value === "");
            update({ partySize: Math.max(1, Math.floor(Number(event.target.value))) });
          }}
          onBlur={() => setEmptyParty(false)} />
      </label>
      <div>
        <label htmlFor="budget">Max budget (€)</label>
        <div className="flex gap-2">
          <input id="budget" type="number" min={0} placeholder="No limit" value={filters.budgetEur ?? ""}
            onChange={(event) => update({
              budgetEur: event.target.value === "" ? undefined : Math.max(0, Number(event.target.value)),
            })} />
          <select aria-label="Budget applies to" value={filters.budgetScope ?? "person"}
            onChange={(event) => update({ budgetScope: event.target.value === "party" ? "party" : "person" })}>
            <option value="person">Per person</option>
            <option value="party">Whole party</option>
          </select>
        </div>
      </div>
    </div>
  );
}

export function RankingControls({ filters, update, reset }: Controls & { reset: () => void }) {
  return (
    <div className="catalog-ranking">
      <label>
        Prefer
        <select value={filters.mood ?? ""}
          onChange={(event) => update({ mood: (event.target.value || undefined) as Mood | undefined })}>
          <option value="">Any mood</option>
          <option value="nature">Nature</option>
          <option value="culture">Culture</option>
          <option value="relax">Relaxation</option>
          <option value="history">History</option>
          <option value="party">Party</option>
        </select>
      </label>
      <label>
        Feature
        <select value={filters.feature ?? "cheapest"}
          onChange={(event) => update({ feature: event.target.value === "earliest" ? "earliest" : "cheapest" })}>
          <option value="cheapest">Cheapest</option>
          <option value="earliest">Earliest</option>
        </select>
      </label>
      <Button type="button" variant="ghost" onClick={reset} className="cursor-pointer text-[#b91f38]">
        <RotateCcw aria-hidden="true" /> Reset
      </Button>
    </div>
  );
}
