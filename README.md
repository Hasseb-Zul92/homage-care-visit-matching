# Care visit matching and assignment

A simplified version of Homage's matching and assignment system, built for the Winter 2026 case challenge. It loads the sample care professional (CP), care recipient (CR) and visit documents into MongoDB and offers two endpoints: one ranks the care professionals who can take a visit, the other assigns a visit and informs the care professional.

- [Run it](#run-it)
- [The two endpoints](#the-two-endpoints)
- [What the sample visits return](#what-the-sample-visits-return)
- [Database schema](#database-schema)
- [Assumptions and decisions](#assumptions-and-decisions)
- [AI disclosure](#ai-disclosure)
- [What would break at scale](#what-would-break-at-scale)
- [Not finished and improvements](#not-finished-and-improvements)
- [External libraries](#external-libraries)

## Run it

Only Docker is needed. The app loads `docs/*.MD` into MongoDB on start-up.

```sh
docker compose -f ops/docker-compose.yml up
```

| URL | What it is |
|---|---|
| http://localhost:3000/ | Static page: find matches for a visit and assign one |
| http://localhost:3000/docs | API reference (Scalar) with a request tester |
| http://localhost:3000/openapi.yaml | The OpenAPI spec |

```sh
docker compose -f ops/docker-compose.yml exec app npm test                 # 46 tests, on a separate database
docker compose -f ops/docker-compose.yml exec app npm run seed -- --reset  # wipe and reload the documents
```

## The two endpoints

Every request names its organization in the `X-Tenant-Id` header: `pineapple-care` or `orange-care`.

### `POST /api/match`

```sh
curl -X POST http://localhost:3000/api/match \
  -H 'Content-Type: application/json' -H 'X-Tenant-Id: pineapple-care' \
  -d '{"visitId": "003"}'
```

```json
{
  "visit": { "id": "003", "status": "unassigned", "careRecipient": "Siti Aminah binte Abdullah",
             "startAt": "2027-11-24T10:00:00+08:00", "endAt": "2027-11-24T12:00:00+08:00",
             "services": ["personal care & hygiene"] },
  "matches": [
    { "rank": 1, "careProfessionalId": "CP-1", "name": "Nurul Huda binte Ismail",
      "role": "Enrolled Nurse", "pastVisits": 0, "distanceKm": 1.1 }
  ],
  "leftOut": { "notWorkingThatDay": 1, "alreadyBooked": 0 }
}
```

- **Filter:** the care professional performs every service the visit needs, works on that weekday, and has no overlapping visit.
- **Rank:** more past visits to the same care recipient first, then nearer, then code.
- **Read-only:** nothing is saved. `leftOut` explains a short or empty list.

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
  "visit": { "id": "003", "status": "informed", "careProfessionalId": "CP-1", "assignedAt": "2026-12-18T21:43:53.261Z" },
  "notification": { "attempts": 1, "lastError": null }
}
```

1. Same eligibility rules as matching; the visit must be `unassigned` or `flagged`.
2. **Atomic step 1:** add the slot to the care professional's calendar only if nothing overlaps.
3. **Atomic step 2:** give them the visit (`pending`) only if no other request changed it; otherwise the slot is removed.
4. Call the unmodified `notify.ts`: a network error is retried (four attempts in total), an invalid inbox is not.
5. Delivered: `informed`, `success: true`. Not delivered: `flagged`, `success: false`, with the reason.

Status codes: 200 saved (check `success`), 400 bad request, 404 unknown or another organization's record, 409 already assigned or booked, 422 not eligible.

## What the sample visits return

| Visit | Organization | Result |
|---|---|---|
| 001, 002 | pineapple-care | Already assigned in the documents |
| 003, 004 | pineapple-care | Nurul Huda. Chua Siew Lan left out: works weekends only |
| 005 | orange-care | Nobody: the only medical escort does not work Wednesdays |
| 006 | orange-care | Suresh |
| 007, 008 | pineapple-care | Chua Siew Lan. Nurul Huda lacks housekeeping |
| 009, 010 | orange-care | Nobody: Nurul Huda does not work those days (and is booked during 010) |

Two behaviours cannot be shown with the sample data alone, so the tests add their own visits:

- **Ranking by past visits and distance:** no sample visit has two eligible people (`test/match.test.ts`).
- **A flagged assignment:** `notify.ts` always rejects Xavier Tan's email, but no open visit suits him (`test/assign.test.ts`, using the real `notify.ts`).

The loader prints six warnings about inconsistent data (for example, visits 001 and 002 fall on days those care professionals do not work) and never changes it.

## Database schema

Four collections, one file each in `src/models/`. Every record also has `schemaVersion`, `createdAt` and `updatedAt`.

| Collection | Fields |
|---|---|
| `organizations` | `name`, `slug` |
| `careprofessionals` | `organizationId`, `code`, `name`, `firstName`, `lastName`, `gender`, `role`, `address`, `location`, `services[]`, `languages[]`, `email`, `phone`, `availableDays[]`, `bookings[]` (`visitId`, `startAt`, `endAt`) |
| `carerecipients` | `organizationId`, `code`, `name`, `firstName`, `lastName`, `gender`, `dateOfBirth`, `address`, `location`, `preferredLanguages[]`, `carePlan` (`services[]`, `frequency`, `daysOfWeek[]`, `startTime`, `endTime`, `serviceStartDate`), `nextOfKin` |
| `visits` | `organizationId`, `code`, `careRecipientId`, `careProfessionalId`, `status`, `startAt`, `endAt`, `services[]`, `assignedAt`, `notification` (`attempts`, `lastError`, `informedAt`) |

- Each collection has a TypeScript type and a Mongoose schema with validation (required fields, allowed statuses, formats).
- Saving an undeclared field is an error (strict mode), not a silent drop.
- Services and languages are lower-cased, because the documents write "Wound Dressing" and "Wound dressing".
- Instants are stored in UTC; dates and clock times are Singapore-time strings.

## Assumptions and decisions

Each gives what was decided, why a real system should work that way, and its honest weakness.

**1. Availability is a requirement.** A care professional is only matched or assigned on a weekday they work. This is a deliberate third filter on top of the brief's two.
- *Why:* the brief does not mention availability, but it is in the CP profile. I treat it as a requirement, because in the real world system a visit cannot be delivered by a care professional who is not working that week day. The profile document says operations keep it up to date, and a short list with a stated reason is safer than suggesting someone who cannot come.
- *Weakness:* against the brief's two filters alone, four visits differ: 003 and 004 would also list Chua Siew Lan, 005 would return Suresh, and 009 would return Nurul Huda. The rule is one line in `findMatches` and one check in `assignVisit`. Availability is by weekday only.

**2. A visit has a status; success means the care professional was told.** `unassigned → pending → informed`, or `flagged` if they could not be told. A flagged visit keeps its care professional, blocks their time, and can be assigned again.
- *Why:* a visit that looks assigned while nobody has been told is the most dangerous state, so it is made visible.
- *Weakness:* nobody is alerted about a flagged visit, and accept or reject by the care professional is not modelled.

**3. Network errors are retried, an invalid inbox is not.** `notify.ts` is treated as a black box; the code reacts to the error types it throws.
- *Why:* a temporary failure usually clears on retry; a bad address never will.
- *Weakness:* the notification is sent inside the request, so an outage flags every assignment. A visit left `pending` by a crash is flagged at the next start-up.

**4. A visit's end time comes from the care plan and is saved on the visit.**
- *Why:* every visit needs its own start and end, fixed when booked, so a later change to the care plan does not rewrite history.
- *Weakness:* one care plan window is 14 hours long; it is loaded as written with a warning. Back-to-back visits are allowed, with no travel time.

**5. Past visits beat distance.** Distance only separates people with the same number of past visits.
- *Why:* the brief lists past visits first, and a familiar face matters more than a shorter journey.
- *Weakness:* one extra visit outranks a much nearer person. There is no "completed" status, so a past informed visit is assumed to have happened.

**6. Addresses become map positions once; distance is a straight line.** Positions are saved in `data/geocodes.json` and copied onto each record by the loader.
- *Why:* matching should never wait on an outside service.
- *Weakness:* positions come from OpenStreetMap (Singapore's OneMap needs an account), and two are street-level only. Straight-line distance stands in for travel time.

**7. Organizations share collections; every record carries an organization id (pool model).** CRs and visits are only reachable inside their own organization. A safety net (`src/models/tenantScoped.ts`) refuses any query that does not filter by organization.
- *Why:* the pool model is the cheapest to run for many small organizations; its risk is a forgotten filter, which the safety net turns into an error.
- *Weakness:* the header stands in for a login and anyone can set it. The safety net does not cover inserts, bulk writes, or a `$lookup` into another organization's records.

**8. Care professionals are matched across all organizations.** They carry an organization id (the four are registered under "Homage", the platform), but matching and assigning search all of them, marked in code with `crossOrganization: true`.
- *Why:* they are a shared supply, and the best match serves the care recipient better than a same-organization match.
- *Weakness:* a coordinator sees names of people registered elsewhere. Codes such as `CP-1` are assumed unique across the platform.

**9. Double-booking is prevented with an atomic calendar update.** Each CP record holds their booked slots, and one update adds a slot only if none overlaps (`src/assignment/calendar.ts`).
- *Why:* two coordinators assigning at once is a real race condition. MongoDB applies a single update to a single record atomically, so the check and the write cannot be separated. A test fires two overlapping assignments at once and exactly one succeeds.
- *Weakness:* booked time lives in two places. A crash between the two steps can leave a slot with no visit, making someone look busy when free; it can never cause a double-booking. The fix is a transaction, which needs a replica set.

**10. Visits already exist; there are only the two endpoints the brief asks for.**
- *Why:* booking a visit belongs to another part of the platform, and matching starts once a visit exists.
- *Weakness:* a reviewer cannot create a visit through the API, and the static page needs ids typed in.

**11. No indexes, including unique ones.** Codes stay unique because the loader is the only writer and looks each record up before writing.
- *Why:* kept to what the brief asks.
- *Weakness:* that is a convention, not a guarantee; see the scale section.

**12. Smaller assumptions.** Visits name people instead of using ids, so the loader matches names and stops on an unknown or duplicate name. Visits 001 and 002 are loaded as history (`informed`). Loading twice never overwrites an existing visit. A flagged assignment answers 200, because the assignment was saved and only the notification failed.

## AI disclosure

- **Tool and harness:** Claude Code (Anthropic), running as the VS Code extension.
- **Model:** Claude Fable 5.2 (`claude-fable-5-2`).
- **How it was used:** the AI wrote the code, tests, OpenAPI spec and this README. I directed the work in conversation: the plan and each decision above were agreed before the code was written, and several changed the AI's first proposal (availability as a hard rule, statuses instead of undoing a failed assignment, an atomic calendar instead of a timed lock, an organization id on care professionals, two endpoints only, Scalar instead of Swagger UI).
- **Review:** the first twelve commits (tooling, parsers, schemas) were committed by the AI as it went. From the loader onwards I approved each change before it was committed.
- **Traceability:** every AI-assisted commit carries a `Co-Authored-By: Claude Fable 5.2` trailer.
- **Time:** work started at 01:22 on 19 December 2026 (Pakistan time); the first commit is at 01:42 and the last commit marks the end, well inside four hours. Commits arrive in groups because each group was agreed first and then committed together.

## What would break at scale

| What breaks | How I would handle it |
|---|---|
| **No indexes:** every lookup scans its collection, and nothing stops duplicate codes | Unique indexes on `organizations.slug` and `(organizationId, code)`; multikey on `services`; `2dsphere` on `location`; one for the past-visit count |
| **Notification runs inside the request** | Save the owed notification with the assignment and send it from a background worker with backoff |
| **The organization comes from a header** | Take it from the signed-in user's token, add roles and an audit trail |
| **Straight-line distance** | Rank by travel time from a routing service, cached per postal-code pair |

## Not finished and improvements

Left out on purpose or to keep to the brief; the four-hour limit was not reached.

- Indexes; transactions; logins; migration scripts for `schemaVersion`.
- Recomputing a map position when a CP's or CR's address changes.
- More statuses (accepted, rejected, completed, cancelled), listing flagged visits, and alerting staff.
- Travel time, working hours, and language in matching.
- `/docs` loads Scalar's script from a public CDN, so it needs internet.
- `npm audit` reports two advisories in the starter's `mongoose`; `npm audit fix` resolves them.

**Growing into a centralized service:** matching could run as one service for many organizations, with more endpoints (visits, care professionals, flagged visits, health), events for other systems, and a public, paid API with keys, usage limits and versioning.

## External libraries

`express` and `mongoose` came with the starter. One was added: **`@scalar/express-api-reference`**, which renders `openapi.yaml` as an interactive reference at `/docs` in one line of `src/app.ts`, with its telemetry off. Everything else is Node 26's standard library: its test runner, `fetch`, and running TypeScript directly with no build step.
