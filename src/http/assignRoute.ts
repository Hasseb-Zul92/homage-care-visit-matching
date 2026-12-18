import type { RequestHandler } from "express";
import { assignVisit } from "../assignment/assign.ts";
import type { SendFn } from "../assignment/notifier.ts";
import { requireString } from "./matchRoute.ts";
import { tenantOf } from "./tenant.ts";

export function assignRoute(send?: SendFn): RequestHandler {
  return async (req, res) => {
    const visitId = requireString(req.body, "visitId");
    const careProfessionalId = requireString(req.body, "careProfessionalId");

    const { visit, professional, delivery } = await assignVisit(
      tenantOf(res)._id,
      visitId,
      careProfessionalId,
      send,
    );

    res.json({
      success: delivery.delivered,
      message: delivery.delivered
        ? `Visit ${visit.code} is assigned to ${professional.name}, who has been informed.`
        : `Visit ${visit.code} is assigned to ${professional.name}, but they could not be informed. ` +
          "The visit is flagged for follow-up.",
      visit: {
        id: visit.code,
        status: visit.status,
        careProfessionalId: professional.code,
        assignedAt: visit.assignedAt?.toISOString() ?? null,
      },
      notification: { attempts: delivery.attempts, lastError: delivery.error },
    });
  };
}
