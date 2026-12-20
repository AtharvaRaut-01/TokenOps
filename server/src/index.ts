import express from "express";
import mongoose from "mongoose";
import { existsSync } from "node:fs";
import { z } from "zod";
if (existsSync(".env")) process.loadEnvFile(".env");
const uri = z
  .string()
  .regex(/^mongodb(\+srv)?:\/\//)
  .safeParse(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/tokenops");
if (!uri.success) throw new Error("Check MONGODB_URI in server/.env");
const app = express();
app.disable("x-powered-by");
app.get("/api/v1/health", (_req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res
    .status(ready ? 200 : 503)
    .json({
      data: { api: "online", database: ready ? "connected" : "unavailable" },
    });
});
async function connect() {
  try {
    await mongoose.connect(uri.data!, { serverSelectionTimeoutMS: 3000 });
  } catch {
    console.warn(
      "MongoDB unavailable. Check server/.env. Retrying in 5 seconds.",
    );
    setTimeout(connect, 5000);
  }
}
app.listen(4000, "127.0.0.1", () =>
  console.log("API listening on http://127.0.0.1:4000"),
);
void connect();
