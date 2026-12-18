import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDocs } from "../src/ingest/parseDocs.ts";
import { readSourceDocs } from "../src/ingest/readDocs.ts";

const docs = parseDocs(readSourceDocs());

test("reads every profile and visit from the source documents", () => {
  assert.equal(docs.careProfessionals.length, 4);
  assert.equal(docs.careRecipients.length, 5);
  assert.equal(docs.visits.length, 10);
});

test("parses a care professional profile", () => {
  const nurul = docs.careProfessionals.find((cp) => cp.code === "CP-1")!;
  assert.equal(nurul.name, "Nurul Huda binte Ismail");
  assert.equal(nurul.role, "Enrolled Nurse");
  assert.deepEqual(nurul.services, ["wound dressing", "personal care & hygiene", "check in visit"]);
  assert.deepEqual(nurul.availableDays, [1, 3, 5]);
  assert.deepEqual(nurul.address, {
    block: "512",
    street: "Tampines Avenue 4",
    unit: "#07-88",
    postalCode: "520512",
  });
});

test("parses a care recipient profile and its care plan", () => {
  const rajendran = docs.careRecipients.find((cr) => cr.code === "CR-3")!;
  assert.equal(rajendran.name, "Rajendran s/o Krishnan");
  assert.equal(rajendran.organizationName, "Orange Care");
  assert.equal(rajendran.address.unit, null);
  assert.deepEqual(rajendran.carePlan, {
    services: ["medical escort"],
    frequency: "Multiple a week",
    daysOfWeek: [3, 4],
    startTime: "08:30",
    endTime: "12:30",
    serviceStartDate: "2027-12-02",
  });
  assert.deepEqual(rajendran.nextOfKin, {
    name: "Kamala d/o Subramaniam",
    relationship: "Wife",
    email: "kamala.s@example.com",
  });
});

test("visits get their people, end time and services from the profiles", () => {
  const assigned = docs.visits.find((visit) => visit.code === "001")!;
  assert.equal(assigned.careRecipientCode, "CR-1");
  assert.equal(assigned.careProfessionalCode, "CP-2");
  assert.equal(assigned.startAt.toISOString(), "2027-12-01T00:00:00.000Z");
  assert.equal(assigned.endAt.toISOString(), "2027-12-01T01:00:00.000Z");
  assert.deepEqual(assigned.services, ["wound dressing"]);

  const unassigned = docs.visits.find((visit) => visit.code === "007")!;
  assert.equal(unassigned.careProfessionalCode, null);
  assert.deepEqual(unassigned.services, ["housekeeping", "check in visit"]);
});

test("reports inconsistent data as warnings without changing it", () => {
  assert.deepEqual(docs.warnings, [
    "CR-5: care plan window 08:30-22:30 is longer than 12 hours",
    "Visit 001: Xavier Tan does not work on Wednesday",
    "Visit 002: Nurul Huda binte Ismail does not work on Thursday",
    "Visit 005: falls before the care plan start date 2027-12-02",
    "Visit 009: Tuesday is not one of the care plan's days",
    "Visit 010: Thursday is not one of the care plan's days",
  ]);
});

test("stops on a visit that names an unknown person", () => {
  const source = readSourceDocs();
  const broken = { ...source, visits: source.visits.replace("Xavier Tan", "Nobody Here") };
  assert.throws(() => parseDocs(broken), /unknown care professional "Nobody Here"/);
});
