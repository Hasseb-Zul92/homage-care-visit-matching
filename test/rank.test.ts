import assert from "node:assert/strict";
import { test } from "node:test";
import { compareMatches, haversineKm, overlaps } from "../src/matching/rank.ts";

const at = (time: string) => new Date(`2027-12-02T${time}:00+08:00`);

test("more past visits beats a shorter distance", () => {
  const ranked = [
    { code: "CP-4", pastVisits: 0, distanceKm: 0.5 },
    { code: "CP-3", pastVisits: 1, distanceKm: 4 },
    { code: "CP-1", pastVisits: 2, distanceKm: 9 },
    { code: "CP-2", pastVisits: 1, distanceKm: 1 },
  ].sort(compareMatches);
  assert.deepEqual(
    ranked.map((match) => match.code),
    ["CP-1", "CP-2", "CP-3", "CP-4"],
  );
});

test("unknown distance ranks last and code breaks a full tie", () => {
  const ranked = [
    { code: "CP-10", pastVisits: 0, distanceKm: 2 },
    { code: "CP-7", pastVisits: 0, distanceKm: null },
    { code: "CP-2", pastVisits: 0, distanceKm: 2 },
  ].sort(compareMatches);
  assert.deepEqual(
    ranked.map((match) => match.code),
    ["CP-2", "CP-10", "CP-7"],
  );
});

test("distance is measured in kilometres between [longitude, latitude] points", () => {
  assert.equal(haversineKm([103.85, 1.36], [103.85, 1.36]), 0);
  const oneDegreeOfLatitude = haversineKm([103.85, 1], [103.85, 2]);
  assert.ok(Math.abs(oneDegreeOfLatitude - 111.2) < 0.5);
});

test("slots overlap only when they share time; back-to-back is allowed", () => {
  assert.equal(overlaps(at("08:00"), at("09:00"), at("08:30"), at("10:00")), true);
  assert.equal(overlaps(at("08:00"), at("12:00"), at("09:00"), at("10:00")), true);
  assert.equal(overlaps(at("08:00"), at("09:00"), at("09:00"), at("10:00")), false);
  assert.equal(overlaps(at("10:00"), at("11:00"), at("08:00"), at("09:00")), false);
});
