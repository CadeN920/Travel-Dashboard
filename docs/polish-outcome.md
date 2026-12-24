# Open Atlas polish: design decisions

Running record of choices made during the design interview. Nothing here is built yet.

## Name
- App renamed from Wanderlog to Open Atlas (Wanderlog is an existing travel app).
  No exact "Open Atlas" app found in a web search; a full trademark check would be needed before going public.

## Global
- Devices: phone and laptop equally (bottom tabs on phone, sidebar on laptop)
- Style: editorial travel, dark, photo-led
- Accent: pine green #4fae86
- Fonts: Fraunces (headings), Inter (body), self-hosted for privacy
- Photos: thumbnails next to countries/cities; hand-picked Wikimedia featured/quality images,
  one consistent warm grade and bottom fade, "Change photo" option. Claude picks; pauses to ask if unsure.
- Weather in Fahrenheit (Open-Meteo, sends only the city location)
- Motion: subtle (progress fill, slow photo zoom, card fade-in), off with reduce-motion
- Polish: 48px tap targets, stronger text contrast, no emojis

## Kept as is (carried into the new design)
- Plan auto-update: the app checks the plan file in Google Drive, shows what changed, and asks before updating stops
  (bookings, budget and to-dos never touched). Lives in Settings; restyled only.
- Budget sheet sync: the Budget tab reads the Google Sheet via the same Apps Script
- App self-update: new versions load automatically (service worker auto-reload)
- Travel survey (Profile) feeding Discover and Ask Claude

## Home (locked)
- Switches automatically: "Before you leave" (countdown, prep checklist, first stops) until Jan 6, then "During"
- During, top to bottom: photo card with leg name, weather line, legs bar, 3 counts (days, countries, cities)
  -> smart route map (done solid, this leg dashed, later faded, Next tag) -> Next (booked status)
  -> To do -> So far photo strip
- Laptop: photo card and map side by side; Next, To do, So far in three columns
- Budget is not on Home (ranked last); it has its own tab
- Priority order the user gave: big picture, what's next, to-dos, today, money

## Structure (approved)
- Main tabs (6): Home, Trip, Discover, Scrapbook, To-Do, Budget
- Phone bottom bar style A: icon + label on all six; laptop sidebar shows all six
- "You" menu (top corner): Profile (the travel survey: kept as is, drives Discover ranking and Ask Claude; also linked from Discover), Documents (deferred: no uploads until security is reviewed), Travel tools, Family link, Settings
- City detail: small popup from Trip (dates, stay, transport); no big separate city page

