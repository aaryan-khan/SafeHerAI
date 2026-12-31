# 0002 – Place search and Safe Journey

**Status:** Accepted (31 December 2026). Place search is Milestone 13; Safe Journey is Milestone 14.

**Context:** Women travel by cab, auto, car, cycle, bus, metro and train as well as on foot, and finding a
place by dragging the map is slow. The app must stay honest: it never says a place or route is safe, location
is precise personal data, and alerts are still dry runs.

**Decisions (the owner chose 1A, 2A, 3B, 4A):**
1. **Place search through our backend (1A).** The app asks our server, and the server asks HeiGIT's hosted
   **Photon** geocoder with the existing openrouteservice key, so the key never reaches the phone.
   - Photon, not Pelias: HeiGIT announced that Pelias goes offline on 31 March 2027.
   - Checked from the server on 31 December 2026: the key goes in the `Authorization` header,
     `countrycode=IN` works, a request without a key is refused (401), and the free plan allows
     3,000 searches a day for the whole server.
   - Search text is sent with POST (never in a URL), and never stored or logged. Results are India only.
2. **Safe Journey travel modes (2A):** walk, cab/auto/car and cycle get routes with report counts and an
   estimated time. Bus, metro and train get a timer only, because openrouteservice has no public-transport
   routing. Times are labelled as estimates without live traffic. Routes are never ranked as "safest".
3. **Journey-only tracking with a visible notification (3B):** location keeps updating with the screen off
   **only during a journey the user started**, through a foreground service with a notification and a Stop
   button. It uses the "while using the app" permission; "Allow all the time" (ACCESS_BACKGROUND_LOCATION)
   is still never requested. Only the latest position is kept on the server.
4. **Order (4A):** go online first (M12), then place search (M13), then Safe Journey (M14).

**Consequences:**
- The privacy policy and the Play Data safety answers list place search (M13) and journey tracking with the
  screen off (M14) before either is released.
- `mobile/__tests__/releaseConfig.test.ts` will be changed in M14 to allow the foreground-service location
  permission, and must still fail on background location.
- Google Play needs a foreground-service declaration with a short video for M14.
- If HeiGIT's quota or terms change, place search degrades to "search unavailable": moving the map by hand
  always still works.
