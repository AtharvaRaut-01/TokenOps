import { Schema, model } from "mongoose";

const pricingSchema = new Schema(
  {
    version: { type: String, required: true, immutable: true },
    effectiveFrom: { type: Date, required: true, immutable: true },
    illustrative: { type: Boolean, required: true, immutable: true },
    inputNanoPerToken: {
      type: Number,
      required: true,
      immutable: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    outputNanoPerToken: {
      type: Number,
      required: true,
      immutable: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
  },
  { _id: false },
);

const usageEventSchema = new Schema(
  {
    projectId: {
      type: Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      immutable: true,
    },
    eventId: { type: String, required: true, immutable: true },
    feature: { type: String, required: true, immutable: true },
    modelId: { type: String, required: true, immutable: true },
    inputTokens: {
      type: Number,
      required: true,
      immutable: true,
      min: 0,
      max: 10_000_000,
      validate: Number.isSafeInteger,
    },
    outputTokens: {
      type: Number,
      required: true,
      immutable: true,
      min: 0,
      max: 10_000_000,
      validate: Number.isSafeInteger,
    },
    occurredAt: { type: Date, required: true, immutable: true },
    pricing: { type: pricingSchema, required: true, immutable: true },
    costNano: {
      type: Number,
      required: true,
      immutable: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    isSynthetic: { type: Boolean, default: false, immutable: true },
    voidedAt: { type: Date, default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
    bufferCommands: false,
  },
);
usageEventSchema.index({ projectId: 1, eventId: 1 }, { unique: true });
usageEventSchema.index({ projectId: 1, occurredAt: -1, _id: -1 });
export const UsageEvent = model("UsageEvent", usageEventSchema);
