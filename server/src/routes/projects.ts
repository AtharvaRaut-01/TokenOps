import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import {
  listProjects,
  createProject,
  getProject,
  renameProject,
} from "../services/projects.js";

export function projectRoutes(secret: string) {
  const router = Router();
  router.use(authenticate(secret));
  router.get("/", async (_req, res) =>
    res.json({ data: await listProjects(res.locals.userId) }),
  );
  router.post("/", async (req, res) =>
    res
      .status(201)
      .json({ data: await createProject(res.locals.userId, req.body) }),
  );
  router.get("/:id", async (req, res) =>
    res.json({ data: await getProject(res.locals.userId, req.params.id) }),
  );
  router.patch("/:id", async (req, res) =>
    res.json({
      data: await renameProject(res.locals.userId, req.params.id, req.body),
    }),
  );
  return router;
}
