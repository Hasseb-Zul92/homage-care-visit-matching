import express from "express";
import type { Express } from "express";
import type { SendFn } from "./assignment/notifier.ts";
import { assignRoute } from "./http/assignRoute.ts";
import { errorHandler, routeNotFound } from "./http/errors.ts";
import { matchRoute } from "./http/matchRoute.ts";
import { requireTenant } from "./http/tenant.ts";

// `send` defaults to the real notify.ts; tests pass their own to control failures.
export function createApp(options: { send?: SendFn } = {}): Express {
  const app = express();
  app.use(express.json());

  const api = express.Router();
  api.use(requireTenant);
  api.post("/match", matchRoute);
  api.post("/assign", assignRoute(options.send));
  app.use("/api", api);

  app.use(routeNotFound);
  app.use(errorHandler);
  return app;
}
