import type { ErrorRequestHandler, RequestHandler } from "express";

export class HttpError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message: string) => new HttpError(400, "bad_request", message);
export const notFound = (message: string) => new HttpError(404, "not_found", message);
export const conflict = (message: string) => new HttpError(409, "conflict", message);
export const notEligible = (message: string) => new HttpError(422, "not_eligible", message);

export const routeNotFound: RequestHandler = (req) => {
  throw notFound(`No route for ${req.method} ${req.path}`);
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "bad_request", message: "Request body is not valid JSON" } });
    return;
  }
  console.error(error);
  res.status(500).json({ error: { code: "internal_error", message: "Something went wrong" } });
};
