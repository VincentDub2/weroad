"use client";

import { format, parseISO } from "date-fns";
import { ArrowUpRight, CalendarDays, ChevronDown, ChevronRight, CircleCheck, Info, UsersRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { browseTrips, type BrowsableTrip, type BrowseTrip, type Departure } from "./browse";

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

function TripCard({ trip, onOpen }: { trip: BrowsableTrip; onOpen: () => void }) {
  const departure = trip.featuredDeparture;

  return (
    <article className="catalog-card">
      <div className="catalog-card-meta">
        <span>{trip.destinationLabel}</span>
        <span>{trip.numberOfDays} days</span>
      </div>
      <h3>{trip.title}</h3>
      <p className="catalog-description">{trip.shortDescription}</p>
      <div className="catalog-featured">
        <p><CalendarDays size={16} aria-hidden="true" /> {dates(departure)}</p>
        <p><UsersRound size={16} aria-hidden="true" /> {seats(departure)}</p>
      </div>
      <div className="catalog-card-footer">
        <p>From <strong>{euro.format(departure.priceEur)}</strong><small>per person</small></p>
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
  const [travelers, setTravelers] = useState("1");
  const [referenceDate, setReferenceDate] = useState(initialDate);
  const [openTrip, setOpenTrip] = useState<BrowsableTrip>();
  const partySize = Math.max(1, Math.floor(Number(travelers)));
  const results = browseTrips(trips, { partySize, referenceDate });

  return (
    <>
      <div className="catalog-controls">
        <div className="catalog-simulation">
          <Info size={19} aria-hidden="true" />
          <p>Prices and availability are simulated.</p>
        </div>
        <div className="catalog-control-fields">
          <label>
            Travelers
            <input
              type="number"
              min={1}
              step={1}
              value={travelers}
              onChange={(event) => setTravelers(event.currentTarget.value)}
              onBlur={() => setTravelers(String(partySize))}
            />
          </label>
          <ReferenceDatePicker value={referenceDate} onChange={setReferenceDate} />
        </div>
      </div>
      <section className="catalog-results" aria-labelledby="catalog-results-title">
        <div className="catalog-results-heading">
          <h2 id="catalog-results-title">Available trips</h2>
          <p role="status">{results.length} of {trips.length} trips</p>
        </div>
        {results.length ? (
          <div className="catalog-grid">
            {results.map((trip) => (
              <TripCard key={trip.id} trip={trip} onOpen={() => setOpenTrip(trip)} />
            ))}
          </div>
        ) : (
          <div className="catalog-empty">
            <h3>No departures for this party and reference date</h3>
            <button type="button" onClick={() => {
              setTravelers("1");
              setReferenceDate(initialDate);
            }}>
              Reset browse filters
            </button>
          </div>
        )}
      </section>
      {openTrip && <DeparturePicker trip={openTrip} close={() => setOpenTrip(undefined)} />}
    </>
  );
}
