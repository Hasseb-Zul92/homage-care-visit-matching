import { Schema, model } from "mongoose";
import type { Types } from "mongoose";
import { baseSchemaOptions, schemaVersionField } from "./shared.ts";

export interface Organization {
  _id: Types.ObjectId;
  name: string;
  slug: string; // sent by requests in the X-Tenant-Id header
  schemaVersion: number;
}

const organizationSchema = new Schema<Organization>(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, match: /^[a-z0-9-]+$/ },
    ...schemaVersionField,
  },
  baseSchemaOptions,
);

export const OrganizationModel = model<Organization>("Organization", organizationSchema);
