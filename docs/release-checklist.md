# Release checklist

Status at Milestone 11: **prepared, nothing released.** The backend isn't online yet (see `docs/deploy.md`),
so a release build has nowhere to connect. Work through this list, top to bottom, on the day you decide to
release. Don't skip a step because an earlier milestone "already tested it".

## Build profiles (`mobile/eas.json`)

| Profile | What it makes | Use it for |
|---|---|---|
| `development` | APK with the developer menu, connects to your Mac's Metro server | Daily development (what you use now) |
| `preview` | Normal APK, no developer menu, HTTPS only | Testing a real release build on your own phone |
| `production` | App bundle (`.aab`) for Google Play, version number raised automatically | Uploading to Play Console |

Version numbers are kept by EAS (`appVersionSource: remote`). On the first `preview` or `production` build,
EAS asks whether to start the Android version code at 1: answer **yes**.

## 1. Before building
- [ ] The backend is deployed, following `docs/deploy.md`, and `https://<your-api>/actuator/health` answers
      `{"status":"UP"}` from your phone's browser on **mobile data** (not Wi-Fi).
- [ ] Set the API address for release builds on EAS. It's a public address, not a secret:
      ```bash
      cd mobile
      npx eas-cli@latest env:set --name EXPO_PUBLIC_API_URL --value https://<your-api> --environment preview --environment production --visibility plaintext
      ```
      It must start with `https://`. Release builds refuse `http://` and show "not configured".
- [ ] Nothing else goes on EAS: **never** put `JWT_SECRET`, `ORS_API_KEY`, `AI_SERVICE_TOKEN` or database
      passwords in `eas.json` or EAS environment variables. Only the server needs them.
- [ ] All tests pass: `./mvnw -B verify` in `backend/`, `npm run typecheck` and `npm test` in `mobile/`,
      `pytest` in `ai-service/`.
- [ ] `ALERTS_MODE` on the server is `dry_run`. Real SOS messages need a provider, India's DLT
      registration, a controlled test plan and explicit approval. That is a separate milestone.

## 2. Preview build on your phone
```bash
cd mobile
npx eas-cli@latest build --profile preview --platform android
```
Install the APK from the link, then check:
- [ ] The app opens without Metro running, and without the developer menu.
- [ ] Register, log in, log out, log in again.
- [ ] Map, report, My reports, routes, contacts, SOS (test mode), Safe Journey and delete account all work
      on **mobile data**.
- [ ] Android settings → Apps → SafeHerAI → Permissions shows only **Location** (and Notifications after
      starting a Safe Journey). No storage, contacts, SMS, camera, microphone or "display over other apps".
- [ ] Location permission offers only **"While using the app"** and "Only this time", never "Allow all the time".
- [ ] During a Safe Journey, with the screen off for 5 minutes: the "Safe Journey is on" notification stays,
      and the journey's "Location last shared at" time keeps moving. After "I've arrived", the notification
      disappears within a few seconds.
- [ ] Location set to "Don't allow": the app still works, and asks you to pick places on the map.
- [ ] The largest font size: no titles or buttons are cut off.

## 3. Google Play Console
- [ ] Publish `docs/privacy-policy.md` (after filling in every `[FILL IN]`) at a public link, for example a
      GitHub Pages site. Enter the link in Play Console.
- [ ] Set up a web page or email address for **account deletion requests**. Play requires one for apps with
      accounts, in addition to the in-app button. Enter it in Play Console.
- [ ] Fill in **Data safety** using `docs/play-data-safety.md`. Decide every item marked **Check**.
- [ ] **Foreground service declaration** (App content → Foreground service permissions). SafeHerAI uses
      `FOREGROUND_SERVICE_LOCATION`. Choose the location type and describe it plainly, for example:
      "During a Safe Journey the user starts, the app shares the user's latest position with our server so an
      SOS can include where they were if they don't check in. It runs only during the journey, with a
      visible notification, and stops when they arrive or end it." Google asks for a **short video** showing this:
      record the phone starting a Safe Journey, the notification appearing, the screen turned off and on,
      and the notification going away after "I've arrived". Use demo data, not real places you go.
- [ ] Content rating questionnaire, target audience (**18 and over**), and app category.
- [ ] The store listing says plainly: not an emergency service, call 112 in an emergency, no guarantee
      that a place or route is safe. Production refuses demo data, so the map starts with no reports
      until real ones are sent: say so in the listing.
- [ ] Start with **internal testing** only (`submit.production` uses the internal track by default):
      ```bash
      npx eas-cli@latest build --profile production --platform android
      npx eas-cli@latest submit --profile production --platform android
      ```
      The first upload to a new Play app has to be done by hand in Play Console. Later uploads can use
      `submit` once a Google service account key is set up in EAS (never in the repo).

## 4. After each release
- [ ] Check the server's health and logs for errors on the first day.
- [ ] Check GitHub's Dependabot alerts and update `docs/security-notes.md`.
- [ ] If anything the app collects or sends has changed, update the privacy policy and Data safety form
      **before** releasing that change.
