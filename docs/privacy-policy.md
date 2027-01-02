# SafeHerAI privacy policy (DRAFT)

> **Draft for review, not legal advice.** Written to match what the code does at Milestone 11.
> Before publishing:
> - Fill in every `[FILL IN]`.
> - Have it checked against India's Digital Personal Data Protection Act, 2023, and the rules under it.
> - Publish it at a public web address. Google Play needs that link.
> - Check it again whenever the app changes what it collects.

Last updated: [FILL IN: date]

SafeHerAI ("we", "the app") is run by [FILL IN: your name or organisation], [FILL IN: city, India].
Contact: [FILL IN: a contact email for privacy questions].

**SafeHerAI is not an emergency service.** In an emergency in India, call **112**. SafeHerAI never
guarantees that a place or route is safe.

## What we collect, and why

| What | When | Why |
|---|---|---|
| **Email address** | When you create an account | To log you in and recognise your account. |
| **Password** | When you create an account | To log you in. We store only a one-way hash (BCrypt), never the password itself. |
| **Display name** | When you create an account; you can change it | Shown in the app to you. It is **never** shown next to your reports. |
| **Trusted contacts** (name and Indian mobile number) | When you add them | So the app can help you reach them during an SOS. You type them in; we never read your phone's address book. |
| **Incident reports**: category, place, time, optional text | When you send a report | To show reports on the safety map and in area summaries, and for moderation. |
| **Precise location** | While the app is open, if you allow it. **During a Safe Journey also with the screen off**, only while Android shows a "Safe Journey is on" notification; it stops when the journey ends | To show the map around you, to place a report, to compare routes, during an SOS, and during a Safe Journey so we know roughly where you were if you don't check in. We keep only the **latest** position of a journey, never a trail. |
| **SOS records**: start and end time, location (if available), which contacts it was for (name and last 4 digits of the number) and whether an alert was sent | When you start an SOS | So you can see your SOS history, and so a Safe Journey can start an SOS if you don't arrive. |
| **Safe Journey records**: how you travel (walk, cab/auto/car, cycle, bus/metro/train), start time, expected arrival, destination (if you chose one), last location shared, outcome. Also, only while the journey is running: the route you chose and the vehicle number (if you typed one) | When you start a Safe Journey | To check whether you arrived, and to start an SOS if you don't. The route and vehicle number are **deleted when you arrive or end the journey**. If an SOS starts, they are kept with it so the SOS details can include them. |
| **Place searches**: what you type in a search box, and the middle of your map | When you search for a place | To find the place and move the map there. **Not stored**: used for that one search only. |
| **Login sessions** | When you log in | Kept so you stay logged in. A session ends after 14 days without use, or when you log out. |

We **don't** collect: your location in the background outside a Safe Journey (the app never asks for "Allow all the time"), your contacts list, photos, microphone, advertising
ID, or analytics about how you use the app. The app has no ads and no tracking tools.

## What other people can see

- **Reports on the map** show the category, the time, a place **rounded to about 100 metres**, and the
  optional text **only after a moderator approves it**. Reports never show who sent them.
- **Moderators** (people we choose to review reports) see a report's exact place and text, so they can check
  it. They don't see who sent it.
- **Your trusted contacts** see nothing unless you send them a message. During an SOS, "Text my contacts"
  opens your phone's own SMS app with a message ready; you choose whether to send it.

## Automatic checks on report text

When a report has text, our own server checks it for personal details (such as phone numbers or vehicle
numbers) and suggests a category, to help moderators. This check:
- runs on our own servers and is **not** sent to any outside AI company;
- gives **hints only**: a moderator makes every decision;
- uses a model trained on made-up examples, so it can be wrong.

The check keeps only its result (what kinds of personal details it found, the suggested category and its
confidence). It doesn't keep a copy of the text.

## Services we use

| Service | What it receives | Why |
|---|---|---|
| **OpenRouteService** (HeiGIT, Germany) | The start and end points of a route you compare, and how you travel, sent by **our server** (not your phone) | To work out walking, cycling and driving routes. |
| **Photon place search** (HeiGIT, Germany) | What you type in a search box and the middle of your map, sent by **our server** (not your phone) | To find places by name. |
| **OpenFreeMap** | Requests for map images of the area you look at, sent **from your phone**, which shows your internet (IP) address | To draw the map. |
| **DigitalOcean** (hosting; our server is in Bangalore, India) | Everything above, stored on its servers | To run our server and database. |

We don't sell your data, and we don't share it with advertisers.

**Real SOS text messages are not sent yet.** In this version, SOS alerts are recorded as "not sent". If we
add a text-message provider later, we will update this policy first and name the provider here.

## How long we keep it

- **Your account, trusted contacts, SOS and Safe Journey records:** until you delete your account (a journey's route and vehicle number: only until it ends, as above).
- **Login sessions:** until they expire (14 days without use) or you log out.
- **Reports:** kept to help keep the map useful. When you delete your account, your reports **stay** on
  the map, but the link to your account is removed. A moderator can hide reports or remove their text.
- **Server logs:** don't include your email, location, contacts or report text. [FILL IN: how long your
  hosting provider keeps logs.]

## Your choices and rights

- **Location:** you can refuse or withdraw location access in your phone's settings at any time. The map
  and reports still work: you pick places by hand. A Safe Journey then works as a timer only, without
  sharing where you are.
- **See and correct:** you can see and edit your profile, trusted contacts and your own reports in the app.
- **Delete your account:** in the app, go to **Profile → Delete account**. This deletes your account,
  trusted contacts, SOS and Safe Journey history and login sessions at once. You can also ask by email at
  [FILL IN: contact email], or on [FILL IN: web page for deletion requests].
- **Questions or complaints:** write to [FILL IN: contact email]. We aim to reply within [FILL IN] days.
  [FILL IN: name of grievance officer, if required.]

## Security

- All connections between the app and our server use HTTPS. The release app refuses to connect over plain
  HTTP.
- Login tokens are kept in your phone's encrypted storage.
- Passwords are stored only as hashes. Our server limits repeated login attempts.

No system is perfectly secure. If we learn of a breach that affects you, we will tell you and the
authorities as the law requires.

## Children

SafeHerAI is not meant for children under 18. [FILL IN: check age requirements under the DPDP Act before
release.]

## Changes

If we change this policy, we will update the date at the top and show a notice in the app before the
change takes effect.
