import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FileCourseCatalog } from "../modules/catalog/file-course-catalog.js";
import { buildServer } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig(process.env, dirname(fileURLToPath(import.meta.url)));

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
