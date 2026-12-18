// carerecipients: the demand side. Each care recipient belongs to exactly one organization
// and is only ever reachable from inside it.
//
// The care plan is embedded because it is always read together with the care recipient
// and has no life of its own.

import { Schema, model } from "mongoose";
import type { Types } from "mongoose";
import {
  CLOCK_TIME,
  ISO_DATE,
  addressSchema,
  baseSchemaOptions,
  daysOfWeekValidator,
  geoPointSchema,
  nonEmptyValidator,
  schemaVersionField,
} from "./shared.ts";
import type { Address, GeoPoint } from "./shared.ts";
import { tenantScoped } from "./tenantScoped.ts";

export interface CarePlan {
  services: string[]; // lower-case; every visit must cover all of them
  frequency: string; // "Daily", "3 times a week": kept as written, informational only
  daysOfWeek: number[]; // 0 = Sunday ... 6 = Saturday
  startTime: string; // "08:00" Singapore time
  endTime: string; // "09:00" Singapore time
  serviceStartDate: string; // "2027-12-01"
}

export interface NextOfKin {
  name: string;
  relationship: string | null;
  email: string;
}

export interface CareRecipient {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  code: string; // "CR-1"
  name: string; // display name exactly as written in the case heading
  firstName: string;
  lastName: string;
  gender: string;
  dateOfBirth: string; // "1941-03-14"
  address: Address;
  location: GeoPoint | null;
  preferredLanguages: string[];
  carePlan: CarePlan;
  nextOfKin: NextOfKin;
  schemaVersion: number;
}

const carePlanSchema = new Schema<CarePlan>(
  {
    services: { type: [String], required: true, validate: nonEmptyValidator },
    frequency: { type: String, required: true },
    daysOfWeek: { type: [Number], required: true, validate: daysOfWeekValidator },
    startTime: { type: String, required: true, match: CLOCK_TIME },
    endTime: { type: String, required: true, match: CLOCK_TIME },
    serviceStartDate: { type: String, required: true, match: ISO_DATE },
  },
  { _id: false, strict: "throw" },
);

const nextOfKinSchema = new Schema<NextOfKin>(
  {
    name: { type: String, required: true },
    relationship: { type: String, default: null },
    email: { type: String, required: true },
  },
  { _id: false, strict: "throw" },
);

const careRecipientSchema = new Schema<CareRecipient>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    gender: { type: String, required: true },
    dateOfBirth: { type: String, required: true, match: ISO_DATE },
    address: { type: addressSchema, required: true },
    location: { type: geoPointSchema, default: null },
    preferredLanguages: { type: [String], default: [] },
    carePlan: { type: carePlanSchema, required: true },
    nextOfKin: { type: nextOfKinSchema, required: true },
    ...schemaVersionField,
  },
  baseSchemaOptions,
);

careRecipientSchema.plugin(tenantScoped);

export const CareRecipientModel = model<CareRecipient>("CareRecipient", careRecipientSchema);
