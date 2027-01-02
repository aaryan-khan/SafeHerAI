# Google Play "Data safety" answers (DRAFT)

> **Draft for review.** These are suggested answers for the Data safety form in Play Console, based on
> what the code does at Milestone 11. Google's form and definitions change, so check every answer against
> the form's own help text when you fill it in. It must match `docs/privacy-policy.md`.
> Items marked **Check** are judgement calls: decide them yourself.

## Overview questions

| Question | Answer | Why |
|---|---|---|
| Does your app collect or share any of the required user data types? | **Yes** | Account, location, reports, contacts' numbers. |
| Is all of the user data collected by your app encrypted in transit? | **Yes** | Release builds only connect over HTTPS (`mobile/src/config/env.ts`). Map images come from OpenFreeMap over HTTPS. |
| Do you provide a way for users to request that their data is deleted? | **Yes** | In the app: Profile → Delete account. Play also asks for a **web link** for deletion requests: see the release checklist. |

## Data types

"Collected" means it leaves the phone. "Shared" means it goes to another company for its own use. Sending
data to a service that works **for us** (OpenRouteService and its place search, the hosting provider) is not "sharing" in
Google's definition. **Check** that this is still how the form defines it.

| Category → type | Collected | Shared | Required or optional | Purposes | Notes |
|---|---|---|---|---|---|
| Location → **Approximate location** | Yes | No | Optional | App functionality | Map images requested from OpenFreeMap show roughly where you are looking. |
| Location → **Precise location** | Yes | No | Optional | App functionality | While the app is open, and during a Safe Journey also with the screen off, through a foreground service with a visible notification that the user started. No "Allow all the time" permission. Used for reports, routes, SOS and Safe Journey. Only the latest position of a journey is kept. |
| Personal info → **Name** | Yes | No | Required | App functionality, Account management | Display name. |
| Personal info → **Email address** | Yes | No | Required | Account management | Login. |
| Personal info → **Phone number** | Yes | No | Optional | App functionality | **Check:** these are your trusted contacts' numbers, typed in by you. Not your own number. |
| App activity → **Other user-generated content** | Yes | No | Optional | App functionality | Incident reports (category, place, time, text). |
| App activity → **Other actions** | Yes | No | Optional | App functionality | **Check:** SOS and Safe Journey records, including an optional vehicle number kept only while a journey runs (or with an SOS it started). |
| App activity → **In-app search history** | Yes | No | Optional | App functionality | Place searches. Passed to HeiGIT's place search by our server and **not stored**, so "processed ephemerally" is **Yes** for this one. |

**Not collected:** financial info, health, messages, photos and videos, audio, files, calendar, contacts
(the address book is never read), web browsing, app info and performance (no crash reporting or analytics),
device or other IDs (no advertising ID).

**Is data processed ephemerally?** Answer **No** for all of the above except **In-app search history** (Yes): the rest is stored on the server.

## Things that must be true before you submit
- The privacy policy is published at a public link, and the link is entered in Play Console.
- A web page or email address for account deletion requests exists, and is entered in Play Console.
- Nothing above has changed since this draft. In particular, **real SOS text messages are still not sent**.
  If a text-message provider is added, the provider receives phone numbers and locations, and this form and
  the privacy policy must be updated first.
- No analytics, crash-reporting or ads library has been added since (check `mobile/package.json`).
