# UX design

Status: **accepted and implemented** (2026-10-07). Mockups: [`docs/ux/mockup.html`](ux/mockup.html) (preview with `python -m http.server 8766` from the repo root, then open `/docs/ux/mockup.html`).

## Who uses Novel Route

| Who | What they want | How often / where |
|---|---|---|
| **Regulars** (primary) | Swap books often. Do a "round" of the boxes near home or work and want to know which ones are worth checking — the ones they haven't seen in a while. | Weekly. On foot or bike, phone in one hand, often in sunlight. Sometimes planning from the couch. |
| **Explorers** | Find the nearest box right now, or see what's in a suburb they're visiting. | Occasional. Unfamiliar streets, need "which way, how far". |
| **Stewards** | People who look after a library: check it's listed and looks right. | Rare. Point them to Street Library Australia to register or edit. |

What this means for the design:
- **Map-first, one-thumb.** Everything important is reachable at the bottom of the screen.
- **Calm.** The app is a walking companion. It should never block the screen to get attention.
- **Glanceable.** From the map alone you should see which boxes are worth a visit.
- **A little delight.** Logging a visit is the core moment; it should feel good.

## Key flows

| Flow | Steps today | Target |
|---|---|---|
| **A. "Is there one near me?"** | Open app → scan the map → tap markers to compare | Open app → a card at the bottom already says *"Flinders St Library · 260 m ↗"* → tap for directions |
| **B. Doing my round** | Remember which ones you visited; tap each marker to check | Faded/closed boxes on the map are "due". Tap one → compact card → Directions. Repeat. |
| **C. Standing at a library** | Wait for a modal alert, or find the marker and open the sheet | The bottom card turns into *"You're at Flinders St Library — Log visit"*. One tap. |
| **D. Exploring another suburb** | Pan; libraries load for that area | Same, plus a compact preview card so you can tap through markers without losing the map |
| **E. Fixing a mistake** | Open sheet → find visit → delete | Undo straight after logging; edit history from the detail view |

## Layout

One screen. A full-bleed map with three layers of UI on top:

```
┌─────────────────────────────┐
│ (sync pill)          [◎][?] │  top: tiny status pill; map buttons (my location, map key)
│                             │
│          map                │
│                             │
│ ┌─────────────────────────┐ │
│ │ bottom card slot        │ │  one card at a time (priority order):
│ └─────────────────────────┘ │   1. selected library preview
└─────────────────────────────┘   2. "you're here" arrival card
                                   3. nearest-due library card
                                   4. one-off hint card
```

Tapping the preview card (or "Details") opens the **library detail** as a floating panel over the map.

### 1. Nearby: replace the alert with a bottom card

The modal alert goes. Instead, a small card at the bottom of the map does two jobs:

