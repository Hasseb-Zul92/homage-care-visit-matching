import type { Types } from "mongoose";
import { conflict, notEligible, notFound } from "../http/errors.ts";
import { DAY_NAMES, formatSgtRange, sgtDayOfWeek } from "../lib/time.ts";
import { missingServices, worksOnVisitDay } from "../matching/match.ts";
import { CareProfessionalModel } from "../models/careProfessional.ts";
import type { CareProfessional } from "../models/careProfessional.ts";
import { CareRecipientModel } from "../models/careRecipient.ts";
import type { CareRecipient } from "../models/careRecipient.ts";
import { VisitModel } from "../models/visit.ts";
import type { Visit } from "../models/visit.ts";
import { bookSlot, releaseSlot } from "./calendar.ts";
import { deliver } from "./notifier.ts";
import type { DeliveryResult, SendFn } from "./notifier.ts";

export interface AssignResult {
  visit: Visit;
  professional: CareProfessional;
  delivery: DeliveryResult;
}

function assignmentMessage(visit: Visit, professional: CareProfessional, recipient: CareRecipient): string {
  const { block, street, unit, postalCode } = recipient.address;
  const address = `${block} ${street}${unit ? ` ${unit}` : ""}, Singapore ${postalCode}`;
  return (
    `Hi ${professional.firstName}, you have been assigned visit ${visit.code} for ${recipient.name}: ` +
    `${visit.services.join(", ")} on ${formatSgtRange(visit.startAt, visit.endAt)} at ${address}.`
  );
}

export async function assignVisit(
  organizationId: Types.ObjectId,
  visitCode: string,
  professionalCode: string,
  send?: SendFn,
): Promise<AssignResult> {
  const visit = await VisitModel.findOne({ organizationId, code: visitCode }).lean();
  if (!visit) throw notFound(`Visit "${visitCode}" not found`);

  // Care professionals can be assigned whatever organization they are registered under.
  const professional = await CareProfessionalModel.findOne({ code: professionalCode })
    .setOptions({ crossOrganization: true })
    .lean();
  if (!professional) throw notFound(`Care professional "${professionalCode}" not found`);

  if (visit.status === "pending" || visit.status === "informed") {
    throw conflict(`Visit "${visitCode}" is already assigned (status: ${visit.status})`);
  }
  const missing = missingServices(professional, visit);
  if (missing.length > 0) {
    throw notEligible(`${professional.name} does not perform: ${missing.join(", ")}`);
  }
  if (!worksOnVisitDay(professional, visit)) {
    throw notEligible(`${professional.name} does not work on ${DAY_NAMES[sgtDayOfWeek(visit.startAt)]}`);
  }

  // A flagged visit still holds its previous care professional and their calendar slot.
  const previousId = visit.careProfessionalId;
  const alreadyHoldsSlot = previousId?.equals(professional._id) ?? false;

  // Atomic step 1: take the calendar slot, unless something overlaps it.
  if (!alreadyHoldsSlot) {
    const booked = await bookSlot(professional._id, {
      visitId: visit._id,
      startAt: visit.startAt,
      endAt: visit.endAt,
    });
    if (!booked) throw conflict(`${professional.name} already has a visit at that time`);
  }

  // Atomic step 2: take the visit, unless another request changed it first.
  const claimed = await VisitModel.findOneAndUpdate(
    { _id: visit._id, organizationId, status: visit.status, careProfessionalId: previousId },
    {
      $set: {
        careProfessionalId: professional._id,
        status: "pending",
        assignedAt: new Date(),
        notification: { attempts: 0, lastError: null, informedAt: null },
      },
    },
    { returnDocument: "after" },
  ).lean();
  if (!claimed) {
    if (!alreadyHoldsSlot) await releaseSlot(professional._id, visit._id);
    throw conflict(`Visit "${visitCode}" was changed by another request`);
  }
  if (previousId && !alreadyHoldsSlot) await releaseSlot(previousId, visit._id);

  const recipient = await CareRecipientModel.findOne({ organizationId, _id: visit.careRecipientId })
    .lean()
    .orFail();
  const delivery = await deliver(professional.email, assignmentMessage(claimed, professional, recipient), send);

  const settled = await VisitModel.findOneAndUpdate(
    { _id: visit._id, organizationId, status: "pending" },
    {
      $set: {
        status: delivery.delivered ? "informed" : "flagged",
        "notification.attempts": delivery.attempts,
        "notification.lastError": delivery.error,
        "notification.informedAt": delivery.delivered ? new Date() : null,
      },
    },
    { returnDocument: "after" },
  )
    .lean()
    .orFail();

  return { visit: settled, professional, delivery };
}

// A visit left "pending" means the app stopped before the care professional was told.
export async function flagInterruptedAssignments(olderThanMs = 60_000): Promise<number> {
  const result = await VisitModel.updateMany(
    { status: "pending", assignedAt: { $lt: new Date(Date.now() - olderThanMs) } },
    {
      $set: {
        status: "flagged",
        "notification.lastError": "Interrupted before the care professional was informed",
      },
    },
  ).setOptions({ crossOrganization: true });
  return result.modifiedCount;
}
