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

export interface Booking {
  visitId: Types.ObjectId;
  startAt: Date;
  endAt: Date; // exclusive
}

export interface CareProfessional {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  code: string;
  name: string;
  firstName: string;
  lastName: string;
  gender: string;
  role: string;
  address: Address;
  location: GeoPoint | null;
  services: string[];
  languages: string[];
  email: string;
  phone: string;
  availableDays: number[];
  // The calendar. Kept on this record so "free? then book" is one atomic update.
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
