import { bookSlot } from "../assignment/calendar.ts";
import { CareProfessionalModel } from "../models/careProfessional.ts";
import { CareRecipientModel } from "../models/careRecipient.ts";
import { OrganizationModel } from "../models/organization.ts";
import type { Organization } from "../models/organization.ts";
import { VisitModel } from "../models/visit.ts";
import { slugify } from "./fields.ts";
import { loadGeocodes, toGeoPoint } from "./geocodes.ts";
import { parseDocs } from "./parseDocs.ts";
import type { SourceDocs } from "./parseDocs.ts";
import { readSourceDocs } from "./readDocs.ts";

// The care professional profiles name no organization; they are Homage's own supply.
export const PLATFORM_ORGANIZATION = "Homage";

export interface SeedResult {
  counts: {
    organizations: number;
    careProfessionals: number;
    careRecipients: number;
    visitsCreated: number;
    visitsSkipped: number;
  };
  warnings: string[];
}

async function upsertOrganization(name: string): Promise<Organization> {
  return OrganizationModel.findOneAndUpdate(
    { slug: slugify(name) },
    { $set: { name } },
    { upsert: true, returnDocument: "after" },
  ).lean<Organization>().orFail();
}

export async function seedDatabase(
  options: { reset?: boolean; docs?: SourceDocs } = {},
): Promise<SeedResult> {
  const docs = parseDocs(options.docs ?? readSourceDocs());
  const warnings = [...docs.warnings];
  const geocodes = loadGeocodes();

  if (options.reset) {
    await Promise.all([
      VisitModel.deleteMany({}).setOptions({ crossOrganization: true }),
      CareRecipientModel.deleteMany({}).setOptions({ crossOrganization: true }),
      CareProfessionalModel.deleteMany({}).setOptions({ crossOrganization: true }),
      OrganizationModel.deleteMany({}),
    ]);
  }

  const platform = await upsertOrganization(PLATFORM_ORGANIZATION);
  const organizations = new Map<string, Organization>();
  for (const name of new Set(docs.careRecipients.map((recipient) => recipient.organizationName))) {
    organizations.set(name, await upsertOrganization(name));
  }

  const locate = (code: string, postalCode: string) => {
    const point = toGeoPoint(geocodes[postalCode]);
    if (!point) warnings.push(`${code}: no map position for postal code ${postalCode}`);
    return point;
  };

  const professionalIds = new Map<string, Organization["_id"]>();
  for (const professional of docs.careProfessionals) {
    const saved = await CareProfessionalModel.findOneAndUpdate(
      { organizationId: platform._id, code: professional.code },
      { $set: { ...professional, location: locate(professional.code, professional.address.postalCode) } },
      { upsert: true, returnDocument: "after", runValidators: true },
    ).orFail();
    professionalIds.set(professional.code, saved._id);
  }

  const recipients = new Map<string, { _id: Organization["_id"]; organizationId: Organization["_id"] }>();
  for (const { organizationName, ...recipient } of docs.careRecipients) {
    const organizationId = organizations.get(organizationName)!._id;
    const saved = await CareRecipientModel.findOneAndUpdate(
      { organizationId, code: recipient.code },
      { $set: { ...recipient, location: locate(recipient.code, recipient.address.postalCode) } },
      { upsert: true, returnDocument: "after", runValidators: true },
    ).orFail();
    recipients.set(recipient.code, { _id: saved._id, organizationId });
  }

  let visitsCreated = 0;
  let visitsSkipped = 0;
  for (const visit of docs.visits) {
    const recipient = recipients.get(visit.careRecipientCode)!;
    const { organizationId } = recipient;

    // Never overwrite a visit that exists: it may have been assigned since the last load.
    if (await VisitModel.exists({ organizationId, code: visit.code })) {
      visitsSkipped += 1;
      continue;
    }

    const careProfessionalId = visit.careProfessionalCode
      ? professionalIds.get(visit.careProfessionalCode)!
      : null;

    const created = await VisitModel.create({
      organizationId,
      code: visit.code,
      careRecipientId: recipient._id,
      careProfessionalId,
      status: careProfessionalId ? "informed" : "unassigned",
      startAt: visit.startAt,
      endAt: visit.endAt,
      services: visit.services,
    });
    visitsCreated += 1;

    if (careProfessionalId) {
      const booked = await bookSlot(careProfessionalId, {
        visitId: created._id,
        startAt: visit.startAt,
        endAt: visit.endAt,
      });
      if (!booked) {
        warnings.push(`Visit ${visit.code}: overlaps another visit of ${visit.careProfessionalCode}`);
      }
    }
  }

  return {
    counts: {
      organizations: organizations.size + 1,
      careProfessionals: docs.careProfessionals.length,
      careRecipients: docs.careRecipients.length,
      visitsCreated,
      visitsSkipped,
    },
    warnings,
  };
}
