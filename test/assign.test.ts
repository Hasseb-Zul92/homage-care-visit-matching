import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { flagInterruptedAssignments } from "../src/assignment/assign.ts";
import type { SendFn } from "../src/assignment/notifier.ts";
import { seedDatabase } from "../src/ingest/seed.ts";
import { CareProfessionalModel } from "../src/models/careProfessional.ts";
import { VisitModel } from "../src/models/visit.ts";
import { InvalidInboxError, NetworkError, notify } from "../src/notify.ts";
import { addVisit, startTestApp } from "./helpers/app.ts";
import type { TestApp } from "./helpers/app.ts";
import { connectTestDb, disconnectTestDb } from "./helpers/db.ts";

const PINEAPPLE = "pineapple-care";
const ORANGE = "orange-care";
const everywhere = { crossOrganization: true };

let app: TestApp;
let send: SendFn;
let sent: { email: string; message: string }[];

const delivers: SendFn = async () => {};
const networkDown: SendFn = async () => {
  throw new NetworkError("Network error while sending notification");
};
const invalidInbox: SendFn = async (email) => {
  throw new InvalidInboxError(`Inbox is invalid: ${email}`);
};

before(async () => {
  await connectTestDb();
  app = await startTestApp({
    send: async (email, message) => {
      sent.push({ email, message });
      await send(email, message);
    },
  });
});

beforeEach(async () => {
  await seedDatabase({ reset: true });
  send = delivers;
  sent = [];
});

after(async () => {
  await app.close();
  await disconnectTestDb();
});

const assign = (visitId: string, careProfessionalId: string, tenant = PINEAPPLE) =>
  app.post("/api/assign", { visitId, careProfessionalId }, tenant);

const visitByCode = (code: string) => VisitModel.findOne({ code }).setOptions(everywhere).lean().orFail();

async function bookedVisitCodes(professionalCode: string): Promise<string[]> {
  const professional = await CareProfessionalModel.findOne({ code: professionalCode })
    .setOptions(everywhere)
    .lean()
    .orFail();
  const visits = await VisitModel.find({ _id: { $in: professional.bookings.map((b) => b.visitId) } })
    .setOptions(everywhere)
    .lean();
  return visits.map((visit) => visit.code).sort();
}

test("assigns the visit, informs the care professional and reports success", async () => {
  const { status, body } = await assign("003", "CP-1");
  assert.equal(status, 200);
  assert.equal(body.success, true);
  assert.equal(body.message, "Visit 003 is assigned to Nurul Huda binte Ismail, who has been informed.");
  assert.equal(body.visit.status, "informed");
  assert.equal(body.visit.careProfessionalId, "CP-1");
  assert.deepEqual(body.notification, { attempts: 1, lastError: null });

  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.email, "nurul.huda@example.com");
  assert.equal(
    sent[0]!.message,
    "Hi Nurul Huda, you have been assigned visit 003 for Siti Aminah binte Abdullah: " +
      "personal care & hygiene on Wed 24 Nov 2027, 10:00-12:00 SGT at 201 Tampines Street 21 #03-112, Singapore 520201.",
  );

  const visit = await visitByCode("003");
  assert.equal(visit.status, "informed");
  assert.ok(visit.notification?.informedAt);
  assert.deepEqual(await bookedVisitCodes("CP-1"), ["002", "003"]);
});

test("retries a temporary failure until the message goes through", async () => {
  let failuresLeft = 2;
  send = async () => {
    if (failuresLeft-- > 0) throw new NetworkError("Network error while sending notification");
  };

  const { body } = await assign("003", "CP-1");
  assert.equal(body.success, true);
  assert.equal(body.visit.status, "informed");
  assert.equal(body.notification.attempts, 3);
});

test("flags the visit at once when the inbox is invalid", async () => {
  send = invalidInbox;

  const { status, body } = await assign("003", "CP-1");
  assert.equal(status, 200);
  assert.equal(body.success, false);
  assert.equal(body.visit.status, "flagged");
  assert.equal(body.notification.attempts, 1);
  assert.match(body.notification.lastError, /^InvalidInboxError/);

  // A flagged visit keeps the care professional and still blocks their time.
  assert.equal((await visitByCode("003")).status, "flagged");
  assert.deepEqual(await bookedVisitCodes("CP-1"), ["002", "003"]);
});

test("flags the visit when temporary failures do not stop", async () => {
  send = networkDown;

  const { body } = await assign("003", "CP-1");
  assert.equal(body.success, false);
  assert.equal(body.visit.status, "flagged");
  assert.equal(body.notification.attempts, 4);
  assert.match(body.notification.lastError, /^NetworkError/);
});

test("with the real notify.ts, Xavier Tan can never be informed", async () => {
  await addVisit({ code: "T1", careRecipient: "CR-1", date: "2027-12-06", from: "08:00", to: "09:00" });
  send = notify;

  const { body } = await assign("T1", "CP-2");
  assert.equal(body.success, false);
  assert.equal(body.visit.status, "flagged");
  assert.match(body.notification.lastError, /^(InvalidInboxError|NetworkError)/);
});

