import { Schema, model } from "mongoose";

const projectSchema = new Schema(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true },
    nameKey: { type: String, required: true },
    isDemo: { type: Boolean, default: false },
    demoKey: { type: String, immutable: true },
  },
  { timestamps: true, versionKey: false, bufferCommands: false },
);

projectSchema.index({ ownerId: 1, nameKey: 1 }, { unique: true });
projectSchema.index({ ownerId: 1, createdAt: -1, _id: -1 });
projectSchema.index(
  { ownerId: 1, demoKey: 1 },
  {
    unique: true,
    partialFilterExpression: { demoKey: { $type: "string" } },
  },
);
export const Project = model("Project", projectSchema);
