import express from "express";
import mongoose from "mongoose";
import { authRoutes } from "./routes/auth.js";
import { projectRoutes } from "./routes/projects.js";
import { handleError, HttpError } from "./middleware/errors.js";
import { pricingCatalog, type PricingCatalog } from "./catalog.js";
import { eventRoutes, modelRoutes } from "./routes/events.js";

export function createApp(
  secret: string,
  isInitialized = () => true,
  catalog: PricingCatalog = pricingCatalog,
) {
  if (Buffer.byteLength(secret, "utf8") < 32)
    throw new Error("JWT_SECRET must be at least 32 bytes.");
  const app = express();
  app.disable("x-powered-by");
  const ready = () => mongoose.connection.readyState === 1 && isInitialized();
  app.get("/api/v1/health", (_req, res) => {
    const connected = ready();
    res.status(connected ? 200 : 503).json({
      data: {
        api: "online",
        database: connected ? "connected" : "unavailable",
      },
    });
  });
  app.use("/api/v1", express.json({ limit: "16kb" }));
  app.use("/api/v1", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!ready())
      throw new HttpError(
        503,
        "DATABASE_UNAVAILABLE",
        "Database unavailable. Try again.",
      );
    next();
  });
  app.use("/api/v1/auth", authRoutes(secret));
  app.use("/api/v1/models", modelRoutes(secret, catalog));
  app.use("/api/v1/projects", eventRoutes(secret, catalog));
  app.use("/api/v1/projects", projectRoutes(secret));
  app.use((_req, _res, next) =>
    next(new HttpError(404, "NOT_FOUND", "Route not found.")),
  );
  app.use(handleError);
  return app;
}
