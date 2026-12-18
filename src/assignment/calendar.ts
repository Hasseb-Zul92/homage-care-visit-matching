import type { Types } from "mongoose";
import { CareProfessionalModel } from "../models/careProfessional.ts";
import type { Booking } from "../models/careProfessional.ts";

// Adds the slot only if nothing on the calendar overlaps it. The check and the write are
// one update of one record, which MongoDB applies atomically, so two requests racing for
// the same care professional cannot both succeed.
export async function bookSlot(careProfessionalId: Types.ObjectId, slot: Booking): Promise<boolean> {
  const result = await CareProfessionalModel.updateOne(
    {
      _id: careProfessionalId,
      bookings: { $not: { $elemMatch: { startAt: { $lt: slot.endAt }, endAt: { $gt: slot.startAt } } } },
    },
    { $push: { bookings: slot } },
  ).setOptions({ crossOrganization: true });
  return result.modifiedCount === 1;
}

export async function releaseSlot(careProfessionalId: Types.ObjectId, visitId: Types.ObjectId): Promise<void> {
  await CareProfessionalModel.updateOne(
    { _id: careProfessionalId },
    { $pull: { bookings: { visitId } } },
  ).setOptions({ crossOrganization: true });
}