## People and access
- Owner (Cade): the only editor
- Partner view (Miguel): sees everything, view only
- Viewer view (family, friends, Miguel's family): one standard share-link view.
  Hides: documents, exact addresses and booking codes (shows general area, e.g. "Salamanca, Madrid"),
  budget and spending, to-dos. Shows: Home, Trip plan and dates, map, Scrapbook, weather.
- Multi-user accounts: later, out of scope now

## After the trip (from May 15)
- Home becomes a memory book: full route map, totals, favorite photos, highlights
- Everything else stays exactly as it was (Trip, To-dos, Budget, Scrapbook), nothing is deleted
- Scrapbook lets you mark favorites and highlights during the trip to feed the recap
- Settings gets "Download a backup" of the whole trip

## Offline
- Wanted if not too tricky. Plan: app, trip data, and upcoming cities' photos work offline;
  detailed map zoom needs signal

## Trip (locked)
- Route map plus list: legs -> countries (photo thumbnails, open to show cities) -> cities. Close to the original build.
- Map style "Atlas with photo pins": drawn in-app (no map service). Trip countries filled green with bright glowing
  borders; current/visited countries deeper green; non-trip countries fade; italic Fraunces country names;
  curved routes (done solid, this leg dashed, later faded); round photo pins for visited and current cities; Next tag.
- Transport icons on the route and between cities in the list (train/plane/bus/ferry + duration), green booked, amber not booked
- Buttons: Whole trip / Leg 1 / 2 / 3 zoom the map
- Switch: Legs | Day by day (calendar view with check-outs, transport, unbooked items in amber)
- Each leg header has a photo strip of its cities
- Tapping a city highlights it on the map and shows dates and stay in a small popup (no separate city page)

## Scrapbook
- Photos added in the app: tap Add photo, pick from phone, optional caption and favorite heart
- Auto: resize, strip GPS/EXIF, encrypt on device before upload; viewers' share link carries its own key
- Storage: existing sync service or the user's Google Drive (confirm at build), free tier
- Layout (locked): photo wall grouped by city, masonry grid. Optional extras mixed in: Thoughts (italic note cards)
  and Places (favorite spot cards). Optional photo captions. No keepsakes.
- Filters: All, Favorites, Thoughts, by country
- + Add sheet: Photo, Thought, Place; adds to the current city
- Photos-only must look complete: no empty slots or placeholders, counts only show what exists ("21 photos",
  never "0 thoughts"), Thoughts filter hidden until there is one, captions never leave gaps

## To-Do (locked; tab name "To-Do")
- Logistics only (real booking and admin). Discovery lives in its own Discover tab.
- Layout (C, route line): cities in trip order hang off a vertical route line; filled green dot = where you are now.
  Each city: small photo, name, dates, thin progress line, then its to-dos as simple rows in one card.
- Header: "To-Do" title, progress ring (%), "N left · N done · N not needed"
- Round checks; a small green spark marks app suggestions (no tag = yours); overdue is the only amber
- Done and Not needed items fold into "3 done · 1 not needed" at the bottom of each city card
- Suggested to-dos (green spark): per city book stay, book transport out, pack/check-out reminder;
  per country entry rules/visa, SIM/eSIM, currency/cash; before trip insurance, bank notice, passport validity, vaccines
- Swipe left (phone) or menu (laptop): Done or Not needed. Not needed counts as cleared; undo any time
- + Add your own (no mark): what, where (defaults to current city, or Whole trip), optional due date
- Each to-do links to a city and date and appears on Home and Trip day-by-day

## Discover (locked)
- Goal: all the good stuff suggested so Cade doesn't have to research; light detail, not heavy
- One city at a time (defaults to where you are; "Madrid ▾" to switch). Ask Claude button in the header,
  pre-filled with city and dates
- Tabs = when: Don't miss (dated, only while you're there, soonest first) · Anytime · Day trips · Nearby (during trip)
- Sub-tabs = type, with counts. Don't miss: All, Concerts, Sport, Festivals, Markets.
  Anytime: Top 10, Sights, Food & drink, Outdoors, Nightlife, Free
- Ranked best first for you (from the travel survey); Must-see in amber; Top 10 = "if you only do ten things"
- Card (light): photo, type label, name, one line on why, two quick facts (e.g. time and cost); bookmark saves to
  that city; tap for more. Missing facts are simply left out.
- Saved sub-tab per city lists bookmarks; saved items also show in Trip day-by-day to drop onto a day
- "Not for me": swipe to hide a suggestion; ranking learns from it
- Tap a card: small sheet with bigger photo, short description, hours, map pin, Ask Claude about this, Add to To-Do
- Ask Claude (broad): header button opens a sheet with a free-text box plus quick prompts that follow the current
  tab, sub-tab and city (e.g. "More like these", "Hidden gems", "Rainy day ideas", "Plan a day here").
  Opens claude.ai with the prompt pre-filled (city, dates, travel-style summary). Free; nothing private is sent
  (no addresses, booking codes, budget). Answers live in Claude, not inside the app.
- Photos: Wikipedia/Wikidata images; places without one get an icon tile in the warm style; cached for offline
- Sources (all free): Wikivoyage, OpenStreetMap, Wikipedia, Nager.Date, plus Wikidata (festivals) and
  Ticketmaster (concerts, sport; free key entered in Settings, stays on device)

## Budget, You menu
- To do
