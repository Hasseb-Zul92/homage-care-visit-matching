import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startTestApp } from "./helpers/app.ts";
import type { TestApp } from "./helpers/app.ts";

let app: TestApp;

before(async () => {
  app = await startTestApp();
});

after(() => app.close());

test("serves the OpenAPI spec describing both endpoints", async () => {
  const { status, text } = await app.get("/openapi.yaml");
  assert.equal(status, 200);
  assert.match(text, /^openapi: 3\.0\.3/);
  assert.match(text, /\/api\/match:/);
  assert.match(text, /\/api\/assign:/);
});

test("serves the static page", async () => {
  const { status, text } = await app.get("/");
  assert.equal(status, 200);
  assert.match(text, /<title>Care visit matching<\/title>/);
});

test("serves the Scalar API reference pointed at the spec", async () => {
  const { status, text } = await app.get("/docs");
  assert.equal(status, 200);
  assert.match(text, /@scalar\/api-reference/);
  assert.match(text, /\/openapi\.yaml/);
});
