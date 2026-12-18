# Care visit matching and assignment

A simplified version of Homage's matching and assignment system, built for the Winter 2026 case challenge.

It loads the sample care professional (CP), care recipient (CR) and visit documents into MongoDB, then offers two endpoints: one ranks the care professionals who can take a visit, the other assigns a visit and informs the care professional.

- [Run it](#run-it)
- [The two endpoints](#the-two-endpoints)
- [What the sample visits return](#what-the-sample-visits-return)
- [Database schema](#database-schema)
- [Assumptions and decisions](#assumptions-and-decisions)
- [AI disclosure](#ai-disclosure)
- [What would break at scale](#what-would-break-at-scale)
- [Not finished and improvements](#not-finished-and-improvements)
- [Growing into a centralized service](#growing-into-a-centralized-service)
- [External libraries](#external-libraries)
- [Project layout](#project-layout)

## Run it

Requires Docker. Nothing else needs installing.

```sh
docker compose -f ops/docker-compose.yml up
```

The app starts on http://localhost:3000 and loads `docs/*.MD` into MongoDB on start-up.

| URL | What it is |
|---|---|
| http://localhost:3000/ | Static page: find matches for a visit and assign one |
| http://localhost:3000/docs | API reference (Scalar) with a request tester |
| http://localhost:3000/openapi.yaml | The OpenAPI spec |

Other commands, run while the stack is up:

```sh
docker compose -f ops/docker-compose.yml exec app npm test               # 46 tests
docker compose -f ops/docker-compose.yml exec app npm run typecheck
docker compose -f ops/docker-compose.yml exec app npm run seed -- --reset  # wipe and reload the documents
```

Tests use their own database (`app_test`), so they never touch the data the app serves.

To run without Docker you need Node 26 and a MongoDB instance: `npm install`, then `SEED_ON_START=true MONGO_URL=mongodb://localhost:27017/app npm start`.

## The two endpoints

Every request names the organization it acts for in the `X-Tenant-Id` header. The sample data has `pineapple-care` and `orange-care`.

### `POST /api/match`

```sh
curl -X POST http://localhost:3000/api/match \
  -H 'Content-Type: application/json' -H 'X-Tenant-Id: pineapple-care' \
  -d '{"visitId": "003"}'
```

```json
{
  "visit": {
    "id": "003",
    "status": "unassigned",
    "careRecipient": "Siti Aminah binte Abdullah",
    "startAt": "2027-11-24T10:00:00+08:00",
    "endAt": "2027-11-24T12:00:00+08:00",
    "services": ["personal care & hygiene"]
  },
  "matches": [
    {
      "rank": 1,
      "careProfessionalId": "CP-1",
      "name": "Nurul Huda binte Ismail",
      "role": "Enrolled Nurse",
      "pastVisits": 0,
      "distanceKm": 1.1
    }
  ],
  "leftOut": { "notWorkingThatDay": 1, "alreadyBooked": 0 }
}
```

How a match is decided:

1. The visit is looked up inside the requesting organization.
2. A care professional must pass all three filters:
   - they perform **every** service the visit needs;
   - they work on the visit's weekday (Singapore time);
   - nothing on their calendar overlaps the visit.
3. Those who pass are ranked by past visits to the same care recipient (more first), then by straight-line distance (nearer first), then by code so the order is stable.
4. `leftOut` says how many had the right services but were removed, and why. An empty list is a valid answer, not an error.

The endpoint only reads. It never saves anything or sends a message.

### `POST /api/assign`

```sh
curl -X POST http://localhost:3000/api/assign \
  -H 'Content-Type: application/json' -H 'X-Tenant-Id: pineapple-care' \
  -d '{"visitId": "003", "careProfessionalId": "CP-1"}'
```

```json
{
  "success": true,
  "message": "Visit 003 is assigned to Nurul Huda binte Ismail, who has been informed.",
  "visit": {
    "id": "003",
    "status": "informed",
    "careProfessionalId": "CP-1",
    "assignedAt": "2026-12-18T21:43:53.261Z"
  },
  "notification": { "attempts": 1, "lastError": null }
}
```

What happens, in order:

1. The visit must be `unassigned` or `flagged`, and the care professional must have the services and work that day. These are the same rules as matching.
2. **Atomic step 1:** the slot is added to the care professional's calendar only if nothing overlaps it.
3. **Atomic step 2:** the visit is given to them with status `pending`, only if no other request changed it first. If that fails, the slot is removed again.
4. `notify.ts` is called (the file is unmodified). A network error is retried, up to four attempts in total, waiting 0.1 s, 0.2 s and 0.4 s between them. An invalid inbox is not retried.
5. Delivered: status `informed`, `success: true`. Not delivered: status `flagged`, `success: false`, with the reason in `notification.lastError`.

| Status code | Meaning |
|---|---|
| 200 | The assignment was saved. Check `success`: `false` means the visit is flagged |
| 400 | Missing header or field, or invalid JSON |
| 404 | Unknown organization, visit or care professional. Another organization's visit is also "not found" |
| 409 | Visit already assigned, care professional already booked, or another request got there first |
| 422 | Care professional lacks a service or does not work that day |

## What the sample visits return

Results from a freshly loaded database. Three visits return nobody; that follows from treating availability as a requirement, which is explained under [Assumptions and decisions](#assumptions-and-decisions).

| Visit | Organization | Needs | Day | Match result |
|---|---|---|---|---|
| 001, 002 | pineapple-care | Wound dressing | Wed, Thu | Already assigned in the documents (409) |
| 003, 004 | pineapple-care | Personal care & hygiene | Wed | Nurul Huda (1.1 km). Chua Siew Lan left out: works weekends only |
| 005 | orange-care | Medical escort | Wed | Nobody. Suresh is the only medical escort and does not work Wednesdays |
| 006 | orange-care | Medical escort | Thu | Suresh (1.1 km) |
| 007, 008 | pineapple-care | Housekeeping, check in visit | Sat | Chua Siew Lan (3.6 km). Nurul Huda lacks housekeeping |
| 009 | orange-care | Wound dressing, personal care & hygiene | Tue | Nobody. Nurul Huda is the only one with both services and does not work Tuesdays |
| 010 | orange-care | Wound dressing, personal care & hygiene | Thu | Nobody. Nurul Huda does not work Thursdays, and is also booked on visit 002 at that time |

The sample data cannot show two things on its own, so the tests add their own visits to prove them:

- **Ranking by past visits.** No unassigned visit has two eligible care professionals with different histories. `test/match.test.ts` adds visits for Tan Ah Kow and shows Xavier Tan leading on distance when past visits are tied, then Nurul Huda overtaking him after one more past visit.
- **A flagged assignment.** Xavier Tan's email starts with "x", which `notify.ts` always rejects, but he only does wound dressing and both wound-dressing visits are already assigned. `test/assign.test.ts` assigns him a new visit using the real `notify.ts` and shows it ends up flagged.

The loader also prints these warnings. It reports inconsistent data and never changes it:

```
CR-5: care plan window 08:30-22:30 is longer than 12 hours
Visit 001: Xavier Tan does not work on Wednesday
Visit 002: Nurul Huda binte Ismail does not work on Thursday
Visit 005: falls before the care plan start date 2027-12-02
Visit 009: Tuesday is not one of the care plan's days
Visit 010: Thursday is not one of the care plan's days
```

## Database schema

Four collections, one file each in `src/models/`. Every record also has `_id`, `schemaVersion`, `createdAt` and `updatedAt`.

```
organizations ──< carerecipients ──< visits >── careprofessionals
                                       │               │
                                       └── each assigned visit has a matching
                                           slot in that person's bookings
```

| Collection | Fields |
|---|---|
| `organizations` | `name`, `slug` |
| `careprofessionals` | `organizationId`, `code`, `name`, `firstName`, `lastName`, `gender`, `role`, `address`, `location`, `services[]`, `languages[]`, `email`, `phone`, `availableDays[]`, `bookings[]` (`visitId`, `startAt`, `endAt`) |
| `carerecipients` | `organizationId`, `code`, `name`, `firstName`, `lastName`, `gender`, `dateOfBirth`, `address`, `location`, `preferredLanguages[]`, `carePlan` (`services[]`, `frequency`, `daysOfWeek[]`, `startTime`, `endTime`, `serviceStartDate`), `nextOfKin` (`name`, `relationship`, `email`) |
| `visits` | `organizationId`, `code`, `careRecipientId`, `careProfessionalId`, `status`, `startAt`, `endAt`, `services[]`, `assignedAt`, `notification` (`attempts`, `lastError`, `informedAt`) |

How values are stored:

- **Codes** come from the documents: `CP-1`, `CR-1`, visit `003`.
- **Services and languages** are lower-cased, because the documents write "Wound Dressing" in one file and "Wound dressing" in another.
- **Instants** (`startAt`, `endAt`) are UTC dates. **Calendar dates** are `YYYY-MM-DD` strings and **clock times** are `HH:MM` strings in Singapore time.
- **Days of the week** are numbers, 0 for Sunday to 6 for Saturday.
- **Location** is a GeoJSON point, `[longitude, latitude]`.

How the schema is maintained:

- Each collection has a TypeScript type and a Mongoose schema, so mistakes are caught both when writing code and when saving a record.
- Fields are validated: required fields, the four allowed visit statuses, six-digit postal codes, date and time formats.
- Schemas run in strict "throw" mode: saving a field that is not declared is an error, not a silent drop.
- Address and map position are defined once in `src/models/shared.ts` and reused.
- Every record carries `schemaVersion` (currently 1), so a later migration can find and update old records.
- No indexes are built. The ones a real deployment needs are listed under [What would break at scale](#what-would-break-at-scale).

## Assumptions and decisions

Each one states what was decided, why a real system should work that way, and its honest weakness.

### 1. Availability is a requirement

- **What:** a care professional is only matched, and can only be assigned, on a weekday they work.
- **Why:** the brief does not mention availability, but it is in the CP profile. I treat it as a requirement, because in the real world system a visit cannot be delivered by a care professional who is not working that week day.
- **Weakness:** this is stricter than the two filters the brief lists, so visits 005, 009 and 010 return nobody. `leftOut.notWorkingThatDay` shows this is a decision and not a bug. Availability is by weekday only; the profiles have no working hours.

### 2. A visit has a status, and success means the care professional was told

- **What:** a visit moves through `unassigned → pending → informed`, or to `flagged` if the care professional could not be told. A flagged visit keeps its care professional, still blocks their time, and can be assigned again to the same or another person.
- **Why:** a visit that looks assigned while the care professional does not know about it is the most dangerous state, because everyone believes it is covered and nobody turns up. The status makes that state visible instead of hiding it. The assignment is only reported as successful once the message was delivered.
- **Weakness:** nobody is alerted about a flagged visit. The assign response says so and the status is saved, but there is no endpoint that lists flagged visits and no alert to the organization's staff. Accept and reject by the care professional are not modelled.

### 3. Network errors are retried, an invalid inbox is not

- **What:** up to four attempts for a network error; an invalid inbox flags the visit at once. `notify.ts` is used as a black box: the code reacts to the error types it throws and does not copy its rules.
- **Why:** a temporary failure usually clears on a retry, while a bad address never will, so retrying it only delays the answer.
- **Weakness:** the notification is sent inside the request, so a slow provider slows the response and an outage flags every assignment. If the app stops between assigning and notifying, the visit is left `pending`; on the next start-up any visit pending for more than a minute is moved to `flagged`.

### 4. A visit's end time comes from the care plan and is saved on the visit

- **What:** the visit documents only give a start time. The length comes from the care recipient's requested time window, and the end time and services are copied onto the visit when it is created.
- **Why:** in a real system every visit has its own start and end, fixed when it is booked. If the care plan changes next month, past visits must still show what was actually booked.
- **Weakness:** Osman bin Jamal's window reads "8:30 AM – 10:30 PM", which gives 14-hour visits. It is loaded as written with a warning, because long shifts are real and the loader should not guess. Back-to-back visits are allowed, with no travel time between them.

### 5. Past visits beat distance

- **What:** more past visits to the same care recipient always ranks higher; distance only separates people with the same number of past visits. A past visit is an earlier visit to that care recipient where the care professional was informed.
- **Why:** the brief lists past visits before distance, and a familiar face matters more to a care recipient than a shorter journey.
- **Weakness:** a care professional with one more visit outranks a much nearer one, however far away they live. There is no "completed" status, so an informed visit in the past is assumed to have happened.

### 6. Addresses are turned into map positions once, and distance is a straight line

- **What:** each postal code was looked up once and saved in `data/geocodes.json`. The loader copies the position onto each person's record, and matching measures the straight-line distance between two saved positions. A missing position ranks last.
- **Why:** matching should never wait on an outside service, so the lookup happens when a profile is stored, not when a match is run.
- **Weakness:** the positions come from OpenStreetMap because Singapore's official OneMap service needs an account. Two postal codes (419140 and 479244) were only found at street level. Straight-line distance is a stand-in for travel time.

### 7. Organizations share collections, and every record carries an organization id (pool model)

- **What:** every care recipient, visit and care professional has a required `organizationId`. Each request names its organization in `X-Tenant-Id`, and care recipients and visits are only reachable inside that organization. Another organization's visit is reported as "not found".
- **Why:** the pool model is the cheapest to run and the simplest to operate for many small organizations. Its risk is a forgotten filter, so there is a safety net: `src/models/tenantScoped.ts` refuses any query on these collections that does not filter by organization, turning a mistake into an error instead of a data leak.
- **Weakness:** the header stands in for a login and is not secure on its own; anyone can claim any organization. MongoDB has no built-in rule that separates organizations, so the separation lives in application code.

### 8. Care professionals are matched across all organizations

- **What:** care professionals carry an organization id like everything else, but matching and assigning search all of them. In the code this is a visible exception: those queries pass `crossOrganization: true`. The profiles name no organization, so the four care professionals are registered under a third organization, "Homage", standing for the platform.
- **Why:** care professionals are a shared supply, and the care recipient is best served by the best match, not by whoever is registered with the same organization. The id stays in the system so a later rule can use it, for example "prefer this organization's own staff first". The busy check also looks across organizations, because someone booked by one organization is busy for all.
- **Weakness:** a coordinator sees the names of care professionals registered elsewhere. A real system would limit which details are shown.

### 9. Double-booking is prevented with an atomic update on the care professional's calendar

- **What:** each care professional's record holds their booked slots. Assigning sends one instruction to the database: add this slot only if no existing slot overlaps it (`src/assignment/calendar.ts`). The visit is then claimed with a second conditional update, so if two requests assign the same visit the first wins.
- **Why:** two coordinators assigning at the same moment is a real race condition, and "check, then save" lets both through. MongoDB applies a single update to a single record atomically, so putting the check and the write in one update removes the race without locks or timing assumptions. A test fires two overlapping assignments at once and exactly one succeeds.
- **Weakness:** booked time lives in two places, the visit and the calendar. If the app stops between the two steps, a slot can be left behind with no visit, making a care professional look busy when they are free. It can never cause a double-booking, so it fails on the safe side. The fix is a database transaction covering both steps, which needs MongoDB running as a replica set.

### 10. Visits already exist

- **What:** there is no endpoint for creating visits. They are loaded from the documents.
- **Why:** the brief asks for matching and assignment only. In a real system, booking a visit belongs to another part of the platform, and matching starts once a visit exists.
- **Weakness:** a reviewer cannot add their own visit through the API. The tests add visits directly to prove the ranking and clash rules.

### 11. Only the two endpoints the brief asks for

- **What:** the API is `POST /api/match` and `POST /api/assign`. The static page and API reference are served alongside and add no API endpoints.
- **Why:** to stay within the scope of the brief.
- **Weakness:** the static page cannot list visits or organizations, so both are typed in.

### 12. Smaller assumptions

- **People are linked by name.** The visit table names people instead of using ids, so the loader matches names against the profile headings and stops with an error if a name is unknown or shared by two people.
- **Existing assignments are history.** Visits 001 and 002 already name a care professional. They are loaded as `informed`, with their slots on the calendar, even though they break the availability rule.
- **Loading twice is safe.** Profiles are updated in place, and a visit that already exists is never overwritten, so assignments made since the last load are kept.
- **A flagged assignment answers 200.** The assignment was saved and only the notification failed, so the request did not fail; `success: false` carries the outcome.
- **All times are Singapore time.** Singapore has a fixed UTC+8 offset with no daylight saving, so no timezone library is needed.

## AI disclosure

- **Tool and harness:** Claude Code (Anthropic), running as the VS Code extension.
- **Model:** Claude Fable 5.2 (`claude-fable-5-2`).
- **How it was used:** the AI wrote the code, the tests, the OpenAPI spec and this README. I directed the work in conversation: the plan and each design decision above were discussed and agreed before the code was written, and several of them changed the AI's first proposal (availability as a hard rule, visit statuses instead of undoing a failed assignment, an atomic calendar instead of a timed lock, an organization id on care professionals, two endpoints only, Scalar instead of Swagger UI).
- **Review:** the first twelve commits (tooling, parsers, schemas) were committed by the AI as it went. From the loader onwards I reviewed each change and approved it before it was committed.
- **Traceability:** every AI-assisted commit carries a `Co-Authored-By: Claude Fable 5.2` trailer.

## What would break at scale

| # | What breaks | How I would handle it |
|---|---|---|
| 1 | **No indexes.** Every lookup scans its whole collection, and nothing in the database stops two records sharing a code. | Add unique indexes on `organizations.slug` and on `(organizationId, code)` for the other three collections; a multikey index on `careprofessionals.services`; a `2dsphere` index on `location`; `(careRecipientId, careProfessionalId, status, startAt)` on visits for the past-visit count. |
| 2 | **Matching loads every capable care professional into memory**, calendars included, and filters by weekday and clashes in the app. | Move the weekday and calendar-overlap filters into the query, use `$geoNear` with a radius to cap candidates, and return only the top N. |
| 3 | **The calendar grows forever** on each care professional's record, slowing every update and heading towards MongoDB's 16 MB record limit. | Keep only upcoming slots on the record and archive past ones, or move bookings to their own collection with a uniqueness rule per time bucket. |
| 4 | **Assignment is two separate updates**, so a crash between them leaves a stray calendar slot. | Run MongoDB as a replica set and wrap both updates in a transaction, plus a periodic job that removes slots with no matching visit. |
| 5 | **Notification runs inside the request.** A slow provider slows every assignment, and an outage flags all of them. | Save the assignment and the owed notification together, then send from a background worker or queue with backoff; the request returns `pending` and the status updates when the message goes out. |
| 6 | **Past visits are counted by a query on every match.** | Keep a running count per care recipient and care professional pair, updated when a visit completes. |
| 7 | **One busy organization can slow all the others** in a shared pool. | Per-organization rate limits; shard by `organizationId`; move a very large organization to its own database. |
| 8 | **The organization comes from a header anyone can set.** | Take it from the signed-in user's token, add roles, and keep an audit trail of who assigned what. |
| 9 | **Loading on start-up** would run on every instance at once and, without unique indexes, could create duplicates. | Run the loader as a one-off job, not at start-up. |
| 10 | **Straight-line distance** ranks someone across a river as "near". | Rank by travel time from a routing service, cached per pair of postal codes. |

## Not finished and improvements

The four-hour limit was not reached; these were left out on purpose or to keep to the brief.

- **Indexes** are not built (see row 1 above).
- **Map positions are not recomputed** when a care professional's or care recipient's address changes. Today they are set by the loader only.
- **More statuses:** accepted, rejected, confirmed, completed, cancelled.
- **Flagged visits:** no endpoint lists them and nobody is alerted.
- **Unassigning or cancelling** a visit is not possible through the API.
- **Migrations:** `schemaVersion` is recorded, but no migration scripts exist.
- **Transactions** for the two-step assignment.
- **Logins** in place of the `X-Tenant-Id` header.
- **Travel time** between back-to-back visits and for ranking.
- **Working hours:** availability is by weekday only.
- **Language** is stored for both sides but not used in matching.
- **The API reference needs internet:** `/docs` loads Scalar's script from a public CDN. The API and the static page do not.
- **Personal data in logs:** `notify.ts` prints the message, which contains the care recipient's name and address.

## Growing into a centralized service

Matching and assignment could run as one central service used by many organizations and by other Homage products.

- **More endpoints:** visits (create, list, cancel), care professionals, care recipients, organizations, flagged visits, health and readiness checks.
- **Events:** webhooks or a message stream so other systems hear about assignments and flags without polling.
- **A public, paid API:** API keys per organization, usage limits and metering for billing, versioned endpoints, and the OpenAPI spec as the published contract.

## External libraries

`express` and `mongoose` came with the starter project. One library was added:

- **`@scalar/express-api-reference`** renders `openapi.yaml` as an interactive API reference at `/docs`, so both endpoints can be tried from a browser. It is one line in `src/app.ts`. Its telemetry is switched off. The alternative was writing a docs page by hand, which is not a good use of the time.

Everything else uses Node 26's standard library: its built-in test runner, `fetch`, and its ability to run TypeScript files directly, so there is no build step, test framework or HTTP client to justify.

## Project layout

```
.
├── docs/                      # Source documents (unchanged)
├── data/geocodes.json         # Saved map position for each postal code
├── openapi.yaml               # API contract
├── public/index.html          # Static page
├── ops/docker-compose.yml     # App + MongoDB
├── scripts/
│   ├── seed.ts                # npm run seed
│   └── geocode.ts             # npm run geocode: look up postal codes not yet saved
├── src/
│   ├── index.ts               # Start-up: connect, load documents, listen
│   ├── app.ts                 # Express app and routes
│   ├── config.ts
│   ├── notify.ts              # Provided notification service (unmodified)
│   ├── models/                # One schema per collection, shared pieces, tenant safety net
│   ├── ingest/                # Markdown readers, field parsers, loader
│   ├── matching/              # Filters and ranking
│   ├── assignment/            # Calendar booking, assignment, notification retries
│   ├── http/                  # Route handlers, organization header, errors
│   └── lib/time.ts            # Singapore time helpers
└── test/                      # Parsers, ranking, loader, match, assign, docs
```