test("a flagged visit can be reassigned, which frees the first person's slot", async () => {
  await addVisit({ code: "T1", careRecipient: "CR-1", date: "2027-12-06", from: "08:00", to: "09:00" });
  send = invalidInbox;
  assert.equal((await assign("T1", "CP-2")).body.visit.status, "flagged");
  assert.deepEqual(await bookedVisitCodes("CP-2"), ["001", "T1"]);

  send = delivers;
  const { body } = await assign("T1", "CP-1");
  assert.equal(body.success, true);
  assert.equal(body.visit.careProfessionalId, "CP-1");
  assert.deepEqual(await bookedVisitCodes("CP-2"), ["001"]);
  assert.deepEqual(await bookedVisitCodes("CP-1"), ["002", "T1"]);
});

test("a flagged visit can be retried with the same care professional", async () => {
  send = networkDown;
  assert.equal((await assign("003", "CP-1")).body.visit.status, "flagged");

  send = delivers;
  const { body } = await assign("003", "CP-1");
  assert.equal(body.success, true);
  assert.equal(body.visit.status, "informed");
  assert.deepEqual(await bookedVisitCodes("CP-1"), ["002", "003"]);
});

test("refuses a visit that is already assigned", async () => {
  assert.equal((await assign("003", "CP-1")).status, 200);
  const again = await assign("003", "CP-3");
  assert.equal(again.status, 409);
  assert.equal(sent.length, 1);
});

test("refuses a care professional who lacks a service or does not work that day", async () => {
  const lacksHousekeeping = await assign("007", "CP-1");
  assert.equal(lacksHousekeeping.status, 422);
  assert.match(lacksHousekeeping.body.error.message, /does not perform: housekeeping/);

  const notWorking = await assign("005", "CP-4", ORANGE);
  assert.equal(notWorking.status, 422);
  assert.match(notWorking.body.error.message, /does not work on Wednesday/);

  assert.equal(sent.length, 0);
  assert.equal((await visitByCode("007")).status, "unassigned");
});

test("refuses a care professional who is already booked at that time", async () => {
  await addVisit({ code: "T1", careRecipient: "CR-5", date: "2027-12-03", from: "08:30", to: "10:00", careProfessional: "CP-1" });
  await addVisit({ code: "T2", careRecipient: "CR-2", date: "2027-12-03", from: "09:00", to: "11:00" });

  const { status, body } = await assign("T2", "CP-1");
  assert.equal(status, 409);
  assert.match(body.error.message, /already has a visit at that time/);
  assert.equal((await visitByCode("T2")).status, "unassigned");
  assert.equal(sent.length, 0);
});

test("two simultaneous assignments cannot double-book a care professional", async () => {
  await addVisit({ code: "R1", careRecipient: "CR-2", date: "2027-12-13", from: "10:00", to: "12:00" });
  await addVisit({ code: "R2", careRecipient: "CR-2", date: "2027-12-13", from: "11:00", to: "13:00" });

  const results = await Promise.all([assign("R1", "CP-1"), assign("R2", "CP-1")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);

  const booked = (await bookedVisitCodes("CP-1")).filter((code) => code.startsWith("R"));
  assert.equal(booked.length, 1);
  assert.equal(sent.length, 1);
});

test("two simultaneous assignments of one visit: the first wins", async () => {
  await addVisit({ code: "R1", careRecipient: "CR-1", date: "2027-12-13", from: "08:00", to: "09:00" });

  const [first, second] = await Promise.all([assign("R1", "CP-1"), assign("R1", "CP-2")]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);

  const winner = first.status === 200 ? "CP-1" : "CP-2";
  const loser = winner === "CP-1" ? "CP-2" : "CP-1";
  assert.ok((await bookedVisitCodes(winner)).includes("R1"));
  assert.ok(!(await bookedVisitCodes(loser)).includes("R1"));
});

test("an organization cannot assign another organization's visit", async () => {
  const { status } = await assign("004", "CP-1", ORANGE);
  assert.equal(status, 404);
  assert.equal((await visitByCode("004")).status, "unassigned");
});

test("rejects unknown people and incomplete requests", async () => {
  assert.equal((await assign("003", "CP-99")).status, 404);
  assert.equal((await app.post("/api/assign", { visitId: "003" }, PINEAPPLE)).status, 400);
  assert.equal((await app.post("/api/assign", { careProfessionalId: "CP-1" }, PINEAPPLE)).status, 400);
});

test("visits left pending by an interrupted assignment are flagged at start-up", async () => {
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000);
  await VisitModel.updateOne(
    { code: "003" },
    { $set: { status: "pending", assignedAt: fiveMinutesAgo, notification: { attempts: 0 } } },
  ).setOptions(everywhere);
  await VisitModel.updateOne(
    { code: "004" },
    { $set: { status: "pending", assignedAt: new Date(), notification: { attempts: 0 } } },
  ).setOptions(everywhere);

  assert.equal(await flagInterruptedAssignments(), 1);
  assert.equal((await visitByCode("003")).status, "flagged");
  assert.equal((await visitByCode("004")).status, "pending");
});
