import { Schema, model } from "mongoose";
import type { Types } from "mongoose";
import { baseSchemaOptions, nonEmptyValidator, schemaVersionField } from "./shared.ts";
import { tenantScoped } from "./tenantScoped.ts";

// unassigned -> pending -> informed | flagged; flagged -> pending when reassigned
export const VISIT_STATUSES = ["unassigned", "pending", "informed", "flagged"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export interface VisitNotification {
  attempts: number;
  lastError: string | null;
  informedAt: Date | null;
}

export interface Visit {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  code: string;
  careRecipientId: Types.ObjectId;
  careProfessionalId: Types.ObjectId | null;
  status: VisitStatus;
  startAt: Date;
  endAt: Date; // exclusive
  services: string[];
  assignedAt: Date | null;
  notification: VisitNotification | null;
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

visitSchema.pre("validate", function () {
  if (this.startAt && this.endAt && this.endAt <= this.startAt) {
    this.invalidate("endAt", "endAt must be after startAt");
  }
});

visitSchema.plugin(tenantScoped);

export const VisitModel = model<Visit>("Visit", visitSchema);
