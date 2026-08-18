import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const workspace = fileURLToPath(new URL("..", import.meta.url));

for (const group of ["apps", "packages"]) {
  const groupPath = join(workspace, group);
  for (const entry of readdirSync(groupPath, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const packagePath = join(groupPath, entry.name);
    for (const artifact of [
      "dist",
      "coverage",
      ".test-results",
      "test-results",
      "playwright-report",
    ])
      rmSync(join(packagePath, artifact), { recursive: true, force: true });
    for (const file of readdirSync(packagePath)) {
      if (file.endsWith(".tsbuildinfo"))
        rmSync(join(packagePath, file), { force: true });
    }
  }
}


for (const artifact of [
  "dist",
  "coverage",
  "coverage.out",
  ".test-results",
  "test-results",
  "playwright-report",
])
  rmSync(join(workspace, artifact), { recursive: true, force: true });

for (const file of readdirSync(workspace)) {
  if (file.endsWith(".tsbuildinfo"))
    rmSync(join(workspace, file), { force: true });
}
