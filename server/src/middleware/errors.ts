import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { randomUUID } from "node:crypto";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function isDuplicate(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

export const handleError: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  next,
) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof HttpError) {
    res
      .status(error.status)
      .json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof ZodError) {
    const fields = Object.fromEntries(
      error.issues.map((issue) => [
        issue.path.join(".") || "body",
        issue.message,
      ]),
    );
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Check the highlighted fields.",
        fields,
      },
    });
    return;
  }
  if (isDuplicate(error)) {
    res.status(409).json({
      error: { code: "CONFLICT", message: "This record already exists." },
    });
    return;
  }
  if (
    error instanceof SyntaxError &&
    "status" in error &&
    error.status === 400
  ) {
    res
      .status(400)
      .json({ error: { code: "INVALID_JSON", message: "Invalid JSON body." } });
    return;
  }
  if (error instanceof Error && "status" in error && error.status === 413) {
    res.status(413).json({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body is too large.",
      },
    });
    return;
  }
  if (
    error instanceof Error &&
    /Mongo(ose)?(Network|ServerSelection|NotConnected)Error/.test(error.name)
  ) {
    res.status(503).json({
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database unavailable. Try again.",
      },
    });
    return;
  }
  const requestId = randomUUID();
  console.error(
    "Unexpected request failure",
    requestId,
    error instanceof Error ? error.name : "UnknownError",
  );
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "Something went wrong.",
      requestId,
    },
  });
};
