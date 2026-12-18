import type { RequestHandler } from "express";
import { toSgtIso } from "../lib/time.ts";
import { findMatches } from "../matching/match.ts";
import { CareRecipientModel } from "../models/careRecipient.ts";
import { VisitModel } from "../models/visit.ts";
import { badRequest, conflict, notFound } from "./errors.ts";
import { tenantOf } from "./tenant.ts";

export function requireString(body: unknown, field: string): string {
  const value = (body as Record<string, unknown> | undefined)?.[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw badRequest(`"${field}" is required and must be a non-empty string`);
  }
  return value.trim();
}

export const matchRoute: RequestHandler = async (req, res) => {
  const organizationId = tenantOf(res)._id;
  const visitId = requireString(req.body, "visitId");

  const visit = await VisitModel.findOne({ organizationId, code: visitId }).lean();
  if (!visit) throw notFound(`Visit "${visitId}" not found`);
  if (visit.status === "pending" || visit.status === "informed") {
    throw conflict(`Visit "${visitId}" is already assigned (status: ${visit.status})`);
  }

  const recipient = await CareRecipientModel.findOne({ organizationId, _id: visit.careRecipientId })
    .lean()
    .orFail();

  const { matches, leftOut } = await findMatches(visit, recipient);

  res.json({
    visit: {
      id: visit.code,
      status: visit.status,
      careRecipient: recipient.name,
      startAt: toSgtIso(visit.startAt),
      endAt: toSgtIso(visit.endAt),
      services: visit.services,
    },
    matches,
    leftOut,
  });
};
