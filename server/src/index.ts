import mongoose from "mongoose";
import { existsSync } from "node:fs";
import { z } from "zod";
import { createApp } from "./app.js";
import { User } from "./models/user.js";
import { Project } from "./models/project.js";
import { UsageEvent } from "./models/usage-event.js";

if (existsSync(".env")) process.loadEnvFile(".env");
const uri = z
  .string()
  .regex(/^mongodb(\+srv)?:\/\//)
  .safeParse(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/tokenops");
if (!uri.success) throw new Error("Check MONGODB_URI in server/.env");
const secret = process.env.JWT_SECRET;
if (!secret || Buffer.byteLength(secret, "utf8") < 32)
  throw new Error(
    "Set a random JWT_SECRET of at least 32 bytes in server/.env.",
  );
let initialized = false;
const app = createApp(secret, () => initialized);
async function connect() {
  try {
    await mongoose.connect(uri.data!, { serverSelectionTimeoutMS: 3000 });
    await Promise.all([User.init(), Project.init(), UsageEvent.init()]);
    initialized = true;
    console.log("MongoDB connected; account and project indexes initialized");
  } catch {
    console.warn(
      "Database initialization failed. Check server/.env and indexes. Retrying in 5 seconds.",
    );
    await mongoose.disconnect().catch(() => {});
    setTimeout(connect, 5000);
  }
}
app.listen(4000, "127.0.0.1", () =>
  console.log("API listening on http://127.0.0.1:4000"),
);
void connect();
