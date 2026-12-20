import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import { pricingCatalog, type PricingCatalog } from "../catalog.js";
import {
  getEvent,
  ingestEvent,
  listEvents,
  voidEvent,
} from "../services/events.js";

export function modelRoutes(
  secret: string,
  catalog: PricingCatalog = pricingCatalog,
) {
  const router = Router();
  router.use(authenticate(secret));
  router.get("/", (_req, res) => res.json({ data: catalog }));
  return router;
}
export function eventRoutes(
  secret: string,
  catalog: PricingCatalog = pricingCatalog,
) {
  const router = Router();
  router.use("/:id/events", authenticate(secret));
  router.post("/:id/events", async (req, res) => {
    const result = await ingestEvent(
      res.locals.userId,
      req.params.id,
      req.body,
      catalog,
    );
    res.status(result.created ? 201 : 200).json({ data: result.record });
  });
  router.get("/:id/events", async (req, res) =>
    res.json({
      data: await listEvents(res.locals.userId, req.params.id, req.query),
    }),
  );
  router.get("/:id/events/:recordId", async (req, res) =>
    res.json({
      data: await getEvent(
        res.locals.userId,
        req.params.id,
        req.params.recordId,
      ),
    }),
  );
  router.patch("/:id/events/:recordId/void", async (req, res) =>
    res.json({
      data: await voidEvent(
        res.locals.userId,
        req.params.id,
        req.params.recordId,
        req.body,
      ),
    }),
  );
  return router;
}
