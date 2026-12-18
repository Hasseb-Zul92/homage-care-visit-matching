import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { seedDatabase } from "../src/ingest/seed.ts";
import { CareProfessionalModel } from "../src/models/careProfessional.ts";
import { CareRecipientModel } from "../src/models/careRecipient.ts";
import { OrganizationModel } from "../src/models/organization.ts";
import { VisitModel } from "../src/models/visit.ts";
import { connectTestDb, disconnectTestDb } from "./helpers/db.ts";

before(connectTestDb);
after(disconnectTestDb);

const everywhere = { crossOrganization: true };

test("loads the documents into the four collections", async () => {
  const { counts } = await seedDatabase({ reset: true });
  assert.deepEqual(counts, {
    organizations: 3,
    careProfessionals: 4,
    careRecipients: 5,
    visitsCreated: 10,
    visitsSkipped: 0,
  });

  const slugs = (await OrganizationModel.find().lean()).map((org) => org.slug).sort();
  assert.deepEqual(slugs, ["homage", "orange-care", "pineapple-care"]);
});

test("care recipients and visits belong to the referring organization", async () => {
  const orange = await OrganizationModel.findOne({ slug: "orange-care" }).orFail();
  const recipients = await CareRecipientModel.find({ organizationId: orange._id }).lean();
  assert.deepEqual(recipients.map((cr) => cr.code).sort(), ["CR-3", "CR-5"]);

  const visits = await VisitModel.find({ organizationId: orange._id }).lean();
  assert.deepEqual(visits.map((visit) => visit.code).sort(), ["005", "006", "009", "010"]);
});

test("care professionals are registered under the platform and have a map position", async () => {
  const homage = await OrganizationModel.findOne({ slug: "homage" }).orFail();
  const professionals = await CareProfessionalModel.find({ organizationId: homage._id }).lean();
  assert.equal(professionals.length, 4);
  for (const professional of professionals) {
    assert.equal(professional.location?.type, "Point");
    assert.equal(professional.schemaVersion, 1);
  }
});

test("visits that already name a care professional are informed and on the calendar", async () => {
  const visit = await VisitModel.findOne({ code: "002" }).setOptions(everywhere).orFail();
  assert.equal(visit.status, "informed");

  const nurul = await CareProfessionalModel.findOne({ code: "CP-1" }).setOptions(everywhere).orFail();
  assert.equal(String(visit.careProfessionalId), String(nurul._id));
  assert.equal(nurul.bookings.length, 1);
  assert.equal(String(nurul.bookings[0]!.visitId), String(visit._id));

  const unassigned = await VisitModel.countDocuments({ status: "unassigned" }).setOptions(everywhere);
  assert.equal(unassigned, 8);
});

test("loading again keeps existing visits and does not duplicate anything", async () => {
  const pineapple = await OrganizationModel.findOne({ slug: "pineapple-care" }).orFail();
  await VisitModel.updateOne({ organizationId: pineapple._id, code: "003" }, { $set: { status: "flagged" } });

  const { counts } = await seedDatabase();
  assert.equal(counts.visitsCreated, 0);
  assert.equal(counts.visitsSkipped, 10);

  assert.equal(await VisitModel.countDocuments({}).setOptions(everywhere), 10);
  assert.equal(await CareProfessionalModel.countDocuments({}).setOptions(everywhere), 4);
  assert.equal(await OrganizationModel.countDocuments({}), 3);

  const kept = await VisitModel.findOne({ organizationId: pineapple._id, code: "003" }).orFail();
  assert.equal(kept.status, "flagged");
});
