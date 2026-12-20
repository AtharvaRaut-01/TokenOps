import { Types, type InferSchemaType, type QueryFilter } from "mongoose";
import { z } from "zod";
import {
  pricingCatalog,
  resolvePricing,
  type PricingCatalog,
} from "../catalog.js";
import { costNano } from "../pricing.js";
import { UsageEvent } from "../models/usage-event.js";
import { HttpError, isDuplicate } from "../middleware/errors.js";
import { requireOwnedProject } from "./projects.js";

const feature = z
  .string()
  .refine(
    (value) => !/\p{Cc}/u.test(value),
    "Feature must not contain control characters.",
  )
  .pipe(z.string().trim().min(1).max(80));
const timestamp = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => !/\.\d{4,}/.test(value),
    "Use at most millisecond precision.",
  )
  .transform((value) => new Date(value));
const eventInput = z
  .object({
    eventId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
    feature,
    modelId: z.string().min(1).max(64),
    inputTokens: z.int().min(0).max(10_000_000),
    outputTokens: z.int().min(0).max(10_000_000),
    occurredAt: timestamp.refine(
      (date) => date.getTime() <= Date.now(),
      "Occurrence cannot be in the future.",
    ),
  })
  .strict()
  .refine((input) => input.inputTokens + input.outputTokens > 0, {
    message: "At least one token is required.",
    path: ["inputTokens"],
  });

type StoredEvent = InferSchemaType<typeof UsageEvent.schema> & {
  _id: Types.ObjectId;
};
function eventDto(record: StoredEvent) {
  return {
    id: record._id.toString(),
    projectId: record.projectId.toString(),
    eventId: record.eventId,
    feature: record.feature,
    modelId: record.modelId,
    inputTokens: record.inputTokens,
    outputTokens: record.outputTokens,
    occurredAt: record.occurredAt,
    pricing: {
      version: record.pricing.version,
      effectiveFrom: record.pricing.effectiveFrom,
      illustrative: record.pricing.illustrative,
      inputNanoPerToken: record.pricing.inputNanoPerToken,
      outputNanoPerToken: record.pricing.outputNanoPerToken,
    },
    costNano: record.costNano,
    isSynthetic: record.isSynthetic,
    createdAt: record.createdAt,
    voidedAt: record.voidedAt ?? null,
  };
}

function retryResult(record: StoredEvent, input: z.output<typeof eventInput>) {
  if (
    record.feature !== input.feature ||
    record.modelId !== input.modelId ||
    record.inputTokens !== input.inputTokens ||
    record.outputTokens !== input.outputTokens ||
    record.occurredAt.getTime() !== input.occurredAt.getTime()
  )
    throw new HttpError(
      409,
      "EVENT_CONFLICT",
      "This event ID already has different usage data.",
    );
  return { created: false, record: eventDto(record) };
}

export async function ingestEvent(
  ownerId: string,
  projectId: string,
  body: unknown,
  catalog: PricingCatalog = pricingCatalog,
  isSynthetic = false,
) {
  const project = await requireOwnedProject(ownerId, projectId);
  const input = eventInput.parse(body);
  const key = { projectId: project._id, eventId: input.eventId };
  const existing = await UsageEvent.findOne(key);
  // Compare original usage only: never recalculate a retry using a newer catalog.
  if (existing) return retryResult(existing, input);
  const pricing = resolvePricing(input.modelId, input.occurredAt, catalog);
  const cost = costNano(
    { inputTokens: input.inputTokens, outputTokens: input.outputTokens },
    {
      inputNanoPerToken: pricing.inputNanoPerToken,
      outputNanoPerToken: pricing.outputNanoPerToken,
    },
  );
  try {
    const record = await UsageEvent.create({
      ...input,
      projectId: project._id,
      pricing,
      costNano: cost,
      isSynthetic,
    });
    return { created: true, record: eventDto(record) };
  } catch (error) {
    if (isDuplicate(error)) {
      const winner = await UsageEvent.findOne(key);
      if (winner) return retryResult(winner, input);
    }
    throw error;
  }
}

const positiveInteger = (max: number) =>
  z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.int().min(1).max(max));
const listInput = z
  .object({
    page: positiveInteger(1_000_000).default(1),
    limit: positiveInteger(100).default(25),
    feature: feature.optional(),
    modelId: z.string().min(1).max(64).optional(),
    from: timestamp.optional(),
    to: timestamp.optional(),
    status: z.enum(["active", "voided", "all"]).default("active"),
  })
  .strict()
  .refine((query) => !query.from || !query.to || query.from < query.to, {
    message: "The from timestamp must precede to.",
    path: ["to"],
  });

export async function listEvents(
  ownerId: string,
  projectId: string,
  query: unknown,
) {
  const project = await requireOwnedProject(ownerId, projectId);
  const input = listInput.parse(query);
  const filter: QueryFilter<StoredEvent> = { projectId: project._id };
  if (input.feature) filter.feature = input.feature;
  if (input.modelId) filter.modelId = input.modelId;
  if (input.from || input.to)
    filter.occurredAt = {
      ...(input.from ? { $gte: input.from } : {}),
      ...(input.to ? { $lt: input.to } : {}),
    };
  if (input.status === "active") filter.voidedAt = null;
  if (input.status === "voided") filter.voidedAt = { $ne: null };
  const [rows, total] = await Promise.all([
    UsageEvent.find(filter)
      .sort({ occurredAt: -1, _id: -1 })
      .skip((input.page - 1) * input.limit)
      .limit(input.limit),
    UsageEvent.countDocuments(filter),
  ]);
  return {
    items: rows.map(eventDto),
    page: input.page,
    limit: input.limit,
    total,
    totalPages: Math.ceil(total / input.limit),
  };
}

function parseRecordId(id: string) {
  if (!/^[a-f0-9]{24}$/i.test(id))
    throw new HttpError(400, "INVALID_ID", "Invalid event record ID.");
  return new Types.ObjectId(id);
}
export async function getEvent(
  ownerId: string,
  projectId: string,
  recordId: string,
) {
  const project = await requireOwnedProject(ownerId, projectId);
  const record = await UsageEvent.findOne({
    projectId: project._id,
    _id: parseRecordId(recordId),
  });
  if (!record) throw new HttpError(404, "NOT_FOUND", "Usage event not found.");
  return eventDto(record);
}
export async function voidEvent(
  ownerId: string,
  projectId: string,
  recordId: string,
  body: unknown,
) {
  const project = await requireOwnedProject(ownerId, projectId);
  z.object({})
    .strict()
    .parse(body === undefined ? {} : body);
  const key = { projectId: project._id, _id: parseRecordId(recordId) };
  const record =
    (await UsageEvent.findOneAndUpdate(
      { ...key, voidedAt: null },
      { $set: { voidedAt: new Date() } },
      { returnDocument: "after", runValidators: true },
    )) ?? (await UsageEvent.findOne(key));
  if (!record) throw new HttpError(404, "NOT_FOUND", "Usage event not found.");
  return eventDto(record);
}
