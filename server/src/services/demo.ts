import { User } from "../models/user.js";
import { Project } from "../models/project.js";
import { HttpError, isDuplicate } from "../middleware/errors.js";
import { pricingCatalog } from "../catalog.js";
import { getProject } from "./projects.js";
import { ingestEvent } from "./events.js";

// Fixed timestamps and IDs make this synthetic fixture repeatable across runs.
export const demoEvents = Object.freeze(
  [
    {
      eventId: "synthetic-v1-retrieval-qa-1",
      feature: "retrieval-qa",
      modelId: "demo-standard",
      inputTokens: 8000,
      outputTokens: 500,
      occurredAt: "2026-01-10T12:00:00.000Z",
    },
    {
      eventId: "synthetic-v1-retrieval-qa-2",
      feature: "retrieval-qa",
      modelId: "demo-standard",
      inputTokens: 6000,
      outputTokens: 500,
      occurredAt: "2026-01-10T12:01:00.000Z",
    },
    {
      eventId: "synthetic-v1-retrieval-qa-3",
      feature: "retrieval-qa",
      modelId: "demo-standard",
      inputTokens: 4000,
      outputTokens: 500,
      occurredAt: "2026-01-10T12:02:00.000Z",
    },
    {
      eventId: "synthetic-v1-chat-1",
      feature: "chat",
      modelId: "demo-lite",
      inputTokens: 2000,
      outputTokens: 500,
      occurredAt: "2026-01-10T12:03:00.000Z",
    },
    {
      eventId: "synthetic-v1-chat-2",
      feature: "chat",
      modelId: "demo-lite",
      inputTokens: 2000,
      outputTokens: 1000,
      occurredAt: "2026-01-10T12:04:00.000Z",
    },
  ].map((event) => Object.freeze(event)),
);

export async function seedDemo(ownerId: string) {
  if (!(await User.exists({ _id: ownerId })))
    throw new HttpError(404, "NOT_FOUND", "Seed owner does not exist.");
  const key = { ownerId, demoKey: "usage-v1" };
  let project = await Project.findOne(key);
  if (!project) {
    try {
      project = await Project.create({
        ...key,
        name: "Synthetic demo usage",
        nameKey: "synthetic demo usage",
        isDemo: true,
      });
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      project = await Project.findOne(key);
      if (!project)
        throw new HttpError(
          409,
          "DEMO_PROJECT_CONFLICT",
          "A project already uses the synthetic demo name. Rename it before seeding.",
        );
    }
  }
  let createdEvents = 0;
  const totals = { requests: 0, inputTokens: 0, outputTokens: 0, costNano: 0 };
  for (const event of demoEvents) {
    const result = await ingestEvent(
      ownerId,
      project.id,
      event,
      pricingCatalog,
      true,
    );
    if (!result.record.isSynthetic)
      throw new HttpError(
        409,
        "EVENT_CONFLICT",
        "A non-synthetic record uses a reserved demo event ID.",
      );
    if (result.created) createdEvents++;
    if (!result.record.voidedAt) {
      totals.requests++;
      totals.inputTokens += result.record.inputTokens;
      totals.outputTokens += result.record.outputTokens;
      totals.costNano += result.record.costNano;
    }
  }
  return {
    project: await getProject(ownerId, project.id),
    synthetic: true,
    createdEvents,
    totals,
  };
}
