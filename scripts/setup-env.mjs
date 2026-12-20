import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";

const envFile = new URL("../server/.env", import.meta.url);
const example = new URL("../server/.env.example", import.meta.url);
const existed = existsSync(envFile);
const previous = readFileSync(existed ? envFile : example, "utf8");
const config = parseEnv(previous);
if (config.JWT_SECRET && Buffer.byteLength(config.JWT_SECRET, "utf8") >= 32) {
  console.log("server/.env already contains a JWT secret; kept existing configuration.");
} else {
  const content = previous.replace(/^[ \t]*(?:export[ \t]+)?JWT_SECRET[ \t]*=.*$/gm, "").trimEnd();
  writeFileSync(envFile, content + "\nJWT_SECRET=" + randomBytes(32).toString("hex") + "\n", { mode: 0o600 });
  console.log("Configured server/.env with a new random JWT secret. Keep this file private.");
}
