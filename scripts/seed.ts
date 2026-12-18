// Loads docs/*.MD into MongoDB. Pass --reset to wipe the collections first.

import mongoose from "mongoose";
import { config } from "../src/config.ts";
import { seedDatabase } from "../src/ingest/seed.ts";

await mongoose.connect(config.mongoUrl);
try {
  const { counts, warnings } = await seedDatabase({ reset: process.argv.includes("--reset") });
  console.log("Loaded:", counts);
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
} finally {
  await mongoose.disconnect();
}
