import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FileCourseCatalog } from "../modules/catalog/file-course-catalog.js";
import { buildServer } from "./app.js";

/**
 * Minimal repository-root resolution for Slice 1. Task 7 replaces this with a
 * validated loadConfig(env, cwd); until then, walk up from this file until the
 * directory that holds both data/ and apps/ (the repository root) is found.
 */
function findRepositoryRoot(startDir: string): string {
  let current = startDir;
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(join(current, "data")) && existsSync(join(current, "apps"))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return startDir;
}

const repositoryRoot = findRepositoryRoot(dirname(fileURLToPath(import.meta.url)));

const app = await buildServer({
  catalog: new FileCourseCatalog(join(repositoryRoot, "data")),
  logger: true
});

const port = Number.parseInt(process.env.LEARNING_STUDIO_PORT ?? "4310", 10);

app.listen({ port: Number.isFinite(port) ? port : 4310, host: "127.0.0.1" }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
