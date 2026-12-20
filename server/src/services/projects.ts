import { Types } from "mongoose";
import { z } from "zod";
import { Project } from "../models/project.js";
import { HttpError, isDuplicate } from "../middleware/errors.js";

const projectInput = z
  .object({
    name: z
      .string()
      // Validate the raw input so trimming cannot hide leading/trailing controls.
      .refine(
        (name) => !/\p{Cc}/u.test(name),
        "Name must not contain control characters.",
      )
      .pipe(z.string().trim().min(1).max(60)),
  })
  .strict();

function projectDto(project: {
  _id: Types.ObjectId;
  name: string;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: project._id.toString(),
    name: project.name,
    isDemo: project.isDemo,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}
export function parseProjectId(id: string) {
  if (!/^[a-f0-9]{24}$/i.test(id))
    throw new HttpError(400, "INVALID_ID", "Invalid project ID.");
  return new Types.ObjectId(id);
}

export async function requireOwnedProject(ownerId: string, id: string) {
  const project = await Project.findOne({ _id: parseProjectId(id), ownerId });
  if (!project) throw new HttpError(404, "NOT_FOUND", "Project not found.");
  return project;
}

export async function listProjects(ownerId: string) {
  return (await Project.find({ ownerId }).sort({ createdAt: -1, _id: -1 })).map(
    projectDto,
  );
}
export async function createProject(ownerId: string, body: unknown) {
  const { name } = projectInput.parse(body);
  try {
    return projectDto(
      await Project.create({ ownerId, name, nameKey: name.toLowerCase() }),
    );
  } catch (error) {
    if (isDuplicate(error))
      throw new HttpError(
        409,
        "PROJECT_EXISTS",
        "You already have a project with this name.",
      );
    throw error;
  }
}
export async function getProject(ownerId: string, id: string) {
  return projectDto(await requireOwnedProject(ownerId, id));
}
export async function renameProject(
  ownerId: string,
  id: string,
  body: unknown,
) {
  const { name } = projectInput.parse(body);
  try {
    const project = await Project.findOneAndUpdate(
      { _id: parseProjectId(id), ownerId },
      { $set: { name, nameKey: name.toLowerCase() } },
      { returnDocument: "after", runValidators: true },
    );
    if (!project) throw new HttpError(404, "NOT_FOUND", "Project not found.");
    return projectDto(project);
  } catch (error) {
    if (isDuplicate(error))
      throw new HttpError(
        409,
        "PROJECT_EXISTS",
        "You already have a project with this name.",
      );
    throw error;
  }
}
