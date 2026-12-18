import { fileURLToPath } from "node:url";
import { Scalar } from "@scalar/express-api-reference";
import express from "express";
import type { Express } from "express";
import type { SendFn } from "./assignment/notifier.ts";
import { assignRoute } from "./http/assignRoute.ts";
import { errorHandler, routeNotFound } from "./http/errors.ts";
import { matchRoute } from "./http/matchRoute.ts";
import { requireTenant } from "./http/tenant.ts";

const OPENAPI_FILE = fileURLToPath(new URL("../openapi.yaml", import.meta.url));
const PUBLIC_DIR = fileURLToPath(new URL("../public", import.meta.url));

// `send` defaults to the real notify.ts; tests pass their own to control failures.
export function createApp(options: { send?: SendFn } = {}): Express {
  const app = express();
  app.use(express.json());

  app.use(express.static(PUBLIC_DIR));
  app.get("/openapi.yaml", (_req, res) => res.sendFile(OPENAPI_FILE));
  app.use(
    "/docs",
    Scalar({
      url: "/openapi.yaml",
      telemetry: false,
      defaultOpenAllTags: true,
      showDeveloperTools: "never",
      agent: { disabled: true },
    }),
  );

  const api = express.Router();
  api.use(requireTenant);
  api.post("/match", matchRoute);
  api.post("/assign", assignRoute(options.send));
  app.use("/api", api);

  app.use(routeNotFound);
  app.use(errorHandler);
  return app;
}
