export type Departure = {
  id: string;
  startingDate: string;
  endingDate: string;
  priceEur: number;
  salesStatus: string;
  seatsLeft: number;
  ageBand: string;
};

export type BrowseTrip = {
  id: number;
  title: string;
  destinationLabel: string;
  url: string;
  shortDescription: string;
  numberOfDays: number;
  scheduledDepartures: readonly Departure[];
};

const openSales = new Set([
  "PLANNED",
  "ALMOST_CONFIRMED",
  "CONFIRMED",
  "ALMOST_FULL",
]);

export function browseTrips(
  trips: readonly BrowseTrip[],
  { partySize, referenceDate }: { partySize: number; referenceDate: string },
) {
  return trips.flatMap(({ scheduledDepartures, ...trip }) => {
    const departures = scheduledDepartures
      .filter(
        (departure) =>
          departure.startingDate > referenceDate &&
          departure.seatsLeft > 0 &&
          departure.seatsLeft >= partySize &&
          openSales.has(departure.salesStatus),
      )
      .sort((a, b) => a.priceEur - b.priceEur || a.startingDate.localeCompare(b.startingDate));

    const [featuredDeparture] = departures;
    return featuredDeparture ? [{ ...trip, departures, featuredDeparture }] : [];
  });
}

export type BrowsableTrip = ReturnType<typeof browseTrips>[number];
