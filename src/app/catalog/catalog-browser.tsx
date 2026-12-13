"use client";

import { format, parseISO } from "date-fns";
import { ArrowLeft, ArrowUpRight, CalendarDays, ChevronDown, ChevronRight, CircleCheck, Columns2, Info, SlidersHorizontal, UsersRound, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { FaqChat } from "@/components/faq-chat";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DeveloperPanel } from "./developer-panel";
import type { BrowsableTrip, BrowseTrip, Departure, Exclusions } from "./browse";
import { createTripSearch, type CurrentSearch, type TripResult } from "./current-search";
import { useSearchSession } from "./search-session";
import { RankingControls, SearchControls } from "./search-controls";
import { SearchAlternatives } from "./search-alternatives";
import { ActivityControls, ActivityEvidence } from "./activity-controls";
import { activityChecksIncomplete, searchWithActivityChecks } from "./activity-checks";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const euro = new Intl.NumberFormat("en-IE", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

function dates(departure: Departure) {
  const [startYear, startMonth, startDay] = departure.startingDate.split("-").map(Number);
  const [endYear, endMonth, endDay] = departure.endingDate.split("-").map(Number);
  const end = `${endDay} ${months[endMonth - 1]} ${endYear}`;
  if (departure.startingDate === departure.endingDate) return end;
  if (startYear === endYear && startMonth === endMonth) return `${startDay}–${end}`;

  const start = `${startDay} ${months[startMonth - 1]}`;
  return startYear === endYear
    ? `${start} – ${end}`
    : `${start} ${startYear} – ${end}`;
}

function seats(departure: Departure) {
  return `${departure.seatsLeft} ${departure.seatsLeft === 1 ? "seat" : "seats"} left`;
}

function TripCard({ trip, onOpen, filters }: {
  trip: TripResult;
  onOpen: () => void;
  filters: CurrentSearch;
}) {
  const [excerpt] = trip.excerpts;
  const showExcerpt = excerpt && excerpt.text !== trip.title && excerpt.text !== trip.destinationLabel;
  const departure = trip.featuredDeparture;

  return (
    <article className="catalog-card">
      <div className="catalog-card-meta">
        <span>{trip.destinationLabel}</span>
        <span>{trip.numberOfDays} days</span>
      </div>
      <h3>{trip.title}</h3>
      {showExcerpt ? (
        <p className="catalog-excerpt"><strong>{excerpt.source}</strong> · {excerpt.text}</p>
      ) : (
        <p className="catalog-description">{trip.shortDescription}</p>
      )}
      <ActivityEvidence evidence={trip.activityEvidence} />
      {filters.mood && <p className="catalog-mood">{filters.mood} · {trip.moods[filters.mood]}/100</p>}
      <div className="catalog-featured">
        <p><CalendarDays size={16} aria-hidden="true" /> {dates(departure)}</p>
        <p><UsersRound size={16} aria-hidden="true" /> {seats(departure)}</p>
      </div>
      <div className="catalog-card-footer">
        <p>{filters.feature === "earliest" ? "Earliest" : "From"} <strong>{euro.format(departure.priceEur)}</strong><small>per person</small></p>
        <button type="button" onClick={onOpen} aria-label={`View departures for ${trip.title}`}>
          View departures <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

function DeparturePicker({ trip, close }: { trip: BrowsableTrip; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(trip.featuredDeparture);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="catalog-dialog"
      aria-labelledby="departure-trip"
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
    >
      <div className="catalog-dialog-panel">
        <div className="catalog-dialog-header">
          <div>
            <p className="catalog-card-meta">{trip.destinationLabel} · {trip.numberOfDays} days</p>
            <h2 id="departure-trip">{trip.title}</h2>
          </div>
          <button type="button" aria-label="Close departures" onClick={() => dialog.current?.close()}>
            <X size={21} aria-hidden="true" />
          </button>
        </div>
        <fieldset className="catalog-options">
          <legend>Choose a departure</legend>
          {trip.departures.map((departure) => (
            <label key={departure.id} className="catalog-departure">
              <input
                type="radio"
                name="departure"
                value={departure.id}
                checked={departure.id === selected.id}
                onChange={() => setSelected(departure)}
              />
              <span>
                <strong>{dates(departure)}</strong>
                <small>{seats(departure)} · Ages {departure.ageBand}</small>
              </span>
              <span>
                <strong>{euro.format(departure.priceEur)}</strong>
                <small>per person</small>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="catalog-dialog-footer">
          <p><CircleCheck size={16} aria-hidden="true" /> Selected {dates(selected)}</p>
          <a href={trip.url} target="_blank" rel="noreferrer">
            Open trip on WeRoad <ArrowUpRight size={17} aria-hidden="true" />
          </a>
          <small>Prices and availability are simulated. Check the original trip page for live departures.</small>
        </div>
      </div>
    </dialog>
  );
}

function ReferenceDatePicker({ value, onChange }: { value: string; onChange: (date: string) => void }) {
  const [open, setOpen] = useState(false);
  const selected = parseISO(value);

  return (
    <div className="flex items-center gap-2">
      <label id="reference-date-label" htmlFor="reference-date">Reference date</label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id="reference-date"
            aria-labelledby="reference-date-label reference-date"
            type="button"
            variant="outline"
            className="h-[38px] w-40 cursor-pointer justify-between max-[350px]:w-36"
          >
            <CalendarDays data-icon="inline-start" aria-hidden="true" />
            {format(selected, "d MMM yyyy")}
            <ChevronDown data-icon="inline-end" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          aria-label="Choose reference date"
          align="end"
          sideOffset={8}
          collisionPadding={8}
          className="catalog-calendar max-h-(--radix-popover-content-available-height) w-auto overflow-y-auto p-0"
        >
          <Calendar
            mode="single"
            required
            autoFocus
            weekStartsOn={1}
            defaultMonth={selected}
            selected={selected}
            onSelect={(date) => {
              onChange(format(date, "yyyy-MM-dd"));
              setOpen(false);
            }}
            className="[--cell-size:2.5rem]"
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function CatalogBrowser({ trips, initialDate }: { trips: BrowseTrip[]; initialDate: string }) {
  const initial: CurrentSearch = { partySize: 1, referenceDate: initialDate };
  const chat = useSearchSession(initial);
  const { session, update, reset } = chat;
  const { filters } = session;
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [comparisonFiltersOpen, setComparisonFiltersOpen] = useState(false);
  const comparing = session.open && comparisonOpen;
  const compareButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useState<{ tripId: number; filters: CurrentSearch }>();
  const searchCatalog = useMemo(() => createTripSearch(trips), [trips]);
  const search = useMemo(() => (filters: CurrentSearch, exclusions?: Exclusions) =>
    searchWithActivityChecks(searchCatalog, filters, session.activityChecks, exclusions), [searchCatalog, session.activityChecks]);
  const incomplete = activityChecksIncomplete(filters.requiredActivities, session.activityChecks);
  const { results, exclusions } = useMemo(() => {
    if (session.results && session.exclusions) return { results: session.results, exclusions: session.exclusions };
    const exclusions: Exclusions = {};
    const local = search(filters, exclusions);
    return { results: session.results ?? local, exclusions };
  }, [filters, search, session.results, session.exclusions]);
  const openTrip = opened?.filters === filters && results.find((trip) => trip.id === opened.tripId);

  const alternatives = (
    <SearchAlternatives key={JSON.stringify(filters)} filters={filters} search={search} update={update} />
  );

  function showComparison(open: boolean) {
    setComparisonOpen(open);
    setComparisonFiltersOpen(false);
    requestAnimationFrame(() => (open ? backButton : compareButton).current?.focus());
  }

  function renderCards(matches: TripResult[]) {
    return matches.map((trip) => (
      <TripCard key={trip.id} trip={trip} filters={filters} onOpen={() => setOpened({ tripId: trip.id, filters })} />
    ));
  }

  return (
    <div
      className="catalog-workspace"
      data-chat-open={session.open}
      data-comparing={comparing}
      data-comparison-filters-open={comparisonFiltersOpen}
    >
      {comparing && (
        <header className="catalog-comparison-header">
          <h2 id="comparison-title">Trip comparison</h2>
          <div className="catalog-comparison-actions">
            <Button ref={backButton} type="button" variant="outline" className="cursor-pointer" onClick={() => showComparison(false)}>
              <ArrowLeft aria-hidden="true" /> Back to chat
            </Button>
            <Button
              type="button"
              variant="outline"
              className="catalog-comparison-filters cursor-pointer"
              aria-expanded={comparisonFiltersOpen}
              aria-controls="catalog-filters"
              onClick={() => setComparisonFiltersOpen(!comparisonFiltersOpen)}
            >
              <SlidersHorizontal aria-hidden="true" /> {comparisonFiltersOpen ? "Hide filters" : "Edit filters"}
            </Button>
          </div>
        </header>
      )}
      <section id="catalog-filters" className="catalog-controls" aria-label="Search trips">
        <SearchControls filters={filters} update={update} />
        <ActivityControls
          activities={filters.requiredActivities}
          remove={chat.removeActivity}
          incomplete={incomplete}
          hasMatches={results.length > 0}
        />
        <div className="catalog-control-fields">
          <div className="catalog-simulation">
            <Info size={17} aria-hidden="true" />
            <p>Prices and availability are simulated.</p>
          </div>
          <ReferenceDatePicker value={filters.referenceDate} onChange={(referenceDate) => update({ referenceDate })} />
        </div>
        {session.open && (
          <RankingControls filters={filters} update={update} reset={() => {
            setComparisonOpen(false);
            reset();
          }} />
        )}
      </section>
      <FaqChat
        chat={chat}
        onClose={() => setComparisonOpen(false)}
        inspector={<DeveloperPanel session={session} results={results} exclusions={exclusions} />}
      >
        {!comparing && (
          <section aria-labelledby="inline-results-title">
            <div className="catalog-inline-heading">
              <h3 id="inline-results-title">Current search matches</h3>
              <Button ref={compareButton} type="button" variant="outline" className="cursor-pointer" onClick={() => showComparison(true)}>
                <Columns2 aria-hidden="true" /> Compare trips
              </Button>
            </div>
            {results.length ? (
              <div className="catalog-inline-cards">{renderCards(results.slice(0, 3))}</div>
            ) : alternatives}
          </section>
        )}
      </FaqChat>
      {(!session.open || comparing) && (
        <section
          className="catalog-results"
          aria-labelledby={comparing ? "comparison-title" : "catalog-results-title"}
          tabIndex={comparing ? 0 : undefined}
        >
          <div className="catalog-results-heading">
            {!comparing && <h2 id="catalog-results-title">Available trips</h2>}
            <p role="status">{results.length} of {trips.length} trips</p>
            {!session.open && <RankingControls filters={filters} update={update} reset={reset} />}
          </div>
          {results.length ? (
            <div className="catalog-grid">{renderCards(results)}</div>
          ) : alternatives}
        </section>
      )}
      {openTrip && <DeparturePicker trip={openTrip} close={() => setOpened(undefined)} />}
    </div>
  );
}
