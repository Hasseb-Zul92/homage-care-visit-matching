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
  services: string[];
  frequency: string;
  daysOfWeek: number[];
  startTime: string; // "08:00" Singapore time
  endTime: string;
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
  code: string;
  name: string;
  firstName: string;
  lastName: string;
  gender: string;
  dateOfBirth: string;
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
