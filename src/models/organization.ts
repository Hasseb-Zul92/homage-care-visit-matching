// organizations: the tenants. Two kinds of record live here:
//   - the B2B partners that refer care recipients ("Pineapple Care", "Orange Care");
//   - Homage itself, the platform the care professionals are registered under.

import { Schema, model } from "mongoose";
import type { Types } from "mongoose";
import { baseSchemaOptions, schemaVersionField } from "./shared.ts";

export interface Organization {
  _id: Types.ObjectId; // the organization id stored on every other record
  name: string; // "Pineapple Care"
  slug: string; // "pineapple-care": the readable form a request sends in X-Tenant-Id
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
