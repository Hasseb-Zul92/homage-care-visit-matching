import type { RequestHandler, Response } from "express";
import { OrganizationModel } from "../models/organization.ts";
import type { Organization } from "../models/organization.ts";
import { HttpError } from "./errors.ts";

// Stands in for a login: a real system takes the organization from the signed-in user.
export const requireTenant: RequestHandler = async (req, res, next) => {
  const slug = req.get("X-Tenant-Id")?.trim();
  if (!slug) throw new HttpError(400, "missing_tenant", "X-Tenant-Id header is required");

  const organization = await OrganizationModel.findOne({ slug }).lean();
  if (!organization) throw new HttpError(404, "unknown_tenant", `Unknown organization "${slug}"`);

  res.locals.organization = organization;
  next();
};

export function tenantOf(res: Response): Organization {
  return res.locals.organization as Organization;
}
