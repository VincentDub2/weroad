# WeRoad trip search

Travelers compare trips and find departures that fit their plans.

## Language

**Trip**: A small-group travel itinerary that WeRoad offers on multiple dates.\
_Avoid_: Travel, tour

**Departure**: One scheduled instance of a trip, with its own start and end dates, price, age band and seat availability.\
_Avoid_: Tour, start date

**Available departure**: A departure that has yet to start, has enough seats for the whole party and is planned, almost confirmed, confirmed or almost full. A waiting list or a closed sale rules it out even if seats remain.\
_Avoid_: Confirmed departure

**Party size**: The number of travelers who need seats together on the same departure.\
_Avoid_: Tour group size

**Current search**: The search text, dates and standard filters shared by the page and chat. The conversation separately remembers required experiences and preferences for recommendations.

**Trip comparison**: A view of the trips in the current search that lets a traveler compare itineraries, dates, prices and available seats.

## Matching

**Hard constraint**: A requirement every exact match must satisfy.

**Soft constraint**: A preference that affects which matches the traveler would favor. A trip can still qualify without it.

**Travel window**: The dates within which the traveler can complete the entire trip, including the first and last day.

**Candidate trip**: A potentially relevant trip whose fit with the traveler’s requirements still needs checking.

**Keyword**: A word or phrase the assistant looks up for one chat search. The page keeps the traveler’s own search text. A keyword hit can suggest a trip for review.

**Activity evidence**: A passage in a trip’s title, description or itinerary that supports a specific activity. Evidence for one activity says nothing about whether a particular departure is available.

**Exact match**: A trip that meets the traveler’s hard constraints and has at least one available departure satisfying all required departure conditions.

**Alternative**: A trip with an available departure that would require the traveler to change a constraint or accept uncertainty about a requirement.
