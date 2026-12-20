import { spawnSync } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const workspace = resolve(process.cwd());
if (!["client", "server"].some((name) => workspace === resolve(root, name))) {
  throw new Error("Run tests from the client or server npm workspace.");
}
const output = join(workspace, ".test-build");
if (dirname(output) !== workspace) throw new Error("Invalid test output path.");
rmSync(output, { recursive: true, force: true });

function run(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: workspace,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function testFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory()
      ? testFiles(path)
      : entry.name.endsWith(".test.js")
        ? [path]
        : [];
  });
}

const require = createRequire(import.meta.url);
process.exitCode = run([
  require.resolve("typescript/bin/tsc"),
  "--project",
  "tsconfig.test.json",
]);
if (process.exitCode === 0) {
  const files = testFiles(output).sort();
  if (files.length === 0) throw new Error("No compiled test files found.");
  process.exitCode = run(["--test", ...files]);
}
