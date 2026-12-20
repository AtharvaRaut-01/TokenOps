import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { login, register } from "../services/auth.js";

export function authRoutes(secret: string) {
  const router = Router();
  router.use(
    rateLimit({
      windowMs: 60_000,
      limit: 20,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        error: {
          code: "RATE_LIMITED",
          message: "Too many attempts. Try again in a minute.",
        },
      },
    }),
  );
  router.post("/register", async (req, res) => {
    res.status(201).json({ data: await register(req.body, secret) });
  });
  router.post("/login", async (req, res) => {
    res.json({ data: await login(req.body, secret) });
  });
  return router;
}
