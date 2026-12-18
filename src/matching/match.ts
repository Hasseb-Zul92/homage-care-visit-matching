import type { Types } from "mongoose";
import { sgtDayOfWeek } from "../lib/time.ts";
import { CareProfessionalModel } from "../models/careProfessional.ts";
import type { CareProfessional } from "../models/careProfessional.ts";
import type { CareRecipient } from "../models/careRecipient.ts";
import type { GeoPoint } from "../models/shared.ts";
import { VisitModel } from "../models/visit.ts";
import type { Visit } from "../models/visit.ts";
import { compareMatches, haversineKm, overlaps } from "./rank.ts";

export interface Match {
  rank: number;
  careProfessionalId: string;
  name: string;
  role: string;
  pastVisits: number;
  distanceKm: number | null;
}

export interface MatchResult {
  matches: Match[];
  leftOut: { notWorkingThatDay: number; alreadyBooked: number };
}

type VisitSlot = Pick<Visit, "_id" | "startAt" | "endAt" | "services">;

export function missingServices(professional: Pick<CareProfessional, "services">, visit: VisitSlot): string[] {
  return visit.services.filter((service) => !professional.services.includes(service));
}

export function worksOnVisitDay(professional: Pick<CareProfessional, "availableDays">, visit: VisitSlot): boolean {
  return professional.availableDays.includes(sgtDayOfWeek(visit.startAt));
}

// The visit's own slot is ignored so a flagged visit can be matched again.
export function isBooked(professional: Pick<CareProfessional, "bookings">, visit: VisitSlot): boolean {
  return professional.bookings.some(
    (booking) =>
      !booking.visitId.equals(visit._id) &&
      overlaps(booking.startAt, booking.endAt, visit.startAt, visit.endAt),
  );
}

function distanceKm(from: GeoPoint | null, to: GeoPoint | null): number | null {
  return from && to ? haversineKm(from.coordinates, to.coordinates) : null;
}

// Earlier visits to the same care recipient where the care professional was informed.
async function countPastVisits(visit: Visit, careProfessionalIds: Types.ObjectId[]): Promise<Map<string, number>> {
  const rows = await VisitModel.aggregate<{ _id: Types.ObjectId; count: number }>([
    {
      $match: {
        organizationId: visit.organizationId,
        careRecipientId: visit.careRecipientId,
        careProfessionalId: { $in: careProfessionalIds },
        status: "informed",
        startAt: { $lt: visit.startAt },
      },
    },
    { $group: { _id: "$careProfessionalId", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

export async function findMatches(visit: Visit, recipient: CareRecipient): Promise<MatchResult> {
  // Deliberately across all organizations: the best match wins wherever they are registered.
  const capable = await CareProfessionalModel.find({ services: { $all: visit.services } })
    .setOptions({ crossOrganization: true })
    .lean();

  const working = capable.filter((professional) => worksOnVisitDay(professional, visit));
  const free = working.filter((professional) => !isBooked(professional, visit));

  const pastVisits = await countPastVisits(
    visit,
    free.map((professional) => professional._id),
  );

  const ranked = free
    .map((professional) => ({
      code: professional.code,
      name: professional.name,
      role: professional.role,
      pastVisits: pastVisits.get(String(professional._id)) ?? 0,
      distanceKm: distanceKm(professional.location, recipient.location),
    }))
    .sort(compareMatches);

  return {
    matches: ranked.map((match, index) => ({
      rank: index + 1,
      careProfessionalId: match.code,
      name: match.name,
      role: match.role,
      pastVisits: match.pastVisits,
      distanceKm: match.distanceKm === null ? null : Math.round(match.distanceKm * 10) / 10,
    })),
    leftOut: {
      notWorkingThatDay: capable.length - working.length,
      alreadyBooked: working.length - free.length,
    },
  };
}
