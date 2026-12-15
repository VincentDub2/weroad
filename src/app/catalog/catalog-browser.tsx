"use client";

import { format, parseISO } from "date-fns";
import { ArrowUpRight, CalendarDays, ChevronDown, ChevronRight, CircleCheck, Info, UsersRound, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Recommendations } from "@/lib/agent/chat-events";
import { TripAssistant } from "@/components/trip-assistant";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DeveloperPanel } from "./developer-panel";
import { browseTrips, resolveDates, type BrowsableTrip, type BrowseTrip, type Departure, type Exclusions } from "./browse";
import { createTripSearch, type CurrentSearch, type TripResult } from "./current-search";
import { useSearchSession } from "./use-search-session";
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

type CardTrip = Pick<BrowseTrip, "title" | "destinationLabel" | "numberOfDays" | "moods" | "shortDescription">
  & Recommendations["trips"][number] & { excerpts?: TripResult["excerpts"] };

function TripCard({ trip, onOpen, filters, compact = false, unavailable = false }: {
  trip: CardTrip;
  compact?: boolean;
  unavailable?: boolean;
  onOpen: () => void;
  filters: CurrentSearch;
}) {
  const excerpt = trip.excerpts?.[0];
  const showExcerpt = excerpt && excerpt.text !== trip.title && excerpt.text !== trip.destinationLabel;
  const departure = trip.featuredDeparture;

  return (
    <article className="catalog-card">
      <div className="catalog-card-meta">
        <span>{trip.destinationLabel}</span>
        <span>{trip.numberOfDays} days</span>
      </div>
      <h3>{trip.title}</h3>
      {!compact && (showExcerpt ? (
        <p className="catalog-excerpt"><strong>{excerpt.source}</strong> · {excerpt.text}</p>
      ) : (
        <p className="catalog-description">{trip.shortDescription}</p>
      ))}
      <ActivityEvidence evidence={trip.activityEvidence} />
      {!compact && filters.mood && <p className="catalog-mood">{filters.mood} · {trip.moods[filters.mood]}/100</p>}
      <div className="catalog-featured">
        <p><CalendarDays size={16} aria-hidden="true" /> {dates(departure)}</p>
        {unavailable ? <p>This departure is no longer available for your group.</p> :
          <p><UsersRound size={16} aria-hidden="true" /> {seats(departure)}</p>}
      </div>
      <div className="catalog-card-footer">
        <p>{filters.feature === "earliest" ? "Earliest" : "From"} <strong>{euro.format(departure.priceEur)}</strong><small>per person</small></p>
        <button type="button" disabled={unavailable} onClick={onOpen} aria-label={`View departures for ${trip.title}`}>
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
  const [openTrip, setOpenTrip] = useState<BrowsableTrip>();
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

  function renderRecommendations(cards: Recommendations) {
    return (
      <div className="catalog-recommendations">
        {cards.trips.map(card => {
          const trip = trips.find(item => item.id === card.id);
          if (!trip) return <p key={card.id}>This trip is no longer available.</p>;
          // Respect the original dates and budget, but never offer an expired or undersized departure.
          const [available] = browseTrips([trip], {
            ...cards.filters, ...resolveDates(cards.filters), relativeDates: undefined,
            referenceDate: filters.referenceDate,
            partySize: Math.max(filters.partySize, cards.filters.partySize),
          });
          const featured = available?.departures.find(d => d.id === card.featuredDeparture.id);
          return (
            <TripCard key={card.id} compact trip={{ ...trip, ...card }} filters={cards.filters}
              unavailable={!featured}
              onOpen={() => featured && setOpenTrip({ ...available, featuredDeparture: featured })} />
          );
        })}
      </div>
    );
  }

  return (
    <div className="catalog-workspace" data-chat-open={session.open}>
      {!session.open && (
        <section className="catalog-controls" aria-label="Search trips">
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
        </section>
      )}
      <TripAssistant
        chat={chat}
        renderRecommendations={renderRecommendations}
        inspector={<DeveloperPanel session={session} results={results} exclusions={exclusions} />}
      />
      {!session.open && (
        <section className="catalog-results" aria-labelledby="catalog-results-title">
          <div className="catalog-results-heading">
            <h2 id="catalog-results-title">Available trips</h2>
            <p role="status">{results.length} of {trips.length} trips</p>
            <RankingControls filters={filters} update={update} reset={reset} />
          </div>
          {results.length ? (
            <div className="catalog-grid">
              {results.map(trip => (
                <TripCard key={trip.id} trip={trip} filters={filters} onOpen={() => setOpenTrip(trip)} />
              ))}
            </div>
          ) : (
            <SearchAlternatives key={JSON.stringify(filters)} filters={filters} search={search} update={update} />
          )}
        </section>
      )}
      {openTrip && <DeparturePicker trip={openTrip} close={() => setOpenTrip(undefined)} />}
    </div>
  );
}
