# Testing log

What testers said and what changed because of it, kept as it happens so the Google Play
production-access questionnaire (after the 14-day closed test) is easy to answer: how testers
were recruited, how they engaged, what feedback came in and what was changed. See
`docs/release-plan.md` (D10) for the closed-test plan.

This repo is public: **no names, emails or other personal details here.** The source is just
the track the feedback came through: Internal Test, Closed Test, Open Test or Production.

## Timeline

| Date | Event |
|---|---|
| 2026-10-09 | Internal testing starts (build 2) with a small email list of testers. |
| 2026-10-09 | Closed test (Alpha) submitted with build 5; approved and published the same day. Testers join through the Google Group; Australia only. |
| 2026-10-12 | Discussed with Street Library sharing the test with its members (newsletter and socials). |
| 2026-10 | Street Library Australia shared the test with a group of librarians in its network. |
|  | 12th tester opted in (14-day clock starts): _to fill in_ |
| – | No survey: feedback was collected individually from testers (email, in-app *Send feedback*, conversations), and the features and fixes added during the test came from their stories of how they use street libraries. |
| 2026-11-10 | 1.3.0 (build 20) approved for closed testing the same evening. |
| 2026-11-10 | Production access applied for (16 testers; Google says reviews usually take up to 7 days). |
| 2026-11-11 | 1.4.0 (build 24): dark mode and shorter wording; released to internal testers; sent to Google for closed-testing review. Email to testers sent through the Google Group (1.3.0 and 1.4.0 changes, production access applied for, feedback still welcome). |
| 2026-11-12 | Production access refused: Google says the app needs more testing. Closed test continues. Follow-up email to testers: stay in the group, use the app when out near libraries, log visits, and send feedback (with example questions to answer). |
| 2026-11-25 | 1.5.0 (build 25): plainer visit wording, "You were the last to see it", usage statistics (Data safety form updated); released to internal testers and sent for review. |
| 2026-12-12 | 1.7.0 (build 28): tap a circle in My visits to show it on the map; first release through the new pipeline (cloud build to internal testing, then promoted to closed testing and sent for review). |
| 2026-12-21 | 1.7.1 (build 29): fixes for two sync errors Sentry caught on tester phones (a database read failing at launch, and the whole-map download being cut off); released to internal testers on 20 Dec, then promoted to closed testing and sent for review. |

## Feedback and changes

Newest last. "Build" is the first build with the change.

| Date | Source | Feedback | Change | Build |
|---|---|---|---|---|
| 2026-10-09 | Internal Test | The start-up screen showed a placeholder ("a Metro/Expo loading screen"), and the home-screen icon was the template grid. | Real launcher icon and start-up screen from the app icon. | 3 |
| 2026-10-09 | Internal Test | The map is empty on first launch until nearby areas load; could the app have every library from the start? | The app downloads the whole map (~6,000 libraries) on first launch and checks for updates daily; areas still refresh as they're viewed. | 4 |
| 2026-10-09 | Internal Test | With the whole map loaded, there was no sign the app was checking a new area. | "Updating libraries…" shows again while an area is checked for the first time. | 5 |
| 2026-10-12 | Closed Test | Google Play said "Item not found" right after joining the group. | Testers page explains the delay and to try again in an hour. | (site) |
| 2026-10-12 | Closed Test | Not obvious how to open a library's full details. | A visible "Details ›" link on the library card; a "Visited today" pill replaces the old Details button. | 8 |
| 2026-10-12 | Internal Test | Keeper descriptions were mostly stock filler and never needed (confirmed by a review of 60 random listings). | Descriptions removed from the app (still on the linked Street Library page); the whole-map download halves to ~210 KB. | 8 |
| 2026-10-12 | Closed Test | "Looks awesome"; asked about iPhone. | None yet: iPhone noted for after the Android release. | – |
| 2026-10-14 | Closed Test | Joining was hard: links opened in Facebook's built-in browser (not signed in to Google), people didn't realise joining the group was essential, and Play's delay before install was confusing. | Testers page rebuilt as a two-step checklist that explains why each step matters, asks people to confirm they joined, remembers progress, and in Facebook/Instagram/Messenger offers to reopen in Chrome. | (site) |
| 2026-11-10 | Closed Test | Switching to another app and back sometimes moved the map to your position instead of where you were looking. | The map remembers where it was looking when the app goes to the background and goes back there if you return within an hour (Android often closes the app while you're in another one). | 20 |
| 2026-11-10 | Closed Test | Asked how long each shade of green lasts. | Answered (wide open under a week, half open under a month, then ajar). The timings were only in the map key and the first-visit hint was out of date: the hint now gives them, and the library drawer counts down ("Doors wide open for 4 more days"), opening the map key when tapped. | 20 |
| 2026-11-10 | Closed Test | "Pick on map" in the planner was found late but is what they wanted; they drive between libraries rather than walk ("travel" rather than "walk"?), and want walks to end at the last library. | "Finish: Where I started / Last library" added to the pick-on-map card (it was only in the list). Driving and wording: waiting to see if other testers ask. | 20 |
| 2026-11-10 | Closed Test | Enjoyed seeing every visited library in their area on the planner's map, where markers aren't grouped as they are on the main map. | Groups on the main map show how many you've visited (the ring is green for that share, amber for the rest), and markers only group where they would overlap, up to street level. | 20 |
| 2026-11-10 | Closed Test | Often visits libraries that no longer exist; would like to see when another user last visited one. | Shared visits: marking a visit anonymously reports that the library was seen that day (on by default, explained first, can be turned off), and "Not there?" reports the opposite. Each library's drawer shows when another reader last saw it, or reported it not there. | 20 |
| 2026-11-23 | Closed Test | Used it on holiday on the NSW South Coast: "the app was so good". Saw "last seen by a reader" on one library one day, then not again; couldn't work out how to update the app; thought there was a profile because they believed another reader's name was shown. Asked for an "Add a new library" button (photo and address, passed on to Street Library), instead of messaging Street Library with them. | The last-seen line no longer disappears after your own visit: it says "You were the last to see it, 3 days ago". "Last seen by a reader" became "Someone else saw it", so it can't be read as a name (the app has no names or profiles). "Add a missing library" is already built on a branch held back from release. | 25 |
| 2026-12-11 | Tester email | Tapping "Fully explored" in My visits should go to that view (the explored circle on the map). | "Fully explored" and "Furthest out" are now tappable: each opens the map framed on that circle (before, only "Show on map" worked, and it framed both). The circles card on the map lets you switch between them. | 28 |

## Other changes during testing

Not from tester feedback, but worth mentioning as work done during the test.

| Date | Change | Why | Build |
|---|---|---|---|
| 2026-11-24 | Usage statistics: which features and screens are used, and daily return counts worked out on the phone; no ID, location or library; explained by a card first and can be turned off in My visits (privacy policy updated). | To see which features testers and readers actually use, instead of guessing. | 25 |
| 2026-10-12 | Code shrinking (R8) for release builds; mapping files uploaded to Sentry. | Play Console warning; smaller app, readable crash reports. | 8 |
| 2026-10-12 | Landscape and large-screen support; compact details header on short screens. | Play Console warning about orientation locks on large screens (Android 16). | 8 |
| 2026-10-12 | Server health check, error reporting and uptime monitoring (`docs/monitoring.md`). | Catch problems before testers report them. | (server) |
