import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (process.platform === "win32") {
  const launcher = fileURLToPath(new URL("../mongo-service/local.ps1", import.meta.url));
  const result = spawnSync("powershell.exe", ["-NoLogo", "-NoProfile", "-File", launcher], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} else if (process.env.MONGODB_URI || existsSync(new URL("../mongo-service/.env", import.meta.url))) {
  await import("../mongo-service/local.mjs");
} else {
  process.argv.splice(2, 0, "dev");
  await import("./run-framework.mjs");
}
