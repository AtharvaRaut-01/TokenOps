import type { RequestHandler } from "express";
import { HttpError } from "./errors.js";
import { verifySubject } from "../services/auth.js";

export function authenticate(secret: string): RequestHandler {
  return (req, res, next) => {
    const token = req.get("Authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token)
      throw new HttpError(401, "UNAUTHORIZED", "Sign in to continue.");
    res.locals.userId = verifySubject(token, secret);
    next();
  };
}
