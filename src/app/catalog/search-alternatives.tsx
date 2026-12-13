import { format, parseISO } from "date-fns";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { searchWithAlternatives } from "./alternatives";
import type { createTripSearch, CurrentSearch } from "./current-search";

const euro = new Intl.NumberFormat("en-IE", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

function dateLabel(date: string) {
  return format(parseISO(date), "d MMM yyyy");
}

function daysLabel(days: number) {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

function nextStep(search: ReturnType<typeof createTripSearch>, { partySize, referenceDate, query }: CurrentSearch) {
  const availability = { partySize, referenceDate };
  if (!search(availability).length) {
    return "There are no upcoming departures with enough seats for your group.";
  }
  if (query?.trim() && !search({ ...availability, query }).length) {
    return "Try another destination or activity to find a departure with room for your group.";
  }
  return "Try changing both your dates and budget.";
}

export function SearchAlternatives({ filters, search, update }: {
  filters: CurrentSearch;
  search: ReturnType<typeof createTripSearch>;
  update: (changes: Partial<CurrentSearch>) => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  const { alternatives } = searchWithAlternatives(search, filters);
  const budgetUnit = filters.budgetScope === "party" ? "for the whole party" : "per person";

  return (
    <div className="catalog-empty">
      <h3>{filters.requiredActivities?.length ? "No verified matches" : "No trips match your search"}</h3>
      {alternatives.length > 0 && !dismissed ? (
        <>
          <p>These departures are available with one change to your search.</p>
          <ul aria-label="Available alternatives" className="mt-4 grid max-w-3xl gap-3 sm:grid-cols-2">
            {alternatives.map(offer => {
              const { departure } = offer;
              const dateChanges = offer.kind === "dates" ? [
                offer.earlierDays > 0 && offer.changes.from &&
                  `start the date range ${daysLabel(offer.earlierDays)} earlier on ${dateLabel(offer.changes.from)}`,
                offer.laterDays > 0 && offer.changes.to &&
                  `extend the end ${daysLabel(offer.laterDays)} later to ${dateLabel(offer.changes.to)}`,
              ].filter(Boolean).join(" and ") : "";

              return (
                <li key={offer.kind} className="flex flex-col items-start gap-2 rounded-lg border bg-white p-4">
                  <h4 className="font-bold">{offer.trip.title}</h4>
                  <p>{dateLabel(departure.startingDate)} – {dateLabel(departure.endingDate)}</p>
                  <p>{euro.format(departure.priceEur)} per person · {departure.seatsLeft} {departure.seatsLeft === 1 ? "seat" : "seats"} left</p>
                  <p>
                    {offer.kind === "budget"
                      ? `${euro.format(offer.gapEur)} over your budget ${budgetUnit}.`
                      : `You could ${dateChanges}.`}
                  </p>
                  <Button type="button" className="mt-auto cursor-pointer" onClick={() => update(offer.changes)}>
                    {offer.kind === "budget" ? `Raise budget to ${euro.format(offer.changes.budgetEur)}` : "Extend dates"}
                  </Button>
                </li>
              );
            })}
          </ul>
          <Button type="button" variant="outline" className="mt-4 cursor-pointer" onClick={() => setDismissed(true)}>
            Keep current search
          </Button>
        </>
      ) : (!filters.requiredActivities?.length || dismissed) && (
        <p role={dismissed ? "status" : undefined}>
          {dismissed ? "Your search is unchanged."
            : nextStep(search, filters)}
        </p>
      )}
    </div>
  );
}
