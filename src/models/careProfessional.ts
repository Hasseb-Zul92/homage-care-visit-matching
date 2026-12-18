// careprofessionals: the supply side (caregivers, nurses, therapists).
//
// Each one is registered under an organization, like every other record. Matching and
// assignment deliberately search across ALL organizations, because the care recipient is
// best served by the best match, not by whoever shares an organization with them.

import { Schema, model } from "mongoose";
import type { Types } from "mongoose";
import {
  addressSchema,
  baseSchemaOptions,
  daysOfWeekValidator,
  geoPointSchema,
  nonEmptyValidator,
  schemaVersionField,
} from "./shared.ts";
import type { Address, GeoPoint } from "./shared.ts";
import { tenantScoped } from "./tenantScoped.ts";

/**
 * One booked time slot. The list of bookings is the care professional's calendar.
 *
 * It lives on the care professional's own record so that "is this person free, and if so
 * book them" can be a single update of a single record, which MongoDB guarantees is
 * atomic. That is what makes double-booking impossible (see assignment/assign.ts).
 */
export interface Booking {
  visitId: Types.ObjectId;
  startAt: Date;
  endAt: Date; // exclusive: a slot ending at 09:00 does not clash with one starting at 09:00
}

export interface CareProfessional {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId; // the organization they are registered under
  code: string; // "CP-1"
  name: string; // display name exactly as written in the roster heading
  firstName: string;
  lastName: string;
  gender: string;
  role: string; // "Enrolled Nurse"
  address: Address;
  location: GeoPoint | null; // looked up once from the address; null if the lookup failed
  services: string[]; // lower-case, e.g. "wound dressing"
  languages: string[]; // lower-case, e.g. "malay"
  email: string;
  phone: string;
  availableDays: number[]; // 0 = Sunday ... 6 = Saturday
  bookings: Booking[];
  schemaVersion: number;
}

const bookingSchema = new Schema<Booking>(
  {
    visitId: { type: Schema.Types.ObjectId, ref: "Visit", required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
  },
  { _id: false, strict: "throw" },
);

const careProfessionalSchema = new Schema<CareProfessional>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    gender: { type: String, required: true },
    role: { type: String, required: true },
    address: { type: addressSchema, required: true },
    location: { type: geoPointSchema, default: null },
    services: { type: [String], required: true, validate: nonEmptyValidator },
    languages: { type: [String], default: [] },
    email: { type: String, required: true },
    phone: { type: String, required: true },
    availableDays: { type: [Number], default: [], validate: daysOfWeekValidator },
    bookings: { type: [bookingSchema], default: [] },
    ...schemaVersionField,
  },
  baseSchemaOptions,
);

careProfessionalSchema.plugin(tenantScoped);

export const CareProfessionalModel = model<CareProfessional>("CareProfessional", careProfessionalSchema);
