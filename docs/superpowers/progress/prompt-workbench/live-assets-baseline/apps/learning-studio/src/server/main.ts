import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FileCourseCatalog } from "../modules/catalog/file-course-catalog.js";
import { buildServer } from "./app.js";
import { loadConfig, loadDotEnvFile } from "./config.js";

const serverDir = dirname(fileURLToPath(import.meta.url));
const envPath = [join(serverDir, "../../.env"), join(serverDir, "../../../.env")].find(existsSync);
if (envPath) loadDotEnvFile(envPath);
const config = loadConfig(process.env, serverDir);

const app = await buildServer({
  catalog: new FileCourseCatalog(config.dataRoot),
  logger: true,
  webRoot: config.webRoot,
  runtimeRoot: config.runtimeRoot
});

app.listen({ port: config.port, host: config.host }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});
