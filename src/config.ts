// All runtime configuration in one place, read once from the environment.

export const config = {
  port: Number(process.env.PORT ?? 3000),
  mongoUrl: process.env.MONGO_URL ?? "mongodb://localhost:27017/app",

  // When true the server loads docs/*.MD into MongoDB on boot (idempotent).
  seedOnStart: process.env.SEED_ON_START === "true",

  // How often the background worker looks for notifications that still need sending.
  notificationPollMs: Number(process.env.NOTIFICATION_POLL_MS ?? 5000),
};
