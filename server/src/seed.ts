import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import mongoose from "mongoose";
import { z } from "zod";
import { User } from "./models/user.js";
import { Project } from "./models/project.js";
import { UsageEvent } from "./models/usage-event.js";
import { HttpError } from "./middleware/errors.js";
import { seedDemo } from "./services/demo.js";

async function main() {
  const envPath = fileURLToPath(new URL("../.env", import.meta.url));
  if (existsSync(envPath)) process.loadEnvFile(envPath);
  const { values } = parseArgs({
    options: { email: { type: "string" }, database: { type: "string" } },
  });
  const email = z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email())
    .parse(values.email);
  const uri = z
    .string()
    .regex(/^mongodb(\+srv)?:\/\//)
    .parse(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/tokenops");
  const dbName = z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,63}$/)
    .optional()
    .parse(values.database);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    ...(dbName ? { dbName } : {}),
  });
  await Promise.all([User.init(), Project.init(), UsageEvent.init()]);
  const user = await User.findOne({ email });
  if (!user)
    throw new HttpError(
      404,
      "NOT_FOUND",
      "Register the seed owner's account before seeding.",
    );
  console.log(JSON.stringify(await seedDemo(user.id), null, 2));
}

try {
  await main();
} catch (error) {
  console.error(
    error instanceof HttpError
      ? error.message
      : "Demo seed failed. Use --email with an existing account and check MongoDB configuration.",
  );
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
