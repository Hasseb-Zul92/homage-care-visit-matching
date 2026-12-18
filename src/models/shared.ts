import { Schema } from "mongoose";
import type { SchemaOptions } from "mongoose";

export const CURRENT_SCHEMA_VERSION = 1;

export const schemaVersionField = {
  schemaVersion: { type: Number, required: true, default: CURRENT_SCHEMA_VERSION },
};

// strict "throw": saving a field that is not in the schema is an error.
export const baseSchemaOptions = {
  strict: "throw",
  timestamps: true,
} satisfies SchemaOptions;

export interface Address {
  block: string;
  street: string;
  unit: string | null;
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

// GeoJSON order: [longitude, latitude]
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

// 0 = Sunday ... 6 = Saturday
export const daysOfWeekValidator = {
  validator: (days: number[]) => days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6),
  message: "days of week must be integers from 0 (Sunday) to 6 (Saturday)",
};

export const nonEmptyValidator = {
  validator: (items: unknown[]) => items.length > 0,
  message: "at least one value is required",
};

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
