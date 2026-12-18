import mongoose from "mongoose";
import { createApp } from "./app.ts";
import { flagInterruptedAssignments } from "./assignment/assign.ts";
import { config } from "./config.ts";
import { seedDatabase } from "./ingest/seed.ts";

await mongoose.connect(config.mongoUrl);

if (config.seedOnStart) {
  const { counts, warnings } = await seedDatabase();
  console.log("Loaded docs:", counts);
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
}

const flagged = await flagInterruptedAssignments();
if (flagged > 0) console.warn(`Flagged ${flagged} visit(s) left pending by an interrupted assignment`);

createApp().listen(config.port, () => {
  console.log(`Listening on http://localhost:${config.port}`);
});
