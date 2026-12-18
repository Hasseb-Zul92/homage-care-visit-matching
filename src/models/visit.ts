// visits: one home visit for one care recipient, owned by the care recipient's organization.
//
// Two things are copied onto the visit on purpose:
//   - organizationId, so that keeping organizations apart never depends on a join;
//   - startAt / endAt / services, fixed when the visit is created. If the care plan changes
//     next month, past visits must still say what was actually booked.

import { Schema, model } from "mongoose";
import type { Types } from "mongoose";
import { baseSchemaOptions, nonEmptyValidator, schemaVersionField } from "./shared.ts";
import { tenantScoped } from "./tenantScoped.ts";

/**
 * Where a visit is in its life:
 *
 *   unassigned -> pending -> informed
 *                         \-> flagged -> pending (when reassigned) -> ...
 *
 * - unassigned: no care professional yet.
 * - pending:    a care professional has been chosen but has not been told yet.
 * - informed:   the care professional has been told. Only now is the assignment successful.
 * - flagged:    the care professional could not be told; a person needs to follow up.
 */
export const VISIT_STATUSES = ["unassigned", "pending", "informed", "flagged"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export interface VisitNotification {
  attempts: number; // how many times we tried to tell the care professional
  lastError: string | null; // why the last try failed (this is the reason a visit is flagged)
  informedAt: Date | null;
}

export interface Visit {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  code: string; // "003"
  careRecipientId: Types.ObjectId;
  careProfessionalId: Types.ObjectId | null; // null until assigned
  status: VisitStatus;
  startAt: Date; // stored as a UTC instant
  endAt: Date; // exclusive
  services: string[]; // this visit's own copy of what is needed
  assignedAt: Date | null;
  notification: VisitNotification | null; // null: never attempted (unassigned or imported)
  schemaVersion: number;
}

const notificationSchema = new Schema<VisitNotification>(
  {
    attempts: { type: Number, required: true, default: 0, min: 0 },
    lastError: { type: String, default: null },
    informedAt: { type: Date, default: null },
  },
  { _id: false, strict: "throw" },
);

const visitSchema = new Schema<Visit>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    code: { type: String, required: true },
    careRecipientId: { type: Schema.Types.ObjectId, ref: "CareRecipient", required: true },
    careProfessionalId: { type: Schema.Types.ObjectId, ref: "CareProfessional", default: null },
    status: { type: String, enum: VISIT_STATUSES, required: true, default: "unassigned" },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    services: { type: [String], required: true, validate: nonEmptyValidator },
    assignedAt: { type: Date, default: null },
    notification: { type: notificationSchema, default: null },
    ...schemaVersionField,
  },
  baseSchemaOptions,
);

// A rule that involves two fields cannot be a single-field validator.
visitSchema.pre("validate", function () {
  if (this.startAt && this.endAt && this.endAt <= this.startAt) {
    this.invalidate("endAt", "endAt must be after startAt");
  }
});

visitSchema.plugin(tenantScoped);

export const VisitModel = model<Visit>("Visit", visitSchema);
