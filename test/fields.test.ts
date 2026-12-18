import assert from "node:assert/strict";
import { test } from "node:test";
import {
  normalizeKey,
  parseDays,
  parseHeading,
  parseKeyList,
  parseLongDate,
  parseNextOfKin,
  parseOptional,
  parseTimeWindow,
  slugify,
} from "../src/ingest/fields.ts";

test("service names compare equal regardless of case and spacing", () => {
  assert.equal(normalizeKey("Wound Dressing"), normalizeKey(" wound  dressing "));
  assert.deepEqual(parseKeyList("Wound dressing, Personal Care & Hygiene"), [
    "wound dressing",
    "personal care & hygiene",
  ]);
});

test("days of week accept lists and ranges", () => {
  assert.deepEqual(parseDays("Monday, Wednesday, Friday"), [1, 3, 5]);
  assert.deepEqual(parseDays("Monday to Sunday"), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(parseDays("Saturday to Monday"), [0, 1, 6]);
  assert.throws(() => parseDays("Funday"));
});

test("time windows accept both dash styles and become 24 hour times", () => {
  assert.deepEqual(parseTimeWindow("8:00 AM – 9:00 AM"), { startTime: "08:00", endTime: "09:00" });
  assert.deepEqual(parseTimeWindow("8:30 AM - 12:30 PM"), { startTime: "08:30", endTime: "12:30" });
  assert.deepEqual(parseTimeWindow("2:00 PM – 5:00 PM"), { startTime: "14:00", endTime: "17:00" });
  assert.throws(() => parseTimeWindow("9:00 AM – 8:00 AM"));
  assert.throws(() => parseTimeWindow("morning"));
});

test("long dates become ISO dates and impossible dates are rejected", () => {
  assert.equal(parseLongDate("14 March 1941"), "1941-03-14");
  assert.equal(parseLongDate("2 August 1948"), "1948-08-02");
  assert.throws(() => parseLongDate("31 February 2027"));
});

test("headings, optional values, next of kin and slugs", () => {
  assert.deepEqual(parseHeading("CP 1 — Nurul Huda binte Ismail", "CP"), {
    number: 1,
    name: "Nurul Huda binte Ismail",
  });
  assert.equal(parseOptional("—"), null);
  assert.equal(parseOptional("#07-88"), "#07-88");
  assert.deepEqual(parseNextOfKin("Tan Mei Ling (Daughter)"), { name: "Tan Mei Ling", relationship: "Daughter" });
  assert.equal(slugify("Pineapple Care"), "pineapple-care");
});
