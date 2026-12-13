# Verify the hiring demo

The [browser check](../scripts/check-demo.mjs) runs the production build in Chromium with fresh sessions at 1440 × 900 and 390 × 664. It starts with an empty gateway key, then uses a local gateway that scripts model replies. The browser still calls the app’s streaming route, which executes the real tools.

## Reproduce the checks

Follow the [setup instructions](../README.md#run-locally) and stop the development server. Leave port 3110 free. From the repository root, run these commands in Bash or Zsh. Playwright installs in a temporary directory, outside the app.

```sh
npm run build
browser_dir=$(mktemp -d)
npm install --prefix "$browser_dir" playwright@1.58.2
"$browser_dir/node_modules/.bin/playwright" install chromium
NODE_PATH="$browser_dir/node_modules" node --import tsx scripts/check-demo.mjs
```

Expect three passes at each width. The missing-key check confirms that the composer stays disabled while Bali still shows €879. The other checks replay the [Bali conversation](../src/evals/scenarios.ts) and test availability in Thailand.

## Results on 13 December 2026

The clean checkout used Node.js 24.22.3 and npm 11.19.1. Both viewport sizes passed each [acceptance check](../.scratch/trip-search/spec.md#acceptance-checks-against-the-hiring-brief).

| Check | Observed outcome at both widths |
| --- | --- |
| Start with the visible search | The first chat request included Bali, 1–31 January 2027, one traveler and €1,000. January details listed only `15-9`, `15-8` and `15-6`. |
| Refine over several turns | February retained the cooking class, destination and cap. The card showed the source quote. Chat and comparison both opened departure `15-10` at €929. |
| Exclude unavailable departures | For four travelers, Thailand showed only `19-3` in search, chat and comparison details. The tool excluded sold-out `19-5`, closed `19-2` and three-seat `19-8`. A €1,400 cap yielded a €119 increase for the same eligible departure. |
| Recover from zero matches | At €800, Bali had no exact cards. Chat and comparison separated the €929 option and €129 gap. The next request still carried €800. Acceptance restored `15-10`. |

A separate live run of `npm run test:live` asked “Are flights included?” Qwen called the FAQ tool and streamed 33 text chunks with the matching [flight policy](https://weroadsupport-travel.zendesk.com/hc/en-gb/articles/9841189586194-Are-flights-included). Chunk counts can vary.

No release blocker surfaced in these checks. The browser used mobile emulation. Physical phones, the 11 live evaluation conversations, actual tracing and a hosted deployment remain unverified. The [deployment ticket](../.scratch/trip-search/issues/11-deploy-demo.md) covers public access and usage limits.

## Rehearse a small ranking change

The following exercise ran in an isolated copy. The app still breaks equal prices by earliest start date. To repeat the exercise, work on a disposable branch.

1. Append this test to [browse.test.ts](../src/app/catalog/browse.test.ts) using its existing helpers.

```ts
test("equal prices favor more seats in cheapest mode", () => {
  const options = [trip(1, [
    departure("early", { seatsLeft: 2 }),
    departure("roomy", { startingDate: "2026-10-18", seatsLeft: 5 }),
  ])];
  const filters = { partySize: 1, referenceDate: "2026-10-16" };
  const cheapest = browseTrips(options, filters)[0];
  const earliest = browseTrips(options, { ...filters, feature: "earliest" })[0];
  assert.equal(cheapest.featuredDeparture.id, "roomy");
  assert.equal(earliest.featuredDeparture.id, "early");
});
```

2. Run `node --import tsx --test src/app/catalog/browse.test.ts`. The first assertion reports `early` instead of `roomy`.
3. In the [departure comparator](../src/app/catalog/browse.ts), replace `price || date` with `price || b.seatsLeft - a.seatsLeft || date`. Leave the earliest option unchanged.
4. Run the same command again. All ten tests passed in rehearsal, including the independent earliest ordering check.