- **Approaching** — shows the nearest library that's *due* (never visited, or last visited more than 7 days ago; 30 days until 2026-10-26) within 2 km:
  `[doors icon]  Flinders St Library   260 m  ↗`
  - The arrow points to the library **relative to where you're facing**, using the compass heading (`Location.watchHeadingAsync`), like Google Maps' heading beam. The location puck also shows the heading beam (`LocationPuck` `puckBearing="heading"`).
    - Battery cost is small next to the screen and GPS that are already on. Subscribe only while the app is in the foreground and the card is visible.
    - Compass accuracy is the real risk: uncalibrated phones and nearby metal (cars, fences, the library's own post) can throw it off by 30°+. When the reported heading accuracy is low or missing, fall back to a **map-relative** arrow (north-up) and widen the puck's beam; when walking steadily, prefer GPS course over the compass. Smooth readings to avoid jitter.
    - Within the last ~30 m the arrow is least reliable, which is where the card switches to the arrival state anyway.
  - Tap the card → camera frames you and the library together; tap again → detail.
  - If nothing is due nearby, show the nearest library instead, with its status ("Visited 3 days ago").
- **Arrived** — within **30 m**, plus up to 20 m allowance for reported GPS accuracy (`ARRIVAL_RADIUS_M`, `MAX_ACCURACY_ALLOWANCE_M` in `src/store/nearby.ts`), for any library not logged today (due or not), the card changes to:
  `You're at Flinders St Library   [Log visit]`
  with a light haptic tick. Tapping **Log visit** logs it, plays the doors-opening animation on the marker, and shows *"Visit logged · Undo"* for a few seconds.
  - Ignoring it costs nothing; walk away and the card goes back to "approaching".
  - The card just reflects where you are. The haptic tick fires once per library per day (`nearby_prompts` table).
- **Nothing due nearby** — a dismissible suggestion card: the nearest due library further away ("Nothing due nearby · X · 4.3 km"), or "All caught up" if every cached library is fresh. Dismissing hides it for the rest of the session.

Why not exactly the "direction bubble + I found it" idea: the direction bubble is right for *approaching*, but asking people to confirm "I found it" is an extra concept. Arrival is detected automatically, and the action people actually want at that moment is "log a visit", so the card offers exactly that.

### 2. Library details: preview card + floating detail panel

*Replaced on 2026-10-23 by the library drawer (§8): no preview card, the details open straight from the marker. The content below still applies.*

Two levels, so quick decisions stay on the map and details get a proper page:

- **Preview card** (tap a marker): sits in the bottom card slot, about 140 pt tall. Marker icon, title, distance, status ("Last visited 3 months ago"), a green **Details ›** link, and two buttons: **Log visit** (or a "Visited today ✓" pill once logged today), **Directions**. Tapping the link or anywhere else on the card → detail. (The link was added on 2026-10-12: testers didn't realise the card opened anything. Mockup: [`ux/details-mockup.html`](ux/details-mockup.html).) Tapping another marker swaps the card, so you can compare libraries on your round without opening and closing anything.
- **Detail panel**: opens as a floating card covering the screen with a **16 pt margin** showing the map around it (max width 560 pt, so tablets get a centred panel). Rounded corners and a shadow make it clearly "on top of" the map. Close with ✕, back gesture, swipe down, or tapping the map margin.

Detail panel content, top to bottom:
1. **Header**: large marker illustration in its current state, title, "260 m away".
2. **Status line**: "Last visited 3 days ago · 5 visits" / "Not visited yet".
3. **Primary action**: **Log visit** (full width). After logging today it becomes "Visited today ✓" with a small "Log another" link.
4. **Secondary actions** in a row: **Directions**, **Street Library page** (the listing on streetlibrary.org.au, which has the keeper's description and the address), **Share**.
5. **Your visits**: a simple timeline (relative dates, "logged when nearby" tag). Each row has a ⋯ menu → Delete. **Clear history** moves into the header's ⋯ menu instead of being red text in the body.

The keeper's description was dropped on 2026-10-12. In a random sample of 60, about a third were filler (344 libraries share the stock "Take a book. Give a book. Share a book.") and another fifth said nothing specific; the useful ones are on the Street Library page anyway. Snapshots no longer carry descriptions, which halves their size.

### 3. Map and markers

**Base map: minimal.** Switch from Mapbox Outdoors to **Mapbox Standard** with a faded theme, point-of-interest and transit labels off, and flat (no 3D buildings). Streets, parks and suburb names stay; restaurants, hotels and hospitals go. Fallback if Standard doesn't suit: Mapbox Light.

**Markers: a little library on a post**, echoing the app icon. State is shown by **both colour and door position**, so it still reads for colour-blind users:

| State | Doors | Colour |
|---|---|---|
| Not visited yet | Closed | Warm amber — an invitation, not an error |
| Visited < 7 days | Wide open, books visible | Rich green |
| Visited 7–30 days | Half open | Mid green |
| Visited > 30 days | Just ajar | Faded sage |

(Until 2026-10-26: < 30 days, 30 days – 6 months, older.)

The metaphor: **a visit opens the doors, and they slowly swing shut over the months** — a gentle "time to go back". The post's foot is the exact location (icon anchored at the bottom).

- Selected marker: scaled up ~1.3× with a soft shadow.
- Size grows slightly with zoom so street-level views aren't cluttered by tiny icons or swamped by huge ones.
- **Clusters**: white badge with a coloured ring and the count — amber ring if any library inside is unvisited, green if all visited. Calmer than solid red circles.
- Implementation: PNG icons (@2x/@3x, generated from SVG source in `assets/markers/`) registered with Mapbox `Images`, drawn by a `SymbolLayer` that picks the icon with a `match` on `freshness`.

### 4. Hints without a tutorial

No wizard. Instead, small, one-off nudges that appear at the moment they're useful and never again once acted on (state stored in the `kv` table):

| When | Hint |
|---|---|
| First launch, before the OS location prompt | A short card: *"Novel Route uses your location to show nearby libraries and to let you log a visit when you arrive."* **Allow** / **Not now**. (Explains the permission instead of a bare system dialog; without location the app still works for browsing.) |
| Libraries first appear on the map | Bottom hint card: *"Tap a library to see details and log a visit."* Dismissed by tapping any marker. |
| After the first visit is logged | *"Doors open when you visit, and slowly close over the months — a reminder to go back."* (with the four door states inline) |
| Any time | **Map key** button (?) top-right: the marker legend plus one line on what the app does. |
| Empty area (zoomed into a place with no libraries) | Nothing: an empty map with no "Updating" pill already reads as "no libraries here". (A *No street libraries here yet* pill was removed on 2026-10-09: at street level it showed whenever the nearest library was just off-screen, contradicting the nearby card.) Registering a missing library is in the map key. |
| Location denied | Pill: *"Location is off — you can still browse. Turn it on to see what's near you."* with a settings link. |

### 5. Smaller fixes

- Sync status: replace the black "Updating libraries…" badge with a small pill under the status bar; errors become a pill with "Retry".
- "Re-center" text button → a round **my-location** button, always visible, filled when following.
- Touch targets ≥ 48 dp; all buttons labelled for TalkBack.
- Logging a visit: haptic feedback + the doors animation in the detail panel header.
- Visual language matches the website: warm paper background for cards, brand green, rounded 20 pt corners, soft shadows. Icons from `@expo/vector-icons` (already bundled with Expo).

### 6. List, due filter, walk planner and your visits (2026-10-18)

Mockups: `docs/ux/features-mockup.html`. Three more round buttons under "show my location": **List**, **Due only** and **Your visits**.

- **Due only** hides libraries visited in the last 30 days (only "never" and "over 30 days" remain). The button turns amber and a pill says "Due for a visit only · Show all". Remembered between launches (`kv` `map_due_only`).
- **Libraries near you** (`overlays/LibraryList.tsx`): the 50 nearest, from you or, without location, the middle of the map; status line, distance and a north-up arrow. **All / Due** is the same setting as the map filter. Tapping a row closes the list and selects the library on the map. The accessible alternative to the markers.
- **Plan a walk**: the list turns into checkboxes with the 5 nearest due libraries ticked, up to 9 (Google Maps' limit: 9 stops plus a destination). The footer gives a straight-line estimate. **Show route** draws the walk with numbered stops and a bottom card: "Start in Google Maps" opens walking directions through the stops in order (from wherever Maps puts you; our link never contains your position), and the list button reopens the planner.
  - Route (`map/routing.ts`): online, one Mapbox Optimization API request (walking, round trip) with **only the libraries' positions**, starting from the stop nearest you (picked on the phone); the legs between you and that stop are straight-line estimates. *Since 2026-10-26 the walk's start is sent too (your position, once per plan, for a walk from you; covered by the privacy policy), so every leg follows footpaths.* The line follows footpaths. Offline or on any error, the order is the exact shortest straight-line round trip, worked out on the phone (`geo/walk.ts`, Held-Karp), with distance × 1.3 for streets at 4.8 km/h, drawn as dashed straight lines. The card says which ("along footpaths" / "straight-line estimate").
- **Your visits** (`overlays/YourVisits.tsx`): weekly streak (calendar weeks, Monday to Sunday, with at least one visit; the streak only breaks after a whole week without one), best streak and the last 12 weeks; libraries visited, visits, visits this month; your circles; the 5 latest visits (tap opens the library).
- **Your circles** (`geo/circles.ts`), with "Show on map" (filled and dashed circles plus a bottom card). Tapping a circle's row (in Your visits or the bottom card) shows the circles with the map framed on that one; "Show on map" frames both:
  - **Cleared**: the largest circle centred on a visited library with no unvisited library inside (its edge reaches the nearest one); of those, the one holding the most visited libraries, then the larger. Counting libraries first stops one remote visit winning with a huge empty circle.
  - **Reach**: the smallest circle around every visited library (all visits, so a trip interstate makes it large).

### 7. Menu, walk mode and plain wording (2026-10-19)

Mockup: `docs/ux/walk-mode-mockup.html` (v3). Replaces parts of §6: the round buttons, "Due", and handing walks to Google Maps.

- **Menu** (`overlays/chrome.tsx` `MapMenu`): one round ••• button (hidden while picking a walk on the map) opens a column of pills, short words with the icons on the right, lined up under the button: **Nearby**, **Plan a walk**, **To visit** (a switch), **My visits** (journal icon), and **?** with no words. A one-off hint points it out. **Centre on me** appears above the bottom card only when the map isn't following you.
- **Where a walk starts**: you, the middle of the map, or a library. The planner shows "Start and finish: …" with **Change**. **Walk from here** in a library's details starts (and finishes) there with that library as stop 1. **Nearby** measures from the middle of the map when it's more than 300 m from you ("Around the map centre", with **Near me**).
- **Order** is your choice: **Set order** (the shortest loop, numbered) or **As I go** (after each stop, the rest is re-planned from that stop on footpaths, still ending where you chose, so you aren't left at the far end). **Finish**: where I started, or the last library.
- **Honest numbers**: straight-line distances are labelled "in a straight line" (not "as the crow flies": an idiom). Before footpaths arrive, or offline, the walk is a range (straight line × 1.2–1.8) marked as an estimate. Times are walking + 5 minutes per library. Over 5 km or 90 minutes: "A long walk: take water and sun protection, and check the weather."
- **Walking in Novel Route**: "Start walking" follows you on the map. The card shows progress, the next stop, the walking distance left along the footpath, the straight-line distance, and an arrow (compass, then walking direction, then north-up). **Google Maps** is a smaller button, through the stops still to go.
- **Path-following arrow** (`geo/pursuit.ts`): the arrow points at a target 25 m (or 1.5 × GPS accuracy) further along the leg than the point nearest you, so on the path it leads along it and round corners, and off it it turns you back gradually. Within 40 m of the library it points at the library. The Mapbox route is split into one leg per stop at the stops' footpath positions. Straight-line legs point straight at the stop.
- **At a stop** (within 30 m plus GPS allowance, any stop still to go): "Stop 2 of 5 · You're here" with **I visited** and **Skip**. Visiting a stop any other way ticks it too. **Walk done** shows the streak; **Done** clears it. Ending a walk early asks first.
- **On the map**: stops are numbered circles instead of markers (a tick once visited, grey if skipped, the next one larger); other libraries fade to 45%; walked legs fade, the next leg is strongest, straight legs are dashed. No clustering during a walk.
- **Saved** (`store/walkSession.ts`, `kv` `walk_session`) after every change, so a walk survives the app being closed.
- **Wording** (`ui/strings.ts`, all new text lives there for consistency and later translation): **I visited** (was Log visit), **To visit** (was Due), **Fully explored** / **Furthest out** (were Cleared / Reach), **Add a past visit**, **Directions** with "Google Maps" under it.
- **Accessibility**: library names wrap to two lines instead of being cut off; marker tap area 44 × 52 dp (the art stays the same); the "To visit" switch uses a dark amber with a white knob (no white-on-amber icon); switches, radios and checkboxes have their roles for TalkBack.

### 8. Library drawer and planner v3 (2026-10-23)

Mockup: `docs/ux/planner-v2-mockup.html`. Replaces the preview card (§2), the map's "To visit" filter and the planner's pre-ticked libraries.

- **Library drawer** (`overlays/BottomDrawer.tsx`, `LibraryDetail.tsx`): tapping a marker opens the details straight away in a drawer over the bottom of the map, not a panel covering it. It opens far enough to show the visit button, "Add a past visit" and the four actions; your visits are further down (drag the header up, or scroll). Drag down, ✕, the back gesture or a tap on the map closes it; tapping another marker switches to that library. At most 560 dp wide, centred on tablets and sideways phones, and never higher than just below the top of the screen. If the drawer would cover its library, the map moves it up.
- **Planner starts empty** (except **Walk from here**, which ticks its library) and is forgotten when closed with ✕. **Change stops** on a walk opens with that walk's libraries, order and finish.
- **In this walk**: ticked libraries move to the top, with ✕ to take one out and **Clear**.
- **Extra walking**: once something is ticked, the other libraries are sorted by how much longer each makes the walk ("+250 m"): the cheapest place to slot it in (between two stops, or at the start or end), by straight lines × 1.3 (`geo/walk.ts` `extraMeters`). Worked out on the phone with no routing calls. Over 1 km is amber. Before anything is ticked, the list is by distance from the start.
- **Pick on map**: the planner shrinks to a bottom card (libraries, estimate, ✕, **List**, **Show route**) and a pill says "Tap libraries to add them to the walk". Tapping a library adds it (a green tick in place of its marker) or takes it out; a dashed line shows the straight-line walk so far. Same selection as the list. No clustering while picking. "The middle of the map" as a start is fixed when chosen, so panning while picking doesn't move it.
- **Menu**: **Nearby libraries** (was Nearby); **To visit** is gone from the map (the amber closed-door markers already stand out). The list and planner keep **All / To visit** (`kv` `map_due_only`).
- **Clustering**: markers group within 30 px (was 44) and only up to zoom 11 (was 13).

### 9. Walks from your position, and "To visit" after a week (2026-10-26)

- **Routes from you**: the Mapbox request now starts at the walk's start point (your position, or the fixed middle of the map), so the way to the first library and the way home follow footpaths instead of dashed straight guesses. Your position is sent once per plan; "As I go" re-plans start from the library you're at. The privacy policy (effective 26 October 2026) and the Data safety answers in `docs/release-plan.md` say so.
- **To visit** (due) is now any library not visited in the last **7 days** (`DUE_AFTER_DAYS`, was 30). The doors now follow the same week: wide open under 7 days (not yet due), half open to 30 days, then just ajar (`FRESHNESS_THRESHOLDS`, was 30 days and 6 months).

### 10. Door timings, finish on the pick card, cluster rings (2026-11-10)

Mockup: `docs/ux/feedback-nov-mockup.html`, from closed-test feedback (`docs/testing-log.md`).

- **Door timings**: the hint after your first visit gives the real timings (wide open for a week, half open for a month, then ajar; it said "over the months"). The library drawer has a line under "Last visited" counting down while it's not yet due, "Doors wide open for 4 more days" / "until tomorrow" / "until later today", then "Doors half open: ready for another visit" (it's "To visit" by then), "Doors just ajar: time for another visit" (`freshness.ts` `describeDoors`, calendar days). Tapping it opens the map key.
- **Finish on the pick card**: once a library is picked on the map, the card has the same **Finish: Where I started / Last library** choice as the list (shared draft).
- **Clusters**: a white badge whose ring is green for the share of libraries visited, in eighths rounded down, and amber for the rest (images `cluster-0…8` from `npm run build:markers`). Grouping only where markers would overlap: radius 24 dp (was 30), up to zoom 15 (was 11); badges are 32 to 40 dp so they don't pile up at that distance (review, 2026-11-10).
- **Map view kept**: when the app goes to the background it saves where the map was looking (`kv` `map_camera`); if Android closed it and you come back within an hour, the map opens there instead of jumping to you.

### 11. Shared visits and "Not there?" (2026-11-10)

Mockup: `docs/ux/shared-visits-mockup.html`. On by default.

- Marking a visit at the library (within 200 m of it when marked; `REPORT_NEAR_M`) queues an anonymous report; past visits and visits marked from afar stay on the phone (fewer mistaken or made-up reports). The report is the library and date, no time or ID (`store/reports.ts`, `outbox` table). It's sent at least an hour later (plus up to an hour at random) while the app is open, one at a time, 2 to 5 minutes apart (`data/reports.ts`), and never before the sharing card has been seen. One report per library, kind and day (a unique index): a second visit that day adds nothing. Deleting or undoing the visit before then cancels it; sent reports can't be taken back.
- **Not there?** on the same row as "Add a past visit", only within 200 m of the library (not when you visited today, already reported it today, or have sharing off). It always asks first ("Library not there?", saying a later sighting replaces it), then queues a `missing` report; "Thanks: we'll let other readers know" with Undo shows for a few seconds. Wording (2026-11-10): "readers", and nothing implying the person just couldn't find it. Marking a visit there withdraws an unsent one.
- **Sharing card** (hint `sharing`) on the next app open after the first visit or report, so it doesn't follow the doors card straight away: what's sent ("to help other readers", no name, account or ID) and how to turn it off, with **Don't share** / **OK**. Existing users see it on their next open.
- **Drawer line**: "Last seen by a reader 21 days ago" or, in amber, "Reported not there yesterday", whichever is newer; only if it's after your own last visit, never your own report, and within a year (60 days for "not there", which is also ignored within 30 days after someone saw the library). Last-seen dates come from `GET /v1/sightings` at most daily (`sightings` table).
- **Share what I find** switch at the bottom of My visits; turning it off drops anything unsent.

### 12. Dark mode (2026-11-11)

Mockup: `docs/ux/dark-mode-mockup.html`. The app follows the phone's light or dark setting; there's no switch in the app.

- Colours are the website's dark tokens (`ui/theme.ts`: `usePalette()` for the palette, `makeStyles()` for styles built once per theme). Green buttons get dark text (`onGreen`: white on the brighter green is too faint); green text and icons on cards use `link` (light green).
- The map uses Mapbox Standard's `night` light preset (still `faded`). Library markers keep their colours; group badges use `cluster-dark-N` images with a dark centre (`npm run build:markers`).
- Hints, the streak card, toasts and status pills keep their dark backgrounds and white text in both.
- `userInterfaceStyle: automatic` in app.json, so Android's dialogs and date picker follow the phone too; the splash screen has a dark background (both need a new build).

### 13. Usage statistics card (2026-11-24)

- **Usage statistics** (docs/analytics.md, mockup `docs/ux/analytics-mockup.html`): a hint card
  (`analytics`), *Help us improve Novel Route*, with **Turn off** / **OK**, on the next open for
  existing users and the second run for new installs, never in the same run as the sharing card.
  Nothing is sent before it's been seen. Switch *Help improve Novel Route* under the sharing one in
  My visits (section *Sharing and privacy*), with a link to the privacy policy.

### 14. Plainer visit wording, "you were the last to see it" (2026-11-24)

Mockup `docs/ux/visit-wording-mockup.html`. The markers still open and close their doors (for
colour-blind users), but the words stop talking about doors:
- **Map key**: no doors sentence; labels "Not visited yet", "Visited less than 7 days ago",
  "Visited less than a month ago", "Visited more than a month ago" (`FRESHNESS_LABELS`).
- **Drawer**: the doors countdown line (`describeDoors`) is gone; "Last visited 3 days ago · 2
  visits" says enough.
- **Hints**: after the first visit, "Visit marked: libraries you've visited turn green, then
  fade…"; the tap hint ends "Amber ones are libraries you haven't visited yet."
- **Last seen** (`describeSighting`): "Someone else saw it 3 days ago" (was "Last seen by a reader",
  which a tester read as a named person). When your own visit is the newest sighting and the
  library has been reported seen in the last year, "You were the last to see it, 3 days ago"
  instead of no line (a tester thought the feature had gone).

### 15. Search for a place (2026-11-25)

A tester couldn't find a street on the map to check a library there. Mockup `docs/ux/search-mockup.html`.
- **Where**: a field at the top of **Nearby libraries** ("Suburb, street or library"), not in the
  planner. No new button on the map. The keyboard opens only when the field is tapped.
- **Results** (from the 3rd letter, in place of the list): **Places** from Mapbox's Geocoding API
  (v6, Australia only, suburbs/streets/addresses, up to 3, asked 300 ms after typing stops) and
  **Libraries** matched by name on the phone (every typed word starts a word of the name; up to 5,
  nearest to the list's start point first), so library search works offline. Offline or on a
  Mapbox error, a line says suburbs and streets can't be searched; libraries still can.
- **Picking a place** closes the list and flies the map there (suburb 14; street and address 15, so the whole ring fits)
  with a blue pin and a faint 500 m ring. A chip at the top ("Neutral Street, North Sydney", ✕
  removes the pin) and a bottom card ("4 libraries within 500 m · Nearest: …, 120 m"; tap opens
  the nearest library). The pin isn't saved when the app closes. Picking a library opens its
  drawer, as tapping a list row does.
- **Privacy**: only the typed text goes to Mapbox, never your position (no `proximity`); the
  privacy policy's Mapbox row says so. Code: `src/map/search.ts`, `overlays/Search.tsx`.

### 16. Add a missing library (built 2026-10-30, released 2026-11-26)

Mockup: `docs/ux/report-library-mockup.html`. Street Library Australia's find page asks for unregistered libraries to be emailed to mel@streetlibrary.org.au with a photo and the location.

- **Add a missing library** in the menu (camera icon, below My visits) and in the map key under Send feedback.
- A bottom card (`cards.tsx` `AddMissingCard`) explains it: take a photo, and an email to Street Library Australia is started with the photo and where you are; you check it before sending. If a mapped library is within the arrival radius (30 m plus GPS allowance), the card first asks "Is it …?": **That's it** opens its drawer, **No, a different one** carries on.
- **Take photo** opens the phone's own camera (`expo-image-picker`, camera permission only; no photo library or microphone). After the photo the app takes a fresh GPS fix (up to 15 s, then the map's last position) and opens the email app (`expo-mail-composer`, since a mailto: link can't attach files): subject "New street library to add to the map", the coordinates with their accuracy, a Google Maps link and when the photo was taken (`src/missingLibrary.ts`). Without a fix, the email asks for the address. Cancelling the camera keeps the card.

## Later (not in this pass)

- Route planning on the device along streets (offline OpenStreetMap routing): weeks of work and large downloads for a nicer line; the Mapbox route covers it online.

### 16. Rating, sharing and more hints (2026-12-23)

Mockup `docs/ux/rate-share-hints-mockup.html`. From the Testers Community report (23 Dec): testers had to be told where Nearby libraries (and its search) was, and it suggested a rate prompt and a way to share the app.

- **Review**: Google Play's in-app review sheet (`expo-store-review`), asked for **once ever**, on the **next app open** (cold or back from the background) once the visit log has reached 3 (`REVIEW_AFTER_VISITS`, `store/review.ts`, `kv` `review_requested`), visits marked now or past visits alike. It waits 4 s after the open, and until nothing else is going on (no undo toast, drawer or menu open, no walk under way). *2027-01-02: was straight after the third visit; Nic found it too sudden.* No "Do you like the app?" question first: Google's in-app review guidelines don't allow questions before the sheet. Unhappy readers have **Send feedback** in the menu instead. Google decides whether the sheet shows and never says what was rated. Not in development builds or on Play's pre-launch devices.
- **Menu** (2027-01-02): **Send feedback** (opens an email, as in the map key) and **Help and map key** (was a round **?** with no words) are pills like the others, after Share Novel Route.
- **Share Novel Route**: a menu pill under Add a missing library; opens the share sheet with a line and https://novelroute.app (the website for now). The drawer's share button still shares a library.
- **Menu hint** (`menu`): now titled "More in the ••• menu", names Nearby libraries and its search, and the ••• button has a green ring while it shows. Same timing as before (after the tap hint).
- **Walk hint** (`walk`): "Plan a walk" with **Not now** / **Plan a walk**, once two different libraries have been visited and the menu hint has gone, never in the same run as the sharing card. Opening the planner any other way marks it seen.

## Decisions (2026-10-07)

1. Amber for "not visited": yes.
2. Doors closing over time: yes.
3. Arrival radius: 30 m (plus GPS accuracy allowance, capped at 20 m).
4. Nothing due nearby: dismissible suggestion card.

## Implementation notes

- Marker artwork: `scripts/build-markers.mjs` (`npm run build:markers`) writes SVG sources and @1x/@2x/@3x PNGs to `assets/markers/`.
- Map: Mapbox Standard style, `theme: faded`, POI/transit labels and 3D off; rotation and pitch disabled (north-up), which also makes the fallback "map-relative" arrow correct.
- Bottom slot priority (`MapScreen`): selected-library preview → location explainer → arrived → "tap a library" hint → "doors" hint → approaching/suggestion. The undo toast stacks above whichever card is showing.
- Hints are stored in the `kv` table as `hint:<key>` (`src/store/hints.ts`).
- Not done in this pass: swipe-down to close the detail panel (✕, back gesture and tapping the map margin work).

### Review fixes (2026-10-07)

- Follow mode uses a **fixed** bottom padding, so the map no longer jumps when the bottom card changes; the measured card height is only used when framing points.
- Logging from the detail panel shows its own undo bar; "Log another visit" is hidden for a minute after a visit (the duplicate guard would ignore it).
- **Log a past visit** (detail panel): date picker, no future dates; past days are logged at midday. The duplicate guard checks for any visit within a minute of the chosen time.
- Logging from more than **200 m** away asks for confirmation.
- Without location the map starts on all of Australia; zoomed out over Australia/NZ with nothing cached in view shows **"Zoom in to find libraries"**. The API is never called outside Australia/NZ.
- The "tap a library" hint gives way to the nearby card after 10 s; the "doors" hint waits until the undo toast has gone.
- The compass is only read while the nearby card's arrow is showing (so the puck's heading beam only appears then too).
- The detail panel and map key size to their content, up to the screen minus the margin.
- The map's library layer refreshes freshness hourly rather than every minute.

### Loading as you pan (2026-10-07)

- Panning loads libraries from zoom 10: the tiles (precision-4 geohashes, ~39 × 20 km; until 2026-10-08, 20 precision-5 cells) nearest the view's centre are requested, up to 12, once the camera has been still for 0.4 s. This is driven by `onCameraChanged`, because `onMapIdle` never fires after user gestures on Android (`@rnmapbox/maps` 10.3).
- **Loaded vs not loaded:** tiles in view whose libraries aren't on the device yet get a light grey veil, so an empty clear area means "no libraries here" and a veiled one means "not loaded yet". Pills: *Updating libraries…*, *Zoom in to load libraries here* (zoomed out over unloaded cells) and *Some areas haven't loaded yet · Try again* (close enough but still unloaded after retries). No pill for an empty area (see the state table above).
