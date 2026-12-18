import { DAY_NAMES, minutesBetween, sgtDateString, sgtDayOfWeek, sgtToUtc } from "../lib/time.ts";
import type { CarePlan, NextOfKin } from "../models/careRecipient.ts";
import type { Address } from "../models/shared.ts";
import {
  normalizeKey,
  parseDays,
  parseHeading,
  parseKeyList,
  parseLongDate,
  parseNextOfKin,
  parseOptional,
  parseTimeWindow,
} from "./fields.ts";
import { parseProfileSections, parseTable } from "./markdown.ts";

export interface SourceDocs {
  careProfessionals: string;
  careRecipients: string;
  visits: string;
}

export interface ParsedCareProfessional {
  code: string;
  name: string;
  firstName: string;
  lastName: string;
  gender: string;
  role: string;
  address: Address;
  services: string[];
  languages: string[];
  email: string;
  phone: string;
  availableDays: number[];
}

export interface ParsedCareRecipient {
  code: string;
  organizationName: string;
  name: string;
  firstName: string;
  lastName: string;
  gender: string;
  dateOfBirth: string;
  address: Address;
  preferredLanguages: string[];
  carePlan: CarePlan;
  nextOfKin: NextOfKin;
}

export interface ParsedVisit {
  code: string;
  careRecipientCode: string;
  careProfessionalCode: string | null;
  startAt: Date;
  endAt: Date;
  services: string[];
}

export interface ParsedDocs {
  careProfessionals: ParsedCareProfessional[];
  careRecipients: ParsedCareRecipient[];
  visits: ParsedVisit[];
  warnings: string[];
}

const LONG_VISIT_MINUTES = 12 * 60;

type Fields = Record<string, string>;

function required(fields: Fields, name: string, context: string): string {
  const value = fields[name]?.trim();
  if (!value) throw new Error(`${context}: missing field "${name}"`);
  return value;
}

function parseAddress(fields: Fields, context: string): Address {
  return {
    block: required(fields, "Block / House No.", context),
    street: required(fields, "Street Name", context),
    unit: parseOptional(fields["Apt No."] ?? ""),
    postalCode: required(fields, "Postal Code", context),
  };
}

function parseCareProfessionals(markdown: string): ParsedCareProfessional[] {
  return parseProfileSections(markdown).map(({ heading, fields }) => {
    const { number, name } = parseHeading(heading, "CP");
    const context = `CP ${number}`;
    return {
      code: `CP-${number}`,
      name,
      firstName: required(fields, "First Name", context),
      lastName: required(fields, "Last Name", context),
      gender: required(fields, "Gender", context),
      role: required(fields, "Role", context),
      address: parseAddress(fields, context),
      services: parseKeyList(required(fields, "Services Competent to Perform", context)),
      languages: parseKeyList(required(fields, "Languages Spoken", context)),
      email: required(fields, "Email Address", context),
      phone: required(fields, "Phone Number", context),
      availableDays: parseDays(required(fields, "Availability", context)),
    };
  });
}

function parseCareRecipients(markdown: string): ParsedCareRecipient[] {
  return parseProfileSections(markdown).map(({ heading, fields }) => {
    const { number, name } = parseHeading(heading, "Case");
    const context = `Case ${number}`;
    const nextOfKin = parseNextOfKin(required(fields, "Next of Kin", context));
    return {
      code: `CR-${number}`,
      organizationName: required(fields, "B2B Organization", context),
      name,
      firstName: required(fields, "First Name", context),
      lastName: required(fields, "Last Name", context),
      gender: required(fields, "Gender", context),
      dateOfBirth: parseLongDate(required(fields, "Date of Birth", context)),
      address: parseAddress(fields, context),
      preferredLanguages: parseKeyList(required(fields, "Preferred Language", context)),
      carePlan: {
        services: parseKeyList(required(fields, "Service Required", context)),
        frequency: required(fields, "Frequency of Care", context),
        daysOfWeek: parseDays(required(fields, "Day of the Week Required", context)),
        ...parseTimeWindow(required(fields, "Visit Timing Requested", context)),
        serviceStartDate: parseLongDate(required(fields, "Service Start Date", context)),
      },
      nextOfKin: { ...nextOfKin, email: required(fields, "Next of Kin Email", context) },
    };
  });
}

// Visits refer to people by name, so names must be unique.
function indexByName<T extends { name: string }>(people: T[], kind: string): Map<string, T> {
  const index = new Map<string, T>();
  for (const person of people) {
    const key = normalizeKey(person.name);
    if (index.has(key)) throw new Error(`Two ${kind} share the name "${person.name}"`);
    index.set(key, person);
  }
  return index;
}

export function parseDocs(docs: SourceDocs): ParsedDocs {
  const careProfessionals = parseCareProfessionals(docs.careProfessionals);
  const careRecipients = parseCareRecipients(docs.careRecipients);
  const warnings: string[] = [];

  for (const recipient of careRecipients) {
    const { startTime, endTime } = recipient.carePlan;
    if (minutesBetween(startTime, endTime) > LONG_VISIT_MINUTES) {
      warnings.push(`${recipient.code}: care plan window ${startTime}-${endTime} is longer than 12 hours`);
    }
  }

  const professionalsByName = indexByName(careProfessionals, "care professionals");
  const recipientsByName = indexByName(careRecipients, "care recipients");

  const visits = parseTable(docs.visits).map((row): ParsedVisit => {
    const code = required(row, "visit id", "Visit");
    const context = `Visit ${code}`;

    const recipientName = required(row, "CR Name", context);
    const recipient = recipientsByName.get(normalizeKey(recipientName));
    if (!recipient) throw new Error(`${context}: unknown care recipient "${recipientName}"`);

    const professionalName = parseOptional(row["CP Name"] ?? "");
    const professional = professionalName ? professionalsByName.get(normalizeKey(professionalName)) : undefined;
    if (professionalName && !professional) {
      throw new Error(`${context}: unknown care professional "${professionalName}"`);
    }

    const [date, time] = required(row, "Datetime of the Visit", context).split(/\s+/);
    const startAt = sgtToUtc(date ?? "", time ?? "");
    const { carePlan } = recipient;
    const endAt = new Date(startAt.getTime() + minutesBetween(carePlan.startTime, carePlan.endTime) * 60_000);

    const day = sgtDayOfWeek(startAt);
    if (sgtDateString(startAt) < carePlan.serviceStartDate) {
      warnings.push(`${context}: falls before the care plan start date ${carePlan.serviceStartDate}`);
    }
    if (!carePlan.daysOfWeek.includes(day)) {
      warnings.push(`${context}: ${DAY_NAMES[day]} is not one of the care plan's days`);
    }
    if (professional && !professional.availableDays.includes(day)) {
      warnings.push(`${context}: ${professional.name} does not work on ${DAY_NAMES[day]}`);
    }
    if (professional && !carePlan.services.every((service) => professional.services.includes(service))) {
      warnings.push(`${context}: ${professional.name} does not perform every required service`);
    }

    return {
      code,
      careRecipientCode: recipient.code,
      careProfessionalCode: professional?.code ?? null,
      startAt,
      endAt,
      services: [...carePlan.services],
    };
  });

  return { careProfessionals, careRecipients, visits, warnings };
}
