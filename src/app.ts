import express from "express";
import type { Express } from "express";
import { errorHandler, routeNotFound } from "./http/errors.ts";
import { matchRoute } from "./http/matchRoute.ts";
import { requireTenant } from "./http/tenant.ts";

export function createApp(): Express {
  const app = express();
  app.use(express.json());

  const api = express.Router();
  api.use(requireTenant);
  api.post("/match", matchRoute);
  app.use("/api", api);

  app.use(routeNotFound);
  app.use(errorHandler);
  return app;
}
