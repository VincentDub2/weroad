import sample from "../../../samples/trips.json";
import type { BrowseTrip } from "./browse";

export const referenceDate = sample.exportedAt;

export const trips: BrowseTrip[] = sample.travels.map((trip) => ({
  id: trip.id,
  title: trip.title,
  destination: trip.destination,
  description: trip.description,
  itinerary: trip.itinerary,
  moods: trip.moods,
  destinationLabel: trip.destinationLabel,
  url: trip.url,
  shortDescription: trip.shortDescription ?? trip.description,
  numberOfDays: trip.numberOfDays,
  scheduledDepartures: trip.tours.map((departure) => ({
    id: departure.id,
    startingDate: departure.startingDate,
    endingDate: departure.endingDate,
    priceEur: departure.priceEur,
    salesStatus: departure.salesStatus,
    seatsLeft: departure.seatsLeft,
    ageBand: departure.ageBand,
  })),
}));
