// Building blocks shared by more than one collection.

import { Schema } from "mongoose";
import type { SchemaOptions } from "mongoose";

/** Bumped whenever a collection's structure changes, so a migration can find old records. */
export const CURRENT_SCHEMA_VERSION = 1;

/** Field added to every top-level schema. */
export const schemaVersionField = {
  schemaVersion: { type: Number, required: true, default: CURRENT_SCHEMA_VERSION },
};

/**
 * Options applied to every top-level schema.
 *
 * - strict "throw": writing a field that is not declared in the schema is an error instead
 *   of being silently dropped, so a misspelt field name fails loudly.
 * - timestamps: createdAt / updatedAt are maintained by Mongoose.
 */
export const baseSchemaOptions = {
  strict: "throw",
  timestamps: true,
} satisfies SchemaOptions;

export interface Address {
  block: string;
  street: string;
  unit: string | null; // landed houses have no unit number
  postalCode: string;
}

export const addressSchema = new Schema<Address>(
  {
    block: { type: String, required: true },
    street: { type: String, required: true },
    unit: { type: String, default: null },
    postalCode: { type: String, required: true, match: /^\d{6}$/ },
  },
  { _id: false, strict: "throw" },
);

/** A position on the map in GeoJSON form. Note the order: [longitude, latitude]. */
export interface GeoPoint {
  type: "Point";
  coordinates: [number, number];
}

export const geoPointSchema = new Schema<GeoPoint>(
  {
    type: { type: String, enum: ["Point"], required: true },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (value: number[]) =>
          value.length === 2 && Math.abs(value[0]!) <= 180 && Math.abs(value[1]!) <= 90,
        message: "coordinates must be [longitude, latitude]",
      },
    },
  },
  { _id: false, strict: "throw" },
);

/** Days of the week are stored as numbers: 0 = Sunday ... 6 = Saturday. */
export const daysOfWeekValidator = {
  validator: (days: number[]) => days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6),
  message: "days of week must be integers from 0 (Sunday) to 6 (Saturday)",
};

/** Lists that must not be empty (services on a profile, a care plan or a visit). */
export const nonEmptyValidator = {
  validator: (items: unknown[]) => items.length > 0,
  message: "at least one value is required",
};

/** Calendar dates are stored as "YYYY-MM-DD" strings, clock times as "HH:MM" (24 hour). */
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
