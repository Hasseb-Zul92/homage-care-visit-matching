import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { seedDatabase } from "../src/ingest/seed.ts";
import { addVisit, startTestApp } from "./helpers/app.ts";
import type { TestApp } from "./helpers/app.ts";
import { connectTestDb, disconnectTestDb } from "./helpers/db.ts";

const PINEAPPLE = "pineapple-care";
const ORANGE = "orange-care";

let app: TestApp;

before(async () => {
  await connectTestDb();
  await seedDatabase({ reset: true });
  app = await startTestApp();
});

after(async () => {
  await app.close();
  await disconnectTestDb();
});

const match = (visitId: string, tenant: string) => app.post("/api/match", { visitId }, tenant);
const ids = (body: any) => body.matches.map((m: any) => m.careProfessionalId);

test("returns the visit and the care professionals who can take it", async () => {
  const { status, body } = await match("003", PINEAPPLE);
  assert.equal(status, 200);
  assert.deepEqual(body.visit, {
    id: "003",
    status: "unassigned",
    careRecipient: "Siti Aminah binte Abdullah",
    startAt: "2027-11-24T10:00:00+08:00",
    endAt: "2027-11-24T12:00:00+08:00",
    services: ["personal care & hygiene"],
  });
  assert.deepEqual(body.matches, [
    {
      rank: 1,
      careProfessionalId: "CP-1",
      name: "Nurul Huda binte Ismail",
      role: "Enrolled Nurse",
      pastVisits: 0,
      distanceKm: 1.1,
    },
  ]);
  // Chua Siew Lan has the service but only works weekends.
  assert.deepEqual(body.leftOut, { notWorkingThatDay: 1, alreadyBooked: 0 });
});

test("a care professional must cover every requested service", async () => {
  // Housekeeping + check in visit: Nurul Huda only has check in visit.
  const { body } = await match("007", PINEAPPLE);
  assert.deepEqual(ids(body), ["CP-3"]);
  assert.deepEqual(body.leftOut, { notWorkingThatDay: 0, alreadyBooked: 0 });
});

test("an empty list is a valid answer and says why", async () => {
  // The only medical escort does not work on Wednesdays.
  const { status, body } = await match("005", ORANGE);
  assert.equal(status, 200);
  assert.deepEqual(body.matches, []);
  assert.deepEqual(body.leftOut, { notWorkingThatDay: 1, alreadyBooked: 0 });

  assert.deepEqual(ids((await match("006", ORANGE)).body), ["CP-4"]);
});

test("a care professional with an overlapping visit is left out", async () => {
  await addVisit({ code: "T1", careRecipient: "CR-5", date: "2027-12-03", from: "08:30", to: "10:00", careProfessional: "CP-1" });
  await addVisit({ code: "T2", careRecipient: "CR-2", date: "2027-12-03", from: "09:00", to: "11:00" });
  await addVisit({ code: "T3", careRecipient: "CR-2", date: "2027-12-03", from: "10:00", to: "12:00" });

  const overlapping = await match("T2", PINEAPPLE);
  assert.deepEqual(overlapping.body.matches, []);
  assert.deepEqual(overlapping.body.leftOut, { notWorkingThatDay: 1, alreadyBooked: 1 });

  const backToBack = await match("T3", PINEAPPLE);
  assert.deepEqual(ids(backToBack.body), ["CP-1"]);
});

test("ranks by past visits to the care recipient, then by distance", async () => {
  // Both have visited Tan Ah Kow once, so the nearer one (Xavier, also in Ang Mo Kio) leads.
  await addVisit({ code: "T4", careRecipient: "CR-1", date: "2027-12-06", from: "08:00", to: "09:00" });
  const tied = await match("T4", PINEAPPLE);
  assert.deepEqual(ids(tied.body), ["CP-2", "CP-1"]);
  assert.deepEqual(
    tied.body.matches.map((m: any) => m.pastVisits),
    [1, 1],
  );
  assert.ok(tied.body.matches[0].distanceKm < tied.body.matches[1].distanceKm);

  // One more earlier visit by Nurul Huda puts her first despite living further away.
  await addVisit({ code: "T5", careRecipient: "CR-1", date: "2027-12-03", from: "12:00", to: "13:00", careProfessional: "CP-1" });
  const afterAnotherVisit = await match("T4", PINEAPPLE);
  assert.deepEqual(ids(afterAnotherVisit.body), ["CP-1", "CP-2"]);
  assert.deepEqual(
    afterAnotherVisit.body.matches.map((m: any) => m.pastVisits),
    [2, 1],
  );
});

test("an organization cannot reach another organization's visit", async () => {
  const { status, body } = await match("003", ORANGE);
  assert.equal(status, 404);
  assert.equal(body.error.code, "not_found");
});

test("rejects requests without a valid organization or visit id", async () => {
  assert.equal((await app.post("/api/match", { visitId: "003" })).status, 400);
  assert.equal((await match("003", "nobody")).status, 404);
  assert.equal((await app.post("/api/match", {}, PINEAPPLE)).status, 400);
  assert.equal((await match("999", PINEAPPLE)).status, 404);
});

test("refuses to match a visit that is already assigned", async () => {
  const { status, body } = await match("001", PINEAPPLE);
  assert.equal(status, 409);
  assert.equal(body.error.code, "conflict");
});
